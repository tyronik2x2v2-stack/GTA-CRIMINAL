'use strict';
// ============ GTA CRIMINAL: маркеры, дела Тони, магазин, экономика ============
function addMarker(kind,x,z,color,label){
  const mesh=makeMarker(color);
  mesh.position.set(x,2.6,z);
  G.scene.add(mesh);
  G.markers.push({kind,x,z,mesh,label});
  return G.markers[G.markers.length-1];
}
function initMarkers(){
  addMarker('mission',G.POINTS.home.x,G.POINTS.home.z,0xffd23e,'Дела Тони');
  addMarker('shop',G.POINTS.shop.x,G.POINTS.shop.z,0xff8c20,'Магазин 24/7');
  addMarker('hospital',G.POINTS.hospital.x,G.POINTS.hospital.z,0xff4444,'Больница');
  addMarker('police',G.POINTS.police.x,G.POINTS.police.z,0x4466ff,'Полицейский участок');
  addMarker('garage',G.POINTS.garage.x,G.POINTS.garage.z,0x999999,'Гараж');
  // разбросанные ящики с патронами
  for(let i=0;i<8;i++){
    const a=rand(0,6.28),r=rand(100,380);
    const x=rand(-380,380),z=rand(-380,380);
    if(!collideCircle({x:x,z:z},0.6)){
      const pk=addPickup('ammo',x,z);
      pk.respawn=120;
    }
  }
}
function addPickup(kind,x,z){
  const mesh=makePickup(kind);
  mesh.position.set(x,0.6,z);
  G.scene.add(mesh);
  const pk={kind,x,z,mesh,active:true,respawn:0};
  G.pickups.push(pk);
  return pk;
}
function updatePickups(dt){
  const p=S.inCar?S.inCar.pos:G.player.pos;
  for(const pk of G.pickups){
    if(!pk.active){
      pk.respawn-=dt;
      if(pk.respawn<=0){pk.active=true;pk.mesh.visible=true;}
      continue;
    }
    pk.mesh.rotation.y+=dt*2;
    if(distM(pk.x,pk.z,p.x,p.z)<1.6&&!S.inCar){
      pk.active=false;pk.mesh.visible=false;
      if(pk.kind==='ammo'){S.ammo+=20;sfx.pickup();notify('+20 патронов',2);}
      if(pk.kind==='money'){S.money+=randi(20,80);sfx.cash();notify('Подобрал деньги',2);}
      if(pk.kind==='health'){S.health=Math.min(S.maxHealth,S.health+35);sfx.pickup();notify('+35 HP',2);}
      pk.respawn=pk.kind==='ammo'?120:60;
    }
  }
}
function markerInteract(){
  const p=S.inCar?S.inCar.pos:G.player.pos;
  let best=null,bd=3.2;
  for(const m of G.markers){
    if(m.kind==='waypoint')continue;
    const d=distM(m.x,m.z,p.x,p.z);
    if(d<bd){bd=d;best=m;}
  }
  if(!best)return;
  if(best.kind==='mission'){
    if(S.mission){notify('Дело уже в работе',1.5);return;}
    startMission(S.missionIdx);
  }else if(best.kind==='shop'){openShop();}
  else if(best.kind==='hospital'){
    if(S.health>=S.maxHealth)notify('Ты и так цел',1.5);
    else if(S.money>=60){S.money-=60;S.health=S.maxHealth;sfx.pickup();notify('Лечение: -$60');}
    else notify('Нужно $60 на лечение',2);
  }else if(best.kind==='police'){
    if(S.wanted>0&&S.money>=300){S.money-=300;S.wanted=0;S.wantedHeat=0;clearCops();notify('Взятка принята. Розыск сброшен (-$300)');}
    else if(S.wanted>0)notify('Взятка стоит $300',2);
    else notify('Участок. Не задерживайся здесь',1.5);
  }else if(best.kind==='garage'){
    notify('Гараж Тони. Сюда привозят угнанные машины',2);
  }
}

