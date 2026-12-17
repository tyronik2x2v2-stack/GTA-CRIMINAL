'use strict';
// ============ GTA CRIMINAL: машины — трафик, угон, вождение, полиция-авто ============
function lanePos(axis,dir,roadC,along){
  return axis==='x'?{x:along,z:roadC+dir*3.5}:{x:roadC-dir*3.5,z:along};
}
function nearestRoad(v){
  const HALF=CONFIG.CITY_N*CONFIG.CELL/2;
  const idx=clamp(Math.round((v+HALF)/CONFIG.CELL),0,CONFIG.CITY_N);
  return -HALF+idx*CONFIG.CELL;
}
function spawnCar(type,mode,x,z,axis,dir,roadC){
  const c=makeCar(type);
  c.state=mode||'traffic';
  c.pos.set(x,0,z);
  if(axis)c.ai={mode:'traffic',axis,dir,roadC,turnCd:rand(1,3),targetYaw:0,cruise:rand(8,13),lateral:0};
  c.yaw=axis?(axis==='x'?yawFromDir(dir,0):yawFromDir(0,dir)):rand(0,6.28);
  if(c.ai)c.ai.targetYaw=c.yaw;
  c.mesh.rotation.y=c.yaw;
  G.scene.add(c.mesh);
  G.cars.push(c);
  return c;
}
function spawnTrafficAround(){
  const p=S.inCar?S.inCar.pos:G.player.pos;
  for(let tries=0;tries<12&&trafficCount()<CONFIG.TRAFFIC_MAX;tries++){
    const roadC=pick(G.roadsC),axis=chance(0.5)?'x':'z',dir=chance(0.5)?1:-1;
    const along=rand(-400,400);
    const lp=lanePos(axis,dir,roadC,along);
    const d=distM(lp.x,lp.z,p.x,p.z);
    if(d<70||d>240)continue;
    spawnCar(pick(['sedan','sedan','taxi','van','sports']),'traffic',lp.x,lp.z,axis,dir,roadC);
  }
}
function trafficCount(){return G.cars.filter(c=>c.state==='traffic').length;}
function spawnParkedCars(n){
  const HALF=CONFIG.CITY_N*CONFIG.CELL/2;
  for(let i=0;i<n;i++){
    const roadC=pick(G.roadsC),axis=chance(0.5)?'x':'z';
    const along=rand(-420,420);
    const side=chance(0.5)?1:-1;
    const lp=axis==='x'?{x:along,z:roadC+side*5.7}:{x:roadC+side*5.7,z:along};
    spawnCar(pick(['sedan','van','sports','taxi']),'parked',lp.x,lp.z,axis,side,roadC);
  }
}

function updateTraffic(dt){
  // трафик
  for(let i=G.cars.length-1;i>=0;i--){
    const c=G.cars[i];
    if(c.dead)continue;
    if(c.state==='traffic')updateTrafficCar(c,dt);
    else if(c.state==='copcar')updateCopCar(c,dt);
    else if(c.state==='player')continue;
    // сигналы полиции
    if(c.type==='police'&&c.barL){
      const on=c.state==='copcar'&&S.wanted>0;
      c.barL.visible=on&&Math.floor(G.time*6)%2===0;
      c.barR.visible=on&&Math.floor(G.time*6)%2===1;
    }
  }
  // удаление далёких
  const pp=S.inCar?S.inCar.pos:G.player.pos;
  for(let i=G.cars.length-1;i>=0;i--){
    const c=G.cars[i];
    if(c===S.inCar)continue;
    if(c.state==='parked'&&distM(c.pos.x,c.pos.z,pp.x,pp.z)>320){G.scene.remove(c.mesh);G.cars.splice(i,1);}
    else if((c.state==='traffic'||c.state==='copcar')&&distM(c.pos.x,c.pos.z,pp.x,pp.z)>260){G.scene.remove(c.mesh);G.cars.splice(i,1);}
  }
  G.spawnT=(G.spawnT||0)+dt;
  if(G.spawnT>0.6){G.spawnT=0;spawnTrafficAround();}
}

