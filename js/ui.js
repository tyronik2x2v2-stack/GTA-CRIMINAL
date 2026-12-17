'use strict';
// ============ GTA CRIMINAL: HUD, миникарта, день/ночь, меню ============
const UI={};
function initUI(){
  UI.money=document.getElementById('money');
  UI.hp=document.getElementById('hpFill');
  UI.ap=document.getElementById('apFill');
  UI.stars=document.getElementById('stars');
  UI.clock=document.getElementById('clock');
  UI.ammo=document.getElementById('ammo');
  UI.weapon=document.getElementById('weapon');
  UI.speed=document.getElementById('speed');
  UI.obj=document.getElementById('objective');
  UI.hint=document.getElementById('hint');
  UI.notes=document.getElementById('notes');
  UI.vig=document.getElementById('vignette');
  UI.cross=document.getElementById('crosshair');
  UI.map=document.getElementById('minimap');
  UI.mctx=UI.map.getContext('2d');

  document.getElementById('btnStart').addEventListener('click',startGame);
  document.getElementById('btnResume').addEventListener('click',()=>{
    document.getElementById('pauseScr').classList.remove('on');
    S.paused=false;requestPointerLock();
  });
  document.getElementById('btnSave').addEventListener('click',()=>saveGame());
  document.getElementById('btnRestart').addEventListener('click',()=>{
    wipeSave();location.reload();
  });
  document.getElementById('c').addEventListener('click',()=>{
    if(S.started&&!S.paused&&!S.shopOpen&&!document.pointerLockElement)requestPointerLock();
  });
  document.addEventListener('pointerlockchange',()=>{
    if(!document.pointerLockElement&&S.started&&!S.paused&&!S.shopOpen){
      S.paused=true;
      document.getElementById('pauseScr').classList.add('on');
    }
  });
  addEventListener('keydown',e=>{
    if(e.code==='Escape'&&S.shopOpen)closeShop();
  });
}
function startGame(){
  audioInit();
  S.started=true;S.running=true;S.paused=false;
  document.getElementById('startScr').classList.remove('on');
  requestPointerLock();
  notify('Добро пожаловать в Лос-Криминалос!',4);
  notify('Жёлтый маркер у дома — дело от Тони',6);
  const sv=loadGame();
  if(sv)notify('Сейв загружен: $'+sv.money,4);
}
function requestPointerLock(){
  const c=document.getElementById('c');
  c.requestPointerLock&&c.requestPointerLock();
}

function updateHUD(dt){
  UI.money.textContent='$'+S.money;
  UI.hp.style.width=(S.health/S.maxHealth*100)+'%';
  UI.ap.style.width=S.armor+'%';
  UI.stars.textContent=S.wanted>0?'★'.repeat(S.wanted):'';
  UI.stars.style.color=S.wanted>=3?'#ff4444':'#ffd23e';
  const h=Math.floor(S.tod),mm=Math.floor((S.tod%1)*60);
  UI.clock.textContent=(h<10?'0':'')+h+':'+(mm<10?'0':'')+mm;
  UI.ammo.textContent=S.ammo;
  if(S.inCar){
    UI.speed.style.opacity=1;
    UI.speed.textContent=Math.round(Math.abs(S.inCar.speed)*3.6)+' км/ч';
    UI.cross.style.opacity=0;
  }else{
    UI.speed.style.opacity=0;
    UI.cross.style.opacity=S.dead?0:0.7;
  }
  const mt=missionText();
  if(mt){UI.obj.style.display='block';UI.obj.textContent=mt;}
  else UI.obj.style.display='none';
  // подсказки
  const p=S.inCar?S.inCar.pos:G.player.pos;
  let hint='';
  if(S.inCar)hint='F — выйти из машины';
  else{
    for(const m of G.markers){
      if(m.kind==='waypoint')continue;
      if(distM(m.x,m.z,p.x,p.z)<3.2){
        hint=m.kind==='mission'?(S.mission?'':'E — взять дело'):(m.kind==='shop'?'E — магазин':m.kind==='hospital'?'E — подлечиться ($60)':'E — действие');
        break;
      }
    }
    let bd=3.6,carNear=false;
    for(const c of G.cars){if(!c.dead&&distM(c.pos.x,c.pos.z,p.x,p.z)<bd){carNear=true;break;}}
    if(carNear&&!hint)hint='F — сесть в машину';
  }
  UI.hint.style.display=hint?'block':'none';
  UI.hint.textContent=hint;
  // уведомления
  for(let i=NOTES.length-1;i>=0;i--){
    NOTES[i].t+=dt;
    if(NOTES[i].t>NOTES[i].dur)NOTES.splice(i,1);
  }
  UI.notes.innerHTML=NOTES.slice(-4).map(n=>'<div class="note">'+n.text+'</div>').join('');
  // урон
  UI.vig.style.boxShadow=S.hurtCd>0?'inset 0 0 160px rgba(200,0,0,.55)':'inset 0 0 140px rgba(0,0,0,0)';
}

