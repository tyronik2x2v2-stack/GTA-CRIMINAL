'use strict';
// ============ GTA CRIMINAL: мир — город, дороги, здания, коллизии ============
function windowTexture(){
  const cv=document.createElement('canvas');cv.width=64;cv.height=64;
  const g=cv.getContext('2d');
  g.fillStyle='#5a5f66';g.fillRect(0,0,64,64);
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){
    g.fillStyle=chance(0.5)?(chance(0.7)?'#2a2f3a':'#3a404c'):'#c8d8ff';
    g.fillRect(4+x*7.6,4+y*7.6,5,4.6);
  }
  const t=new THREE.CanvasTexture(cv);t.wrapS=t.wrapT=THREE.RepeatWrapping;return t;
}
function signTexture(text,bg,fg){
  const cv=document.createElement('canvas');cv.width=256;cv.height=64;
  const g=cv.getContext('2d');
  g.fillStyle=bg;g.fillRect(0,0,256,64);
  g.fillStyle=fg;g.font='bold 34px Arial';g.textAlign='center';g.textBaseline='middle';
  g.fillText(text,128,34);
  return new THREE.CanvasTexture(cv);
}

function buildCity(){
  const N=CONFIG.CITY_N, CELL=CONFIG.CELL, HALF=N*CELL/2;
  G.mm=[];
  G.roadsC=[]; // координаты линий дорог
  for(let i=0;i<=N;i++)G.roadsC.push(-HALF+i*CELL);

  // земля
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(3400,3400),new THREE.MeshLambertMaterial({color:0x2e4a26}));
  ground.rotation.x=-Math.PI/2;G.scene.add(ground);

  // асфальт
  const asphalt=new THREE.MeshLambertMaterial({color:0x2c2c30});
  const roadGeo=new THREE.PlaneGeometry(1,1);
  for(const c of G.roadsC){
    const rx=new THREE.Mesh(new THREE.PlaneGeometry(2*HALF+30,CONFIG.ROAD),asphalt);
    rx.rotation.x=-Math.PI/2;rx.position.set(0,0.02,c);G.scene.add(rx);
    const rz=new THREE.Mesh(new THREE.PlaneGeometry(CONFIG.ROAD,2*HALF+30),asphalt);
    rz.rotation.x=-Math.PI/2;rz.position.set(c,0.021,0);G.scene.add(rz);
  }
  // разметка
  const dashMat=new THREE.MeshBasicMaterial({color:0xd8d24a});
  const dashX=new THREE.InstancedMesh(new THREE.BoxGeometry(4,0.03,0.4),dashMat,1400);
  const dashZ=new THREE.InstancedMesh(new THREE.BoxGeometry(0.4,0.03,4),dashMat,1400);
  let di=0;
  const m4=new THREE.Matrix4();
  for(const c of G.roadsC){
    for(let x=-HALF;x<=HALF;x+=12){if(di<1400){m4.makeTranslation(x,0.05,c);dashX.setMatrixAt(di++,m4);}}
  }
  di=0;
  for(const c of G.roadsC){
    for(let z=-HALF;z<=HALF;z+=12){if(di<1400){m4.makeTranslation(c,0.05,z);dashZ.setMatrixAt(di++,m4);}}
  }
  G.scene.add(dashX,dashZ);

  // тротуары (инстансы) + парки
  G.blockSpecial={};G.parks=[];
  const SP={'4,4':'police','9,3':'hospital','3,9':'shop','10,10':'garage','2,6':'home'};
  const walkMat=new THREE.MeshLambertMaterial({color:0x8f8f8f});
  const walkMesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),walkMat,N*N);
  const grassMat=new THREE.MeshLambertMaterial({color:0x3f6b34});
  let wi=0;
  const treePos=[];
  for(let bi=0;bi<N;bi++)for(let bj=0;bj<N;bj++){
    const cx=-HALF+bi*CELL+CELL/2, cz=-HALF+bj*CELL+CELL/2;
    const sp=SP[bi+','+bj];
    const m=new THREE.Matrix4().makeTranslation(cx,0.06,cz).multiply(new THREE.Matrix4().makeScale(CONFIG.BLOCK+2,1,CONFIG.BLOCK+2));
    walkMesh.setMatrixAt(wi++,m);
    G.blockSpecial[bi+','+bj]=sp||null;
    if(!sp&&chance(0.11))G.parks.push({bi,bj,cx,cz});
  }
  G.scene.add(walkMesh);
  const parkMat=new THREE.MeshLambertMaterial({color:0x43702f});
  const parkMesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),parkMat,Math.max(1,G.parks.length));
  G.parks.forEach((p,i)=>{
    parkMesh.setMatrixAt(i,new THREE.Matrix4().makeTranslation(p.cx,0.08,p.cz).multiply(new THREE.Matrix4().makeScale(CONFIG.BLOCK-6,1,CONFIG.BLOCK-6)));
  });
  G.scene.add(parkMesh);

  // здания (инстансы) + коллизии
  const winTex=windowTexture();
  const bMat=new THREE.MeshLambertMaterial({map:winTex,emissiveMap:winTex,emissive:0xffcc77,emissiveIntensity:0});
  G.buildMat=bMat;
  const lots=[];
  for(let bi=0;bi<N;bi++)for(let bj=0;bj<N;bj++){
    const cx=-HALF+bi*CELL+CELL/2, cz=-HALF+bj*CELL+CELL/2;
    if(G.blockSpecial[bi+','+bj])continue;
    const isPark=G.parks.some(p=>p.bi===bi&&p.bj===bj);
    if(isPark){
      for(let t=0;t<9;t++)treePos.push([cx+rand(-24,24),cz+rand(-24,24)]);
      continue;
    }
    const dNorm=Math.max(Math.abs(cx),Math.abs(cz))/HALF;
    for(let li=0;li<2;li++)for(let lj=0;lj<2;lj++){
      if(chance(0.16)){treePos.push([cx+(li?9:-9)+rand(-4,4),cz+(lj?9:-9)+rand(-4,4)]);continue;}
      const bx=cx+(li?13.5:-13.5), bz=cz+(lj?13.5:-13.5);
      const w=20+rand(-3,2), d=20+rand(-3,2);
      const h=clamp(7+rand(0,12)+(1-dNorm)*(1-dNorm)*rand(20,58),7,56);
      lots.push({x:bx,z:bz,w,d,h});
    }
  }
  const bInst=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),bMat,lots.length);
  const col=new THREE.Color();
  const palette=[0x8a8378,0x9a8f7f,0x6e7480,0x7a6f68,0x8d7f6a,0x75605a,0x9b9486];
  lots.forEach((b,i)=>{
    bInst.setMatrixAt(i,new THREE.Matrix4().makeTranslation(b.x,b.h/2,b.z).multiply(new THREE.Matrix4().makeScale(b.w,b.h,b.d)));
    bInst.setColorAt(i,col.setHex(pick(palette)));
    G.colliders.push({x1:b.x-b.w/2,z1:b.z-b.d/2,x2:b.x+b.w/2,z2:b.z+b.d/2,h:b.h});
    G.mm.push({x1:b.x-b.w/2,z1:b.z-b.d/2,x2:b.x+b.w/2,z2:b.z+b.d/2});
  });
  G.scene.add(bInst);
  if(bInst.instanceColor)bInst.instanceColor.needsUpdate=true;

  // деревья
  if(treePos.length){
    const trunk=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25,0.4,3.4,6),new THREE.MeshLambertMaterial({color:0x5a3d22}),treePos.length);
    const crown=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.3,0),new THREE.MeshLambertMaterial({color:0x2f6b2a}),treePos.length);
    treePos.forEach((p,i)=>{
      trunk.setMatrixAt(i,new THREE.Matrix4().makeTranslation(p[0],1.7,p[1]));
      crown.setMatrixAt(i,new THREE.Matrix4().makeTranslation(p[0],4.4,p[1]).multiply(new THREE.Matrix4().makeScale(rand(0.8,1.3),rand(0.8,1.3),rand(0.8,1.3))));
      G.colliders.push({x1:p[0]-0.4,z1:p[1]-0.4,x2:p[0]+0.4,z2:p[1]+0.4,h:3.5});
    });
    G.scene.add(trunk,crown);
  }

  // фонари на перекрёстках
  const lampN=G.roadsC.length*G.roadsC.length;
  const pole=new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09,0.13,5.6,6),new THREE.MeshLambertMaterial({color:0x33383f}),lampN);
  G.lampHeads=new THREE.InstancedMesh(new THREE.SphereGeometry(0.3,8,6),new THREE.MeshBasicMaterial({color:0xffe9a8}),lampN);
  let li2=0;
  for(const cx of G.roadsC)for(const cz of G.roadsC){
    pole.setMatrixAt(li2,new THREE.Matrix4().makeTranslation(cx+7.8,2.8,cz+7.8));
    G.lampHeads.setMatrixAt(li2,new THREE.Matrix4().makeTranslation(cx+7.8,5.7,cz+7.8));
    li2++;
  }
  G.scene.add(pole,G.lampHeads);

  // граница города
  const wallMat=new THREE.MeshLambertMaterial({color:0x777777});
  const EDGES=[[-470,0,940,4],[470,0,940,4],[0,-470,4,940],[0,470,4,940]];
  for(const e of EDGES){
    const w=new THREE.Mesh(new THREE.BoxGeometry(e[2],2.2,e[3]),wallMat);
    w.position.set(e[0],1.1,e[1]);G.scene.add(w);
  }
  G.colliders.push(
    {x1:-480,z1:-480,x2:480,z2:-465,h:10},{x1:-480,z1:465,x2:480,z2:480,h:10},
    {x1:-480,z1:-480,x2:-465,z2:480,h:10},{x1:465,z1:-480,x2:480,z2:480,h:10}
  );

  // особые здания
  const HC=CELL/2;
  const special=(bi,bj,color,label,signCol)=>{
    const cx=-HALF+bi*CELL+CELL/2, cz=-HALF+bj*CELL+CELL/2;
    const b=new THREE.Mesh(new THREE.BoxGeometry(38,16,30),new THREE.MeshLambertMaterial({color}));
    b.position.set(cx,8,cz);G.scene.add(b);
    const sign=new THREE.Mesh(new THREE.PlaneGeometry(24,6),new THREE.MeshBasicMaterial({map:signTexture(label,'#111','#fff')}));
    sign.position.set(cx,15,cz-15.2);G.scene.add(sign);
    G.colliders.push({x1:cx-19,z1:cz-15,x2:cx+19,z2:cz+15,h:16});
    G.mm.push({x1:cx-19,z1:cz-15,x2:cx+19,z2:cz+15});
    return V3(cx,0,cz-24);
  };
  G.POINTS.hospital=special(9,3,0xe8e8ee,'HOSPITAL','#c22');
  G.POINTS.police=special(4,4,0x3a4f77,'POLICE','#fff');
  G.POINTS.shop=special(3,9,0xd88a20,'24/7 SHOP','#111');
  G.POINTS.garage=special(10,10,0x777777,'GARAGE','#ffd23e');
  G.POINTS.home=special(2,6,0x8a5a3a,'TONI HOUSE','#ffd23e');
  G.POINTS.spawn=V3(G.POINTS.home.x,0,G.POINTS.home.z-2.5);
}