// ---------- дела ----------
function randZone(minD,maxD){
  const p=S.inCar?S.inCar.pos:G.player.pos;
  for(let i=0;i<20;i++){
    const bi=randi(0,CONFIG.CITY_N-1),bj=randi(0,CONFIG.CITY_N-1);
    const cx=-CONFIG.CITY_N*CONFIG.CELL/2+bi*CONFIG.CELL+CONFIG.CELL/2;
    const cz=-CONFIG.CITY_N*CONFIG.CELL/2+bj*CONFIG.CELL+CONFIG.CELL/2;
    const x=cx+rand(-24,24),z=cz+rand(-24,24);
    const d=distM(x,z,p.x,p.z);
    if(d>minD&&d<maxD)return V3(x,0,z);
  }
  return V3(p.x+150,0,p.z+40);
}
function missionDef(idx){
  const defs=[
    {title:'Первое дело',reward:300,steps:()=>[
      {t:'collect',pos:randZone(90,200),text:'Забери кейс за домом',r:3},
      {t:'return',text:'Отнеси кейс Тони'},
    ]},
    {title:'Разборка на складе',reward:450,steps:()=>[
      {t:'goto',pos:randZone(120,240),text:'Едь к складу — там бандиты',r:30},
      {t:'kill',count:4,text:'Устрани бандитов (0/4)'},
      {t:'return',text:'Вернись к Тони'},
    ]},
    {title:'Угон под заказ',reward:500,steps:()=>[
      {t:'car',pos:randZone(100,220),text:'Найди и забери заказанную машину'},
      {t:'deliver',text:'Привези машину в гараж'},
    ]},
    {title:'Тревожный груз',reward:700,steps:()=>[
      {t:'collect',pos:randZone(120,250),text:'Забери груз',r:3},
      {t:'escape',pos:G.POINTS.garage,r:6,text:'Груз горячий! Сбрось розыск и отвези груз в гараж'},
    ]},
    {title:'Зачистка района',reward:900,steps:()=>[
      {t:'kill',count:3,pos:randZone(120,260),text:'Устрани первую банду (0/3)'},
      {t:'kill',count:3,pos:randZone(120,260),text:'Устрани вторую банду (0/3)'},
      {t:'escape',text:'Уйди от полиции'},
    ]},
  ];
  if(idx<defs.length)return defs[idx];
  // повторяемый рейд
  const n=3+Math.min(6,idx-4);
  return {title:'Рейд #'+(idx-4+1),reward:350+(idx-4)*60,steps:()=>[
    {t:'goto',pos:randZone(120,260),text:'Едь к точке рейда',r:28},
    {t:'kill',count:n,text:'Устрани бандитов (0/'+n+')'},
    {t:'return',text:'Отчитайся Тони'},
  ]};
}
function startMission(idx){
  const def=missionDef(idx);
  S.mission={idx,title:def.title,step:0,steps:def.steps(),def,markers:[]};
  notify('Новое дело: '+def.title,4);
  sfx.win();
  setupStep();
}
function setupStep(){
  const m=S.mission;if(!m)return;
  // убрать старые вейпоинты
  for(const mk of m.markers){G.scene.remove(mk.mesh);}
  m.markers=[];
  const st=m.steps[m.step];
  if(!st)return;
  if(st.pos){
    const mesh=makeMarker(0xffd23e);
    mesh.position.set(st.pos.x,2.6,st.pos.z);
    G.scene.add(mesh);
    m.markers.push({kind:'waypoint',x:st.pos.x,z:st.pos.z,mesh});
  }
  if(st.t==='kill'){
    const pos=st.pos||randZone(100,220);
    st.pos=pos;
    st.spawned=spawnGangGroup(pos.x,pos.z,st.count,12);
    st.killed=0;
    panicNear(pos,40);
  }
  if(st.t==='car'){
    st.car=spawnCar('sports','parked',st.pos.x,st.pos.z,null,0,null);
    st.car.hp=150;
    const glow=makeMarker(0xffd23e,1);
    glow.position.set(st.pos.x,1.2,st.pos.z);
    glow.scale.setScalar(0.35);
    G.scene.add(glow);
    m.markers.push({kind:'waypoint',x:st.pos.x,z:st.pos.z,mesh:glow,car:true});
  }
  if(st.t==='escape'){
    raiseWanted(2,'Горячий груз! Полиция поднята по тревоге');
  }
}
function missionText(){
  const m=S.mission;if(!m)return null;
  const st=m.steps[m.step];
  let t=st?st.text:'';
  if(st&&st.t==='kill')t=t.replace(/\(\d+\/(\d+)\)/,()=>{
    const done=st.count-G.gang.filter(g=>!g.dead).length;
    return '('+done+'/'+st.count+')';
  });
  return t;
}
function updateMissions(dt){
  // пульс маркеров
  const pulse=1+Math.sin(G.time*3)*0.12;
  for(const mk of G.markers)mk.mesh.scale.setScalar(pulse);
  if(!S.mission)return;
  const m=S.mission;
  const st=m.steps[m.step];
  if(!st){completeMission();return;}
  if(st.limit!==undefined){
    st.timer=(st.timer===undefined?st.limit:st.timer)-dt;
    if(st.timer<=0){failMission('Время вышло');return;}
  }
  const p=S.inCar?S.inCar.pos:G.player.pos;
  if(st.pos){
    for(const mk of m.markers)if(!mk.car)mk.mesh.position.set(st.pos.x,2.6,st.pos.z);
  }
  const d=st.pos?distM(p.x,p.z,st.pos.x,st.pos.z):0;
  if(st.t==='return'&&distM(p.x,p.z,G.POINTS.home.x,G.POINTS.home.z)<4)nextStep();
  else if(st.t==='goto'&&d<(st.r||3))nextStep();
  else if(st.t==='collect'&&d<(st.r||3)){
    addFx(V3(st.pos.x,1,st.pos.z),'explosion',0.6);
    sfx.pickup();nextStep();
  }
  else if(st.t==='kill'){
    if(G.gang.length===0||G.gang.every(g=>g.dead))nextStep();
  }
  else if(st.t==='car'){
    if(st.car.dead){failMission('Заказанная машина уничтожена');return;}
    if(S.inCar===st.car)nextStep();
  }
  else if(st.t==='deliver'){
    if(st.car&&st.car.dead){failMission('Заказанная машина уничтожена');return;}
    if(S.inCar&&S.inCar===st.car&&distM(S.inCar.pos.x,S.inCar.pos.z,G.POINTS.garage.x,G.POINTS.garage.z)<8){
      exitCar(true);nextStep();
    }
  }
  else if(st.t==='escape'){
    if(d<(st.r||5)&&S.wanted===0)nextStep();
  }
}
function nextStep(){
  const m=S.mission;if(!m)return;
  m.step++;
  if(m.step>=m.steps.length){completeMission();return;}
  setupStep();
}
function completeMission(){
  const m=S.mission;if(!m)return;
  S.money+=m.def.reward;
  S.stats.missions++;
  sfx.cash();
  bigMsg('ДЕЛО ВЫПОЛНЕНО','#ffd23e',2800);
  notify('Награда: $'+m.def.reward,4);
  for(const mk of m.markers)G.scene.remove(mk.mesh);
  m.markers=[];
  S.missionIdx++;
  S.mission=null;
  clearGang();
  saveGame(true);
}
function failMission(reason){
  const m=S.mission;if(!m)return;
  notify('Дело провалено: '+reason,4);
  sfx.fail();
  for(const mk of m.markers)G.scene.remove(mk.mesh);
  m.markers=[];
  S.mission=null;
  clearGang();
}