// ---------- миникарта ----------
function drawMinimap(){
  const ctx=UI.mctx,W=220,R=W/2,view=115,sc=R/view;
  const p=S.inCar?S.inCar.pos:G.player.pos;
  ctx.save();
  ctx.clearRect(0,0,W,W);
  ctx.beginPath();ctx.arc(R,R,R-1,0,7);ctx.clip();
  ctx.fillStyle='#22331f';ctx.fillRect(0,0,W,W);
  const w2m=(wx,wz)=>[R+(wx-p.x)*sc,R-(wz-p.z)*sc];
  const rects=(list,color)=>{
    ctx.fillStyle=color;
    for(const b of list){
      if(b.x2<p.x-view||b.x1>p.x+view||b.z2<p.z-view||b.z1>p.z+view)continue;
      const [x1,y1]=w2m(b.x1,b.z1),[x2,y2]=w2m(b.x2,b.z2);
      ctx.fillRect(Math.min(x1,x2),Math.min(y1,y2),Math.abs(x2-x1),Math.abs(y2-y1));
    }
  };
  // дороги
  ctx.fillStyle='#4a4a4e';
  for(const c of G.roadsC){
    if(Math.abs(c-p.z)<view+8){const [,y]=w2m(0,c);ctx.fillRect(0,y-7*sc,W,14*sc);}
    if(Math.abs(c-p.x)<view+8){const [x]=w2m(c,0);ctx.fillRect(x-7*sc,0,14*sc,W);}
  }
  rects(G.mm,'#666a70');
  rects(G.parks.map(pk=>({x1:pk.cx-25,z1:pk.cz-25,x2:pk.cx+25,z2:pk.cz+25})),'#3a5a2e');
  // маркеры
  const dot=(x,z,color,r)=>{
    const [mx,my]=w2m(x,z);
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(mx,my,r||3,0,7);ctx.fill();
  };
  const clampDot=(x,z,color,r,blink)=>{
    const d=distM(x,z,p.x,p.z);
    if(d<view-6){dot(x,z,color,r);return;}
    const a=Math.atan2(x-p.x,z-p.z);
    const mx=R+Math.sin(a)*(R-8),my=R-Math.cos(a)*(R-8);
    if(!blink||Math.floor(G.time*3)%2===0){
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(mx,my,r||4,0,7);ctx.fill();
    }
  };
  for(const m of G.markers){
    if(m.kind==='waypoint')continue;
    const col=m.kind==='mission'?0xffd23e:(m.kind==='shop'?0xff8c20:(m.kind==='hospital'?0xff4444:(m.kind==='police'?0x4466ff:0x999999)));
    clampDot(m.x,m.z,'#'+col.toString(16).padStart(6,'0'),4,true);
  }
  if(S.mission&&S.mission.steps[S.mission.step]&&S.mission.steps[S.mission.step].pos){
    const st=S.mission.steps[S.mission.step];
    clampDot(st.pos.x,st.pos.z,'#ffe680',5,true);
  }
  // машины
  for(const c of G.cars){
    if(c.dead)continue;
    const d=distM(c.pos.x,c.pos.z,p.x,p.z);
    if(d>view)continue;
    dot(c.pos.x,c.pos.z,c.state==='copcar'?'#3366ff':'#cccccc',c.state==='copcar'?3.4:2.2);
  }
  for(const e of G.cops)if(!e.dead)dot(e.pos.x,e.pos.z,'#ff3333',2.6);
  for(const e of G.gang)if(!e.dead)dot(e.pos.x,e.pos.z,'#ff7733',2.6);
  // игрок
  ctx.save();
  ctx.translate(R,R);
  const yawH=S.inCar?S.inCar.yaw:G.player.yaw;
  ctx.rotate(yawH+Math.PI);
  ctx.fillStyle='#ffffff';
  ctx.beginPath();ctx.moveTo(0,-6);ctx.lineTo(4.5,5);ctx.lineTo(-4.5,5);ctx.closePath();ctx.fill();
  ctx.restore();
  ctx.restore();
}

// ---------- день/ночь ----------
const C_DAY=new THREE.Color(0x87b8e8),C_NIGHT=new THREE.Color(0x0a0e1c),C_DAWN=new THREE.Color(0xd88a50);
function updateDayNight(dt){
  S.tod=(S.tod+dt*24/CONFIG.DAY_LEN)%24;
  const t=S.tod;
  const sunA=((t-6)/12)*Math.PI;
  const up=clamp(Math.sin(sunA),0,1);
  const dayF=clamp(up*1.4,0,1);
  const dawnF=clamp(1-Math.abs(up-0.25)*5,0,1)*(t<8||t>17?1:0.3);
  G.sun.intensity=0.15+dayF*0.75;
  G.sun.position.set(Math.cos(sunA)*220,Math.max(18,Math.sin(sunA)*200),80);
  G.amb.intensity=0.2+dayF*0.45;
  G.hemi.intensity=0.25+dayF*0.5;
  const sky=C_NIGHT.clone().lerp(C_DAY,dayF);
  if(dawnF>0)sky.lerp(C_DAWN,dawnF*0.5);
  G.scene.background=sky;
  G.fog.color=sky;
  const night=dayF<0.35;
  G.buildMat.emissiveIntensity=night?0.75:0;
  G.lampHeads.material.color.setHex(night?0xffe9a8:0x5a564c);
}