// ---------- коллизии ----------
function collideCircle(pos,r){
  let hit=false;
  for(const c of G.colliders){
    if(pos.x>c.x1-r&&pos.x<c.x2+r&&pos.z>c.z1-r&&pos.z<c.z2+r){
      const cx=clamp(pos.x,c.x1,c.x2),cz=clamp(pos.z,c.z1,c.z2);
      const dx=pos.x-cx,dz=pos.z-cz,d=Math.hypot(dx,dz);
      if(d<r){
        if(d<0.001){
          const dl=pos.x-c.x1,dr=c.x2-pos.x,dt=pos.z-c.z1,db=c.z2-pos.z;
          const mn=Math.min(dl,dr,dt,db);
          if(mn===dl)pos.x=c.x1-r;else if(mn===dr)pos.x=c.x2+r;else if(mn===dt)pos.z=c.z1-r;else pos.z=c.z2+r;
        }else{pos.x=cx+dx/d*r;pos.z=cz+dz/d*r;}
        hit=true;
      }
    }
  }
  return hit;
}
// дальность до первого препятствия по лучу (здания/стены)
function rayHitWorld(o,d,maxT){
  let best=maxT;
  for(const c of G.colliders){
    let tmin=0,tmax=best;
    if(Math.abs(d.x)<1e-8){if(o.x<c.x1||o.x>c.x2)continue;}
    else{
      let t1=(c.x1-o.x)/d.x,t2=(c.x2-o.x)/d.x;if(t1>t2){const t=t1;t1=t2;t2=t;}
      tmin=Math.max(tmin,t1);tmax=Math.min(tmax,t2);
      if(tmin>tmax)continue;
    }
    if(Math.abs(d.z)<1e-8){if(o.z<c.z1||o.z>c.z2)continue;}
    else{
      let t1=(c.z1-o.z)/d.z,t2=(c.z2-o.z)/d.z;if(t1>t2){const t=t1;t1=t2;t2=t;}
      tmin=Math.max(tmin,t1);tmax=Math.min(tmax,t2);
      if(tmin>tmax)continue;
    }
    if(tmin<0.1)continue;
    const y=o.y+d.y*tmin;
    if(y>0&&y<c.h)best=Math.min(best,tmin);
  }
  return best;
}
function blocked(a,b){ // есть ли здание между точками (y≈1.4)
  const d=V3(b.x-a.x,0,b.z-a.z),len=d.length();if(len<0.01)return false;
  d.multiplyScalar(1/len);d.y=0;
  return rayHitWorld(V3(a.x,1.4,a.z),d,len)<len-0.5;
}