// ---------- магазин ----------
function openShop(){
  S.shopOpen=true;S.paused=true;
  document.getElementById('shopScr').classList.add('on');
  document.exitPointerLock&&document.exitPointerLock();
  renderShop();
}
function closeShop(){
  S.shopOpen=false;S.paused=false;
  document.getElementById('shopScr').classList.remove('on');
  requestPointerLock();
}
function renderShop(){
  const el=document.getElementById('shopList');
  const can=m=>S.money>=m?'buy':'no';
  el.innerHTML=
    '<div class="'+can(60)+'" data-buy="ammo">Патроны ×30 — $60</div>'+
    '<div class="'+can(80)+'" data-buy="heal">Аптечка (+50 HP) — $80</div>'+
    '<div class="'+can(150)+'" data-buy="armor">Бронежилет — $150</div>'+
    '<div class="'+can(400)+'" data-buy="ammo5">Патроны ×250 — $400</div>';
  document.getElementById('shopMoney').textContent='$'+S.money;
  el.querySelectorAll('[data-buy]').forEach(n=>{
    n.addEventListener('click',()=>{
      const what=n.dataset.buy;
      const cost={ammo:60,heal:80,armor:150,ammo5:400}[what];
      if(S.money<cost)return;
      S.money-=cost;
      if(what==='ammo')S.ammo+=30;
      if(what==='ammo5')S.ammo+=250;
      if(what==='heal')S.health=Math.min(S.maxHealth,S.health+50);
      if(what==='armor')S.armor=100;
      sfx.cash();
      renderShop();
    });
  });
}
document.addEventListener('DOMContentLoaded',()=>{
  const sc=document.getElementById('btnShopClose');
  if(sc)sc.addEventListener('click',closeShop);
});
