'use strict';
// ============ GTA CRIMINAL: игрок — движение, камера, стрельба, смерть ============
const dirFromYaw=y=>V3(-Math.sin(y),0,-Math.cos(y));
const yawFromDir=(mx,mz)=>Math.atan2(-mx,-mz);

function initPlayer(){
  const h=makeHuman(0x2f6f3f,0x2a3350);
  G.player={h,pos:G.POINTS.spawn.clone(),yaw:0,y:0,vy:0,shootCd:0,speed:0,deadT:0,bustT:0};
  h.mesh.position.set(G.player.pos.x,0,G.player.pos.z);
  G.scene.add(h.mesh);
}

function updatePlayer(dt){
  const p=G.player;
  if(S.dead){
    p.deadT-=dt;
    if(p.deadT<=0)respawnPlayer();
    return;
  }
  if(S.inCar){p.h.mesh.visible=false;return;}
  if(p.bustT>0){
    p.bustT-=dt;
    if(p.bustT<=0)busted();
    animateHuman(p.h,0,dt,false);
    return;
  }
  p.h.mesh.visible=true;
  // движение
  const fw=(held('KeyW')?1:0)-(held('KeyS')?1:0);
  const st=(held('KeyD')?1:0)-(held('KeyA')?1:0);
  const run=held('ShiftLeft')||held('ShiftRight');
  let spd=0,mx=0,mz=0;
  if(fw||st){
    spd=run?CONFIG.RUN:CONFIG.WALK;
    const fx=Math.sin(G.camYaw),fz=Math.cos(G.camYaw);
    const rx=-fz,rz=fx;
    mx=fx*fw+rx*st;mz=fz*fw+rz*st;
    const l=Math.hypot(mx,mz);mx/=l;mz/=l;
  }
  p.pos.x+=mx*spd*dt;p.pos.z+=mz*spd*dt;
  p.speed=spd;
  // прыжок
  if((held('Space'))&&p.y<=0.01&&p.vy===0)p.vy=6.2;
  if(p.vy!==0||p.y>0){p.y+=p.vy*dt;p.vy-=17*dt;if(p.y<=0){p.y=0;p.vy=0;}}
  // коллизии
  collideCircle(p.pos,0.45);
  for(const c of G.cars){
    if(c.dead)continue;
    const d=distM(p.pos.x,p.pos.z,c.pos.x,c.pos.z);
    if(d<2.4&&d>0.01){
      const push=(2.4-d);
      p.pos.x+=(p.pos.x-c.pos.x)/d*push;p.pos.z+=(p.pos.z-c.pos.z)/d*push;
      if(c.state==='traffic'&&c.speed>6){damagePlayer(c.speed*2.2);c.speed*=0.4;}
    }
  }
  // поворот к направлению движения
  if(spd>0){
    const ty=yawFromDir(mx,mz);
    p.yaw=angLerp(p.yaw,ty,Math.min(1,dt*10));
  }else if(mouseDown){
    p.yaw=angLerp(p.yaw,G.camYaw,Math.min(1,dt*12));
  }
  p.h.mesh.position.set(p.pos.x,p.y,p.pos.z);
  p.h.mesh.rotation.y=p.yaw;
  animateHuman(p.h,spd,dt,mouseDown);
  // стрельба
  p.shootCd-=dt;
  if(mouseDown&&p.shootCd<=0){
    p.shootCd=0.32;
    playerShoot();
  }
  // сесть в машину
  if(pressed('KeyF')){
    let best=null,bd=3.6;
    for(const c of G.cars){
      if(c.dead)continue;
      const d=distM(p.pos.x,p.pos.z,c.pos.x,c.pos.z);
      if(d<bd){bd=d;best=c;}
    }
    if(best)enterCar(best);
  }
  // взаимодействие с маркерами
  if(pressed('KeyE'))markerInteract();
}

function playerShoot(){
  if(S.ammo<=0){notify('Нет патронов! Купи в 24/7 (E)');return;}
  S.ammo--;
  sfx.shoot();
  const p=G.player;
  p.h.gun.visible=true;
  addFx(V3(p.pos.x+Math.sin(G.camYaw)*0.8,1.5+p.y,p.pos.z+Math.cos(G.camYaw)*0.8),'muzzle',0.08);
  const camDir=V3();G.camera.getWorldDirection(camDir);
  const camPos=G.camera.position.clone();
  const t=rayHitWorld(camPos,camDir,140);
  const aimPt=camPos.clone().add(camDir.clone().multiplyScalar(Math.max(t,6)));
  const origin=V3(p.pos.x,1.5+p.y,p.pos.z);
  const dir=aimPt.sub(origin);
  let len=dir.length();dir.normalize();
  const wallT=rayHitWorld(origin,dir,len);
  len=wallT;
  // поиск цели вдоль луча
  let bestT=len+2,bestE=null,bestKind=null;
  const tryEnt=(e,r,kind,hp)=>{
    if(e.dead)return;
    const v=V3(e.pos.x-origin.x,e.pos.y-origin.y,e.pos.z-origin.z);
    const proj=v.dot(dir);
    if(proj<0.5||proj>bestT)return;
    const perp2=v.lengthSq()-proj*proj;
    if(perp2<r*r){bestT=proj;bestE=e;bestKind=kind;}
  };
  for(const e of G.peds)tryEnt(e,0.55,'ped',e);
  for(const e of G.cops)tryEnt(e,0.55,'cop',e);
  for(const e of G.gang)tryEnt(e,0.55,'gang',e);
  for(const e of G.cars)if(e!==G.playerCar)tryEnt(e,1.9,'car',e);
  if(bestE){
    const hp=V3(origin.x+dir.x*bestT,origin.y+dir.y*bestT,origin.z+dir.z*bestT);
    if(bestKind==='car'){
      bestE.hp-=9;sfx.hit();addFx(hp,'blood',0.3);
      if(bestE.hp<=0)explodeCar(bestE);
      else if(bestE.type!=='police'&&chance(0.5))raiseWanted(1,'Стрельба по машинам');
    }else{
      bestE.hp-=bestKind==='ped'?12:(bestKind==='cop'?14:13);
      addFx(hp,'blood',0.4);sfx.hit();
      if(bestE.hp<=0)killHuman(bestE,bestKind);
    }
  }else{
    const hp=V3(origin.x+dir.x*len,origin.y+dir.y*len,origin.z+dir.z*len);
    addFx(hp,'muzzle',0.15);
  }
  G.camPitch=clamp(G.camPitch+0.006,0.05,1.3);
}

