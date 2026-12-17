'use strict';
// ============ GTA CRIMINAL: пешеходы, копы, бандиты ============
function spawnPed(x,z){
  const h=makeHuman(pick([0x8a4a3a,0x3a5a8a,0x6a6a4a,0x7a3a5a,0x4a6a5a,0x555a6a]),pick([0x22283a,0x3a3a3a,0x4a3a2a]));
  const ped={h,pos:V3(x,0,z),yaw:rand(0,6.28),speed:0,state:'walk',hp:12,deadT:0,wp:null,panicT:0,panicFrom:null,shootCd:0};
  ped.wp=newWpPed(ped);
  h.mesh.position.set(x,0,z);
  G.scene.add(h.mesh);
  G.peds.push(ped);
  return ped;
}
function newWpPed(ped){
  const a=rand(0,6.28),r=rand(8,45);
  return V3(clamp(ped.pos.x+Math.sin(a)*r,-450,450),0,clamp(ped.pos.z+Math.cos(a)*r,-450,450));
}
function spawnPedsAround(){
  const p=S.inCar?S.inCar.pos:G.player.pos;
  while(G.peds.length<CONFIG.PED_MAX){
    const a=rand(0,6.28),r=rand(45,150);
    const x=clamp(p.x+Math.sin(a)*r,-450,450),z=clamp(p.z+Math.cos(a)*r,-450,450);
    if(collideCircle({x:x,z:z},0.4))continue;
    spawnPed(x,z);
  }
}
function panic(ped,from){
  if(ped.dead)return;
  ped.state='panic';ped.panicT=rand(6,12);ped.panicFrom=from.clone?from.clone():V3(from.x,0,from.z);
}
function panicNear(pos,r){
  for(const ped of G.peds)if(!ped.dead&&distM(ped.pos.x,ped.pos.z,pos.x,pos.z)<r)panic(ped,pos);
}
function updatePeds(dt){
  const p=G.player;
  for(let i=G.peds.length-1;i>=0;i--){
    const ped=G.peds[i];
    if(ped.dead){
      ped.deadT-=dt;
      if(ped.deadT<=0){G.scene.remove(ped.h.mesh);G.peds.splice(i,1);}
      continue;
    }
    // боится быстрой машины рядом
    for(const c of G.cars){
      if(c.dead||Math.abs(c.speed)<9)continue;
      if(distM(c.pos.x,c.pos.z,ped.pos.x,ped.pos.z)<10)panic(ped,c.pos);
    }
    if(S.wanted>=3&&distM(p.pos.x,p.pos.z,ped.pos.x,ped.pos.z)<14)panic(ped,p.pos);
    let spd=1.3,tx,tz;
    if(ped.state==='panic'){
      ped.panicT-=dt;
      if(ped.panicT<=0)ped.state='walk';
      spd=6.6;
      tx=ped.pos.x+(ped.pos.x-ped.panicFrom.x);
      tz=ped.pos.z+(ped.pos.z-ped.panicFrom.z);
      if(distM(ped.pos.x,ped.pos.z,tx,tz)<2){ped.wp=newWpPed(ped);ped.state='walk';}
    }else{
      tx=ped.wp.x;tz=ped.wp.z;
      if(distM(ped.pos.x,ped.pos.z,tx,tz)<1.5){ped.wp=newWpPed(ped);tx=ped.wp.x;tz=ped.wp.z;}
    }
    const dx=tx-ped.pos.x,dz=tz-ped.pos.z,l=Math.hypot(dx,dz)||1;
    ped.pos.x+=dx/l*spd*dt;ped.pos.z+=dz/l*spd*dt;
    collideCircle(ped.pos,0.4);
    ped.yaw=angLerp(ped.yaw,yawFromDir(dx/l,dz/l),Math.min(1,dt*6));
    ped.h.mesh.position.set(ped.pos.x,0,ped.pos.z);
    ped.h.mesh.rotation.y=ped.yaw;
    animateHuman(ped.h,spd,dt,false);
  }
  G.pedSpawnT=(G.pedSpawnT||0)+dt;
  if(G.pedSpawnT>0.5){G.pedSpawnT=0;spawnPedsAround();}
  const pp=S.inCar?S.inCar.pos:p.pos;
  for(let i=G.peds.length-1;i>=0;i--){
    const ped=G.peds[i];
    if(!ped.dead&&distM(ped.pos.x,ped.pos.z,pp.x,pp.z)>200){G.scene.remove(ped.h.mesh);G.peds.splice(i,1);}
  }
}