function obstacleAhead(c){
  const px=c.pos.x,pz=c.pos.z;
  let ax,az;
  if(c.ai.mode==='copcar'){const tp=S.inCar?S.inCar.pos:G.player.pos;return distM(px,pz,tp.x,tp.z)<6;}
  const dirV=c.ai.axis==='x'?V3(c.ai.dir,0,0):V3(0,0,c.ai.dir);
  for(const o of G.cars){
    if(o===c||o.dead)continue;
    const dx=o.pos.x-px,dz=o.pos.z-pz;
    const fwd=dx*dirV.x+dz*dirV.z,lat=Math.abs(dx*dirV.z-dz*dirV.x);
    if(fwd>0.5&&fwd<8.5&&lat<2.4)return true;
  }
  const p=G.player;
  if(!S.inCar&&!p.dead&&p.bustT<=0){
    const dx=p.pos.x-px,dz=p.pos.z-pz;
    const fwd=dx*dirV.x+dz*dirV.z,lat=Math.abs(dx*dirV.z-dz*dirV.x);
    if(fwd>0.5&&fwd<6&&lat<2)return true;
  }
  for(const e of G.peds.concat(G.cops)){
    if(e.dead)continue;
    const dx=e.pos.x-px,dz=e.pos.z-pz;
    const fwd=dx*dirV.x+dz*dirV.z,lat=Math.abs(dx*dirV.z-dz*dirV.x);
    if(fwd>0.5&&fwd<7&&lat<2)return true;
  }
  return false;
}

function updateTrafficCar(c,dt){
  const ai=c.ai;
  const blockedAhead=obstacleAhead(c);
  if(blockedAhead)c.speed=Math.max(0,c.speed-16*dt);
  else c.speed=Math.min(ai.cruise,c.speed+7*dt);
  if(c.speed<0.05)return;
  // трафик сбивает пешеходов
  if(c.speed>3)for(const e of G.peds){
    if(!e.dead&&distM(e.pos.x,e.pos.z,c.pos.x,c.pos.z)<2)killHuman(e,'ped');
  }
  // поворот на перекрёстке
  const along=ai.axis==='x'?c.pos.x:c.pos.z;
  const rc=nearestRoad(along);
  ai.turnCd-=dt;
  if(Math.abs(along-rc)<1.6&&ai.turnCd<=0&&chance(0.4)){
    const newAxis=ai.axis==='x'?'z':'x';
    const newDir=chance(0.5)?1:-1;
    ai.axis=newAxis;ai.dir=newDir;ai.roadC=rc;
    ai.turnCd=rand(2,4);
    ai.targetYaw=newAxis==='x'?yawFromDir(newDir,0):yawFromDir(0,newDir);
  }
  // позиция
  if(Math.abs(angDiff(c.yaw,ai.targetYaw))>0.08){
    c.yaw=angLerp(c.yaw,ai.targetYaw,Math.min(1,dt*3.2));
    const dv=dirFromYaw(c.yaw).multiplyScalar(c.speed*dt);
    c.pos.x+=dv.x;c.pos.z+=dv.z;
  }else{
    c.pos.x+=ai.axis==='x'?ai.dir*c.speed*dt:0;
    c.pos.z+=ai.axis==='z'?ai.dir*c.speed*dt:0;
    // держим полосу
    if(ai.axis==='x')c.pos.z=lerp(c.pos.z,ai.roadC+ai.dir*3.5,0.2);
    else c.pos.x=lerp(c.pos.x,ai.roadC-ai.dir*3.5,0.2);
  }
  c.mesh.rotation.y=c.yaw;
  c.mesh.position.set(c.pos.x,0,c.pos.z);
  // колёса
  c.wheels.forEach(w=>w.rotation.x+=c.speed*dt*2.5);
}

