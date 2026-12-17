'use strict';
// ============ GTA CRIMINAL: фабрики моделей — люди, машины, маркеры, эффекты ============
function makeHuman(shirt,pants,skin){
  const g=new THREE.Group();
  const mat=c=>new THREE.MeshLambertMaterial({color:c});
  skin=skin||0xd9a066;
  const torso=new THREE.Mesh(new THREE.BoxGeometry(0.52,0.62,0.3),mat(shirt));torso.position.y=1.12;
  const head=new THREE.Mesh(new THREE.BoxGeometry(0.32,0.32,0.3),mat(skin));head.position.y=1.62;
  const hair=new THREE.Mesh(new THREE.BoxGeometry(0.34,0.1,0.32),mat(0x2b2320));hair.position.y=1.79;
  const mkLimb=(w,h,c,px,py,pz)=>{
    const piv=new THREE.Group();piv.position.set(px,py,pz);
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,w),mat(c));
    m.position.y=-h/2;piv.add(m);return piv;
  };
  const lLeg=mkLimb(0.18,0.78,pants||0x2a3350,-0.14,0.82,0);
  const rLeg=mkLimb(0.18,0.78,pants||0x2a3350,0.14,0.82,0);
  const lArm=mkLimb(0.14,0.6,shirt,-0.34,1.38,0);
  const rArm=mkLimb(0.14,0.6,shirt,0.34,1.38,0);
  const gun=new THREE.Mesh(new THREE.BoxGeometry(0.08,0.12,0.36),mat(0x22252a));
  gun.position.set(0,-0.55,0.14);gun.visible=false;rArm.add(gun);
  g.add(torso,head,hair,lLeg,rLeg,lArm,rArm);
  return {mesh:g,torso,head,lLeg,rLeg,lArm,rArm,gun,phase:0};
}
function animateHuman(h,speed,dt,aim){
  h.phase+=speed*dt*2.2;
  const s=Math.min(1,speed/6),sw=Math.sin(h.phase)*0.65*s;
  h.lLeg.rotation.x=sw;h.rLeg.rotation.x=-sw;
  h.lArm.rotation.x=-sw*0.8;h.rArm.rotation.x=sw*0.8;
  h.torso.position.y=1.12+Math.abs(Math.sin(h.phase))*0.045*s;
  h.gun.visible=!!aim;
  if(aim){h.rArm.rotation.x=-Math.PI/2+0.2;h.lArm.rotation.x=-0.4;}
}
function deadPose(h){
  h.mesh.rotation.x=-Math.PI/2;h.mesh.position.y=0.35;
  h.lLeg.rotation.x=0;h.rLeg.rotation.x=0;h.lArm.rotation.x=0.4;h.rArm.rotation.x=0.3;
}