// ---------- копы (пешком) ----------
function spawnFootCop(x,z){
  const h=makeHuman(0x27437a,0x1c2438,0xd9b08c);
  const cop={h,pos:V3(x,0,z),yaw:0,speed:0,hp:45,state:'chase',shootCd:rand(0.5,2),deadT:0};
  h.mesh.position.set(x,0,z);G.scene.add(h.mesh);
  G.cops.push(cop);
  return cop;
}
function updateCops(dt){
  const p=G.player;
  const tp=S.inCar?S.inCar.pos:V3(p.pos.x,0,p.pos.z);
  for(let i=G.cops.length-1;i>=0;i--){
    const cop=G.cops[i];
    if(cop.dead){
      cop.deadT-=dt;
      if(cop.deadT<=0){G.scene.remove(cop.h.mesh);G.cops.splice(i,1);}
      continue;
    }
    const d=distM(cop.pos.x,cop.pos.z,tp.x,tp.z);
    let spd=0;
    if(S.dead||S.bustT>0.2){spd=0;}
    else if(d>2.0){spd=5.6;const dx=tp.x-cop.pos.x,dz=tp.z-cop.pos.z,l=Math.hypot(dx,dz)||1;
      cop.pos.x+=dx/l*spd*dt;cop.pos.z+=dz/l*spd*dt;
      collideCircle(cop.pos,0.4);
      cop.yaw=angLerp(cop.yaw,yawFromDir(dx/l,dz/l),Math.min(1,dt*8));
    }else{
      cop.yaw=angLerp(cop.yaw,yawFromDir(tp.x-cop.pos.x,tp.z-cop.pos.z),Math.min(1,dt*10));
    }
    // арест
    if(!S.inCar&&!S.dead&&d<2.2&&S.wanted>0){
      G.player.bustT=Math.min(2.2,G.player.bustT+dt);
      if(G.player.bustT>=2.2){busted();return;}
    }
    // стрельба
    cop.shootCd-=dt;
    if(cop.shootCd<=0&&d<24&&d>1.6&&!blocked(cop.pos,tp)){
      cop.shootCd=1.25+rand(0,0.7);
      addFx(V3(cop.pos.x,1.5,cop.pos.z),'muzzle',0.08);
      noiseSfx(0.08,1600,0.22);
      const hitP=clamp(1.05-d/26,0.2,0.85);
      if(Math.random()<hitP){
        if(S.inCar){S.inCar.hp-=6;sfx.hit();if(S.inCar.hp<=0)explodeCar(S.inCar);}
        else damagePlayer(7+rand(0,5));
      }
    }
    cop.h.mesh.position.set(cop.pos.x,0,cop.pos.z);
    cop.h.mesh.rotation.y=cop.yaw;
    animateHuman(cop.h,spd,dt,d<24);
  }
}

// ---------- бандиты (миссии) ----------
function spawnGang(x,z){
  const h=makeHuman(pick([0x7a1f1f,0x1f6a3a,0x5a1f6a]),0x1a1a1e,0xc9906a);
  const gang={h,pos:V3(x,0,z),yaw:0,speed:0,hp:35,state:'gang',shootCd:rand(0.3,1.5),deadT:0,home:V3(x,0,z)};
  h.mesh.position.set(x,0,z);G.scene.add(h.mesh);
  G.gang.push(gang);
  return gang;
}
function spawnGangGroup(cx,cz,n,r){
  for(let i=0;i<n;i++){
    const a=rand(0,6.28),rr=rand(2,r||10);
    const x=cx+Math.sin(a)*rr,z=cz+Math.cos(a)*rr;
    if(!collideCircle({x,z},0.5))spawnGang(x,z);
  }
}
function updateGang(dt){
  const p=G.player;
  const tp=S.inCar?S.inCar.pos:V3(p.pos.x,0,p.pos.z);
  for(let i=G.gang.length-1;i>=0;i--){
    const g=G.gang[i];
    if(g.dead){
      g.deadT-=dt;
      if(g.deadT<=0){G.scene.remove(g.h.mesh);G.gang.splice(i,1);}
      continue;
    }
    const d=distM(g.pos.x,g.pos.z,tp.x,tp.z);
    let spd=0;
    if(d>2.2&&d<70&&!S.dead){
      spd=5.2;
      const dx=tp.x-g.pos.x,dz=tp.z-g.pos.z,l=Math.hypot(dx,dz)||1;
      g.pos.x+=dx/l*spd*dt;g.pos.z+=dz/l*spd*dt;
      collideCircle(g.pos,0.4);
      g.yaw=angLerp(g.yaw,yawFromDir(dx/l,dz/l),Math.min(1,dt*8));
    }else if(d>=70){
      // бродит у своей зоны
      if(!g.wp)g.wp=V3(g.home.x+rand(-8,8),0,g.home.z+rand(-8,8));
      const dx=g.wp.x-g.pos.x,dz=g.wp.z-g.pos.z,l=Math.hypot(dx,dz)||1;
      if(l<1)g.wp=V3(g.home.x+rand(-8,8),0,g.home.z+rand(-8,8));
      spd=1.6;
      g.pos.x+=dx/l*spd*dt;g.pos.z+=dz/l*spd*dt;
      g.yaw=angLerp(g.yaw,yawFromDir(dx/l,dz/l),Math.min(1,dt*5));
    }
    g.shootCd-=dt;
    if(g.shootCd<=0&&d<26&&!blocked(g.pos,tp)){
      g.shootCd=1.5+rand(0,0.8);
      addFx(V3(g.pos.x,1.5,g.pos.z),'muzzle',0.08);
      noiseSfx(0.08,1600,0.2);
      if(Math.random()<clamp(0.9-d/34,0.2,0.75)){
        if(S.inCar){S.inCar.hp-=5;if(S.inCar.hp<=0)explodeCar(S.inCar);}
        else damagePlayer(9+rand(0,4));
      }
    }
    g.h.mesh.position.set(g.pos.x,0,g.pos.z);
    g.h.mesh.rotation.y=g.yaw;
    animateHuman(g.h,spd,dt,d<26);
  }
}
function clearGang(){
  for(const g of G.gang)if(!g.dead)G.scene.remove(g.h.mesh);
  G.gang.length=0;
}