// ---------- вождение игрока ----------
function enterCar(car){
  if(S.inCar||S.dead||car.dead)return;
  const wasTraffic=car.state==='traffic';
  S.inCar=car;G.playerCar=car;
  car.state='player';
  car.ai={mode:'player'};
  G.player.h.mesh.visible=false;
  G.player.pos.copy(car.pos);
  if(wasTraffic){S.stats.cars++;raiseWanted(1,'Угон машины при свидетелях');}
  sfx.engine(true,0);
}
function exitCar(silent){
  const c=S.inCar;if(!c)return;
  const yaw=c.yaw;
  const rx=Math.cos(yaw),rz=-Math.sin(yaw);
  G.player.pos.set(c.pos.x+rx*2.6,0,c.pos.z+rz*2.6);
  collideCircle(G.player.pos,0.45);
  S.inCar=null;G.playerCar=null;
  c.state='parked';c.ai={mode:'parked'};
  G.player.h.mesh.visible=true;
  sfx.engine(false);
  if(!silent)notify('Ты вышел из машины',1.5);
}
function updatePlayerCar(dt){
  const c=S.inCar;if(!c)return;
  const p=G.player;
  p.pos.copy(c.pos);
  if(S.dead)return;
  const throttle=(held('KeyW')?1:0)-(held('KeyS')?1:0);
  const steer=(held('KeyA')?1:0)-(held('KeyD')?1:0);
  const brake=held('Space');
  const maxSp=(c.type==='sports'?22:17);
  if(throttle>0)c.speed=Math.min(maxSp,c.speed+9.5*dt);
  else if(throttle<0)c.speed=Math.max(-8,c.speed-8*dt);
  if(brake)c.speed*=(1-3.2*dt);
  c.speed*=(1-0.55*dt);
  if(Math.abs(c.speed)>0.3){
    const st=steer*dt*clamp(2.1*Math.abs(c.speed)/12,0,1.7)*Math.sign(c.speed);
    c.yaw+=st;
  }
  const dir=dirFromYaw(c.yaw);
  const grip=brake?0.05:0.13;
  const desired=dir.multiplyScalar(c.speed);
  c.vel.x=lerp(c.vel.x,desired.x,Math.min(1,grip*dt*60));
  c.vel.z=lerp(c.vel.z,desired.z,Math.min(1,grip*dt*60));
  c.pos.x+=c.vel.x*dt;c.pos.z+=c.vel.z*dt;
  c.mesh.position.set(c.pos.x,0,c.pos.z);
  c.mesh.rotation.y=c.yaw;
  c.wheels.forEach(w=>w.rotation.x+=c.speed*dt*2.5);
  // столкновения со зданиями
  const before={x:c.pos.x,z:c.pos.z};
  if(collideCircle(c.pos,2.1)){
    const impact=Math.abs(c.speed);
    c.speed*=0.25;c.vel.multiplyScalar(0.25);
    if(impact>6){
      c.hp-=impact*2.2;sfx.hit();
      if(c.hp<=0)explodeCar(c);
    }
  }
  // столкновения с машинами
  for(const o of G.cars){
    if(o===c||o.dead)continue;
    const d=distM(c.pos.x,c.pos.z,o.pos.x,o.pos.z);
    if(d<4.1&&d>0.01){
      const push=(4.1-d)/2;
      const nx=(c.pos.x-o.pos.x)/d,nz=(c.pos.z-o.pos.z)/d;
      c.pos.x+=nx*push;c.pos.z+=nz*push;
      o.pos.x-=nx*push;o.pos.z-=nz*push;
      o.mesh.position.set(o.pos.x,0,o.pos.z);
      const rel=Math.abs(c.speed);
      if(rel>7){
        c.hp-=rel*1.4;o.hp-=rel*1.6;sfx.hit();
        if(o.type==='police')raiseWanted(Math.max(2,S.wanted),'Столкновение с полицией');
        if(c.hp<=0)explodeCar(c);
        if(o.hp<=0)explodeCar(o);
        c.speed*=0.4;
      }
    }
  }
  // сбиваем пешеходов
  if(Math.abs(c.speed)>4){
    for(const e of G.peds){
      if(e.dead)continue;
      if(distM(e.pos.x,e.pos.z,c.pos.x,c.pos.z)<2.2){
        killHuman(e,'ped');c.speed*=0.88;notify('Ты сбил пешехода!',2);
      }
    }
  }
  sfx.engine(true,Math.abs(c.speed)/18);
  // выход
  if(pressed('KeyF')&&!S.dead)exitCar();
}

// ---------- полиция-авто ----------
function spawnCopCar(){
  const p=S.inCar?S.inCar.pos:G.player.pos;
  for(let tries=0;tries<10;tries++){
    const roadC=pick(G.roadsC),axis=chance(0.5)?'x':'z',dir=chance(0.5)?1:-1;
    const along=rand(-400,400);
    const lp=lanePos(axis,dir,roadC,along);
    const d=distM(lp.x,lp.z,p.x,p.z);
    if(d<60||d>200)continue;
    const c=spawnCar('police','copcar',lp.x,lp.z,axis,dir,roadC);
    c.ai.mode='copcar';c.hp=140;
    return c;
  }
}
function updateCopCar(c,dt){
  const tp=S.inCar?S.inCar.pos:G.player.pos;
  const d=distM(c.pos.x,c.pos.z,tp.x,tp.z);
  const targetYaw=Math.atan2(-(tp.x-c.pos.x),-(tp.z-c.pos.z));
  c.yaw=angLerp(c.yaw,targetYaw,Math.min(1,dt*1.8));
  const wantSpeed=d>14?15:Math.max(4,d*0.8);
  c.speed=lerp(c.speed,wantSpeed,dt*1.2);
  if(d<3.6&&S.inCar){damagePlayer(5);}
  if(d<3.4&&!S.inCar){c.speed=0;
    if(Math.random()<dt*0.8)spawnFootCop(c.pos.x,c.pos.z);
  }
  const dv=dirFromYaw(c.yaw).multiplyScalar(c.speed*dt);
  c.pos.x+=dv.x;c.pos.z+=dv.z;
  if(collideCircle(c.pos,2.1)){c.speed*=0.3;}
  c.mesh.position.set(c.pos.x,0,c.pos.z);
  c.mesh.rotation.y=c.yaw;
  c.wheels.forEach(w=>w.rotation.x+=c.speed*dt*2.5);
  // загнал игрока в угол?
  if(!S.inCar&&d<4&&S.wanted>0){
    G.player.bustT=Math.min(2.5,G.player.bustT+dt*1.2);
    if(G.player.bustT>0.2&&!G.bustShown){G.bustShown=true;notify('Полицейский тебя догоняет — беги!',2);}
  }
}