function killHuman(e,kind){
  e.dead=true;e.deadT=18;e.state='dead';
  deadPose(e.h);
  addFx(V3(e.pos.x,0.6,e.pos.z),'blood',1.2);
  if(kind==='ped'){raiseWanted(2,'Убийство на глазах у свидетелей');S.stats.kills++;S.money+=5;}
  if(kind==='cop'){raiseWanted(Math.min(4,S.wanted+1),'Убийство полицейского');S.stats.cops++;S.money+=30;}
  if(kind==='gang'){S.money+=50;S.stats.kills++;notify('+$50 · бандит устранён',2);}
  // паника вокруг
  for(const pe of G.peds)if(!pe.dead&&distM(pe.pos.x,pe.pos.z,e.pos.x,e.pos.z)<26)panic(pe,e.pos);
}

function damagePlayer(dmg){
  if(S.dead||S.hurtCd>0)return;
  if(S.armor>0){const a=Math.min(S.armor,dmg*0.65);S.armor-=a;dmg-=a;}
  S.health-=dmg;G.hitFlash=0.6;sfx.hurt();
  S.hurtCd=0.18;
  if(S.health<=0){S.health=0;wasted();}
}
function wasted(){
  S.dead=true;bigMsg('WASTED','#c22',3000);
  S.money=Math.max(0,S.money-Math.floor(S.money*0.1));
  if(S.inCar)exitCar(true);
  deadPose(G.player.h);
  G.player.deadT=3.2;
  sirenStopAll();
  if(S.mission)failMission('Ты не дожил до конца дела');
}
function busted(){
  S.bustedT=0;
  bigMsg('BUSTED','#4466cc',3000);
  S.money=Math.max(0,S.money-Math.floor(S.money*0.2));
  respawnAt(G.POINTS.police);
  if(S.mission)failMission('Тебя забрала полиция');
}
function respawnPlayer(){respawnAt(G.POINTS.hospital);}
function respawnAt(pt){
  S.dead=false;S.health=S.maxHealth;S.armor=0;S.wanted=0;S.wantedHeat=0;
  const p=G.player;
  p.pos.set(pt.x,0,pt.z+6);p.y=0;p.vy=0;p.deadT=0;p.bustT=0;
  p.h.mesh.rotation.x=0;p.h.mesh.position.set(p.pos.x,0,p.pos.z);
  clearCops();
  notify('Ты очнулся. Розыск сброшен.');
}

// ---------- камера ----------
function updateCamera(dt){
  const p=G.player;
  const mvx=keys._mdx||0,mvy=keys._mdy||0;
  keys._mdx=0;keys._mdy=0;
  G.camYaw-=mvx*0.0026;
  G.camPitch=clamp(G.camPitch+mvy*0.0022,0.03,1.25);
  let target,dist=G.camDist,height=1.6;
  if(S.inCar){
    const c=S.inCar;
    target=c.pos;
    dist=G.camDist+3.4;
    if(Math.abs(c.speed)>2)G.camYaw=angLerp(G.camYaw,c.yaw+Math.PI,Math.min(1,dt*(1.5+Math.abs(c.speed)*0.08)));
  }else{
    target=p.pos;
  }
  const cp=target.clone().add(V3(
    -Math.sin(G.camYaw)*Math.cos(G.camPitch)*dist,
    height+Math.sin(G.camPitch)*dist,
    -Math.cos(G.camYaw)*Math.cos(G.camPitch)*dist
  ));
  // не даём камере уходить под землю/в стены
  const head=V3(target.x,1.7,target.z);
  const off=cp.clone().sub(head);
  const l=off.length();off.normalize();
  const t=rayHitWorld(head,off,l);
  if(t<l)cp.copy(head).add(off.multiplyScalar(Math.max(1,t-0.4)));
  if(cp.y<0.6)cp.y=0.6;
  G.camera.position.copy(cp);
  G.camera.lookAt(target.x,target.y+height,target.z);
}