const CAR_COLORS=[0xb42b2b,0x2b57b4,0xd8d8d8,0x1e1e1e,0x3f8f4a,0xd9a12b,0x6a4fa0,0x8a8f96,0x2b8f8f,0xc96a20];
function makeCar(type){
  type=type||pick(['sedan','sedan','taxi','van','sports']);
  const g=new THREE.Group();
  const col=type==='police'?0x22335f:(type==='taxi'?0xe8b420:(type==='van'?0x9a9aa0:pick(CAR_COLORS)));
  const body=new THREE.MeshLambertMaterial({color:col});
  const dark=new THREE.MeshLambertMaterial({color:0x1a1d22});
  const glass=new THREE.MeshLambertMaterial({color:0x9fc4d8});
  let L=4.6,W=2.0,H=0.85,CY=0.95,CH=0.55,CL=2.2;
  if(type==='van'){L=5.2;H=1.35;CH=1.15;CL=3.4;}
  if(type==='sports'){L=4.4;H=0.62;CY=0.72;CH=0.42;CL=1.9;}
  const base=new THREE.Mesh(new THREE.BoxGeometry(L,H,W),body);base.position.y=0.55+H/2;
  const cabin=new THREE.Mesh(new THREE.BoxGeometry(CL,CH,W-0.25),glass);cabin.position.set(type==='van'?0.4:-0.15,CY+CH/2,0);
  const roofTop=new THREE.Mesh(new THREE.BoxGeometry(CL-0.3,0.08,W-0.35),body);
  roofTop.position.set(cabin.position.x,CY+CH+0.04,0);
  const wheels=[];
  const wg=new THREE.CylinderGeometry(0.36,0.36,0.28,10);
  wg.rotateZ(Math.PI/2);
  const wm=new THREE.MeshLambertMaterial({color:0x14161a});
  for(const sx of [-1,1])for(const sz of [-1,1]){
    const w=new THREE.Mesh(wg,wm);
    w.position.set(sx*(L/2-0.75),0.36,sz*(W/2-0.06));
    wheels.push(w);g.add(w);
  }
  const hlMat=new THREE.MeshBasicMaterial({color:0xfff2b0});
  const tlMat=new THREE.MeshBasicMaterial({color:0xd03020});
  const l1=new THREE.Mesh(new THREE.BoxGeometry(0.12,0.18,0.34),hlMat);l1.position.set(L/2+0.02,0.72,-W/2+0.3);
  const l2=l1.clone();l2.position.z=W/2-0.3;
  const t1=new THREE.Mesh(new THREE.BoxGeometry(0.1,0.16,0.3),tlMat);t1.position.set(-L/2-0.02,0.72,-W/2+0.3);
  const t2=t1.clone();t2.position.z=W/2-0.3;
  let barL=null,barR=null,sign=null;
  if(type==='police'){
    barL=new THREE.Mesh(new THREE.BoxGeometry(0.5,0.16,0.3),new THREE.MeshBasicMaterial({color:0x2244ff}));
    barR=new THREE.Mesh(new THREE.BoxGeometry(0.5,0.16,0.3),new THREE.MeshBasicMaterial({color:0xff2222}));
    barL.position.set(-0.1,CY+CH+0.14,W/2-0.3);barR.position.set(-0.1,CY+CH+0.14,-W/2+0.3);
    g.add(barL,barR);
  }
  if(type==='taxi'){
    sign=new THREE.Mesh(new THREE.BoxGeometry(0.8,0.24,0.4),new THREE.MeshBasicMaterial({color:0xf5d020}));
    sign.position.set(cabin.position.x,CY+CH+0.15,0);g.add(sign);
  }
  g.add(base,cabin,roofTop,l1,l2,t1,t2);
  return {mesh:g,type,color:col,wheels,barL,barR,hp:100,speed:0,yaw:0,vel:new THREE.Vector3(),
    state:'traffic',ai:{},pos:g.position,smoke:null,fire:null,dead:false,sirenOn:false};
}
function makeMarker(color,y){
  const geo=new THREE.CylinderGeometry(1.5,1.5,5,20,1,true);
  const mat=new THREE.MeshBasicMaterial({color:color||0xffd23e,transparent:true,opacity:0.4,side:THREE.DoubleSide,depthWrite:false});
  const m=new THREE.Mesh(geo,mat);m.position.y=y||2.5;
  return m;
}
function makePickup(kind){
  const g=new THREE.Group();
  if(kind==='ammo'){
    const b=new THREE.Mesh(new THREE.BoxGeometry(0.6,0.35,0.4),new THREE.MeshLambertMaterial({color:0x6b5a2a}));
    g.add(b);
  }else if(kind==='health'){
    const c=new THREE.Mesh(new THREE.BoxGeometry(0.5,0.5,0.5),new THREE.MeshLambertMaterial({color:0xe03030}));
    g.add(c);
  }else if(kind==='money'){
    const c=new THREE.Mesh(new THREE.BoxGeometry(0.5,0.3,0.35),new THREE.MeshLambertMaterial({color:0x57c955}));
    g.add(c);
  }
  g.position.y=0.6;
  return g;
}
// ---------- эффекты ----------
function addFx(pos,type,dur,extra){
  const fx={pos:pos.clone(),t:0,dur:dur||1.2,type,extra:extra||{}};
  if(type==='explosion'){
    fx.mesh=new THREE.Mesh(new THREE.SphereGeometry(1,10,8),new THREE.MeshBasicMaterial({color:0xffa020,transparent:true,opacity:0.9}));
  }else if(type==='fire'){
    fx.mesh=new THREE.Mesh(new THREE.SphereGeometry(0.7,8,6),new THREE.MeshBasicMaterial({color:0xff6010,transparent:true,opacity:0.75}));
  }else if(type==='smoke'){
    fx.mesh=new THREE.Mesh(new THREE.SphereGeometry(0.9,8,6),new THREE.MeshLambertMaterial({color:0x333333,transparent:true,opacity:0.5}));
  }else if(type==='blood'){
    fx.mesh=new THREE.Mesh(new THREE.SphereGeometry(0.5,8,6),new THREE.MeshBasicMaterial({color:0x8f1010,transparent:true,opacity:0.85}));
  }else if(type==='muzzle'){
    fx.mesh=new THREE.Mesh(new THREE.SphereGeometry(0.22,6,5),new THREE.MeshBasicMaterial({color:0xffe070,transparent:true,opacity:0.9}));
  }
  if(fx.mesh){fx.mesh.position.copy(fx.pos);G.scene.add(fx.mesh);}
  G.fx.push(fx);
  return fx;
}
function updateFx(dt){
  for(let i=G.fx.length-1;i>=0;i--){
    const f=G.fx[i];f.t+=dt;
    if(f.type==='explosion'){
      const k=f.t/f.dur;
      f.mesh.scale.setScalar(1+k*9);
      f.mesh.material.opacity=0.9*(1-k);
      if(f.t>=f.dur&&f.extra.smoked){addFx(f.pos,'smoke',2.5);}
    }else if(f.type==='fire'){
      f.mesh.scale.setScalar(0.8+Math.sin(f.t*14)*0.25+Math.random()*0.15);
      f.mesh.position.y=f.pos.y+Math.sin(f.t*9)*0.15;
      if(Math.random()<0.06)addFx(V3(f.pos.x+rand(-1,1),f.pos.y+1,f.pos.z+rand(-1,1)),'smoke',2.2);
    }else if(f.type==='smoke'){
      f.mesh.position.y=f.pos.y+f.t*1.6;
      f.mesh.scale.setScalar(1+f.t*0.8);
      f.mesh.material.opacity=Math.max(0,0.5*(1-f.t/f.dur));
    }else if(f.type==='blood'||f.type==='muzzle'){
      f.mesh.scale.setScalar(1+f.t*3);
      f.mesh.material.opacity=Math.max(0,0.85*(1-f.t/f.dur));
    }
    if(f.t>=f.dur){G.scene.remove(f.mesh);G.fx.splice(i,1);}
  }
}