// ---------- взрывы, розыск ----------
function explodeCar(c,byPlayer){
  if(c.dead)return;
  c.dead=true;c.state='wreck';c.speed=0;
  addFx(V3(c.pos.x,1.2,c.pos.z),'explosion',1.3,{smoked:true});
  addFx(V3(c.pos.x,0.8,c.pos.z),'fire',14);
  sfx.boom();
  c.mesh.traverse(o=>{if(o.isMesh&&o.material&&o.material.color&&!o.material.transparent)o.material=new THREE.MeshLambertMaterial({color:0x141414});});
  // урон вокруг
  const boom=(e,kind)=>{
    if(e.dead)return;
    if(distM(e.pos.x,e.pos.z,c.pos.x,c.pos.z)<5.5)killHuman(e,kind);
  };
  for(const e of G.peds)boom(e,'ped');
  for(const e of G.cops)boom(e,'cop');
  for(const e of G.gang)boom(e,'gang');
  if(S.inCar!==c&&distM(G.player.pos.x,G.player.pos.z,c.pos.x,c.pos.z)<6)damagePlayer(55);
  for(const o of G.cars){
    if(o===c||o.dead)continue;
    if(distM(o.pos.x,o.pos.z,c.pos.x,c.pos.z)<5){o.hp-=65;if(o.hp<=0)explodeCar(o);}
  }
  if(S.inCar===c){exitCar(true);damagePlayer(200);}
  if(byPlayer)raiseWanted(2,'Взрыв машины');
  sirenCheck();
}
function raiseWanted(level,reason){
  if(level>S.wanted){
    S.wanted=Math.min(5,level);
    notify(reason+'! Розыск: '+'★'.repeat(S.wanted),3.5);
    S.wantedHeat=0;
  }
}
function sirenCheck(){
  const near=G.cars.some(c=>c.state==='copcar'&&!c.dead&&(S.inCar?distM(c.pos.x,c.pos.z,S.inCar.pos.x,S.inCar.pos.z):distM(c.pos.x,c.pos.z,G.player.pos.x,G.player.pos.z))<95);
  sfx.siren(near&&S.wanted>0);
}
function sirenStopAll(){
  sfx.siren(false);
  for(const c of G.cars)if(c.state==='copcar'){c.state='traffic';if(!c.ai.axis)c.ai={mode:'traffic',axis:'x',dir:1,roadC:nearestRoad(c.pos.z),turnCd:2,targetYaw:c.yaw,cruise:9};}
}
function updateWanted(dt){
  if(S.wanted<=0){G.player.bustT=0;G.bustShown=false;return;}
  const p=S.inCar?S.inCar.pos:G.player.pos;
  let seen=false;
  for(const e of G.cops)if(!e.dead&&distM(e.pos.x,e.pos.z,p.x,p.z)<70&&!blocked(e.pos,p)){seen=true;break;}
  if(!seen)for(const c of G.cars)if(c.state==='copcar'&&!c.dead&&distM(c.pos.x,c.pos.z,p.x,p.z)<80){seen=true;break;}
  if(seen)S.wantedHeat=0;
  else{
    S.wantedHeat+=dt;
    if(S.wantedHeat>20){
      S.wanted--;S.wantedHeat=0;
      notify(S.wanted>0?'Розыск снижен: '+'★'.repeat(S.wanted):'Ты ушёл от полиции');
      if(S.wanted===0)clearCops();
    }
  }
  // спавн полиции
  const foot=G.cops.filter(c=>!c.dead).length;
  const wantFoot=Math.min(8,S.wanted*2);
  G.copSpawnT=(G.copSpawnT||0)+dt;
  if(foot<wantFoot&&G.copSpawnT>1.4){
    G.copSpawnT=0;
    const ang=rand(0,6.28),r=rand(55,85);
    const x=clamp(p.x+Math.sin(ang)*r,-450,450),z=clamp(p.z+Math.cos(ang)*r,-450,450);
    if(!collideCircle({x:x,z:z},0.5))spawnFootCop(x,z);
  }
  const copCars=G.cars.filter(c=>c.state==='copcar'&&!c.dead).length;
  if(S.wanted>=2&&copCars<Math.min(3,S.wanted-1))spawnCopCar();
  sirenCheck();
}
function clearCops(){
  for(const e of G.cops){if(!e.dead){G.scene.remove(e.h.mesh);}e.dead=true;}
  G.cops.length=0;
  for(let i=G.cars.length-1;i>=0;i--){
    const c=G.cars[i];
    if(c.state==='copcar'){G.scene.remove(c.mesh);G.cars.splice(i,1);}
  }
  sfx.siren(false);
}
