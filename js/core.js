'use strict';
// ============ GTA CRIMINAL: core — состояние, ввод, звук, сейвы ============
const V3=(x,y,z)=>new THREE.Vector3(x,y,z);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const rand=(a,b)=>a+Math.random()*(b-a);
const randi=(a,b)=>Math.floor(rand(a,b+1));
const chance=p=>Math.random()<p;
const dist2=(ax,az,bx,bz)=>{const dx=ax-bx,dz=az-bz;return dx*dx+dz*dz;};
const distM=(ax,az,bx,bz)=>Math.hypot(ax-bx,az-bz);
function angDiff(a,b){let d=(b-a)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return d;}
function angLerp(a,b,t){let d=(b-a)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return a+d*t;}
function pick(arr){return arr[Math.floor(Math.random()*arr.length)];}

const CONFIG={
  CITY_N:13, CELL:70, BLOCK:56, ROAD:14,
  WALK:4.6, RUN:7.4,
  DAY_LEN:600,           // полные сутки в секундах
  PED_MAX:34, TRAFFIC_MAX:26,
  SAVE_KEY:'gta_criminal_v2_save'
};

const S={
  running:false, paused:false, shopOpen:false, started:false,
  money:500, health:100, maxHealth:100, armor:0, ammo:24,
  wanted:0, wantedHeat:0,          // heat: время с последнего преступления
  tod:9.5, inCar:null,
  missionIdx:0, mission:null,
  stats:{kills:0, cops:0, cars:0, missions:0, best:0},
  dead:false, bustedT:0, hurtCd:0,
};
const G={
  scene:null,camera:null,renderer:null,sun:null,amb:null,hemi:null,
  colliders:[], cars:[], peds:[], cops:[], gang:[], pickups:[], markers:[],
  fx:[], player:null, playerCar:null,
  camYaw:0, camPitch:0.42, camDist:7, camPos:V3(0,5,10), camLook:V3(),
  POINTS:{}, mm:null, time:0, hitFlash:0, fog:null,
};

// ---------- ввод ----------
const keys={};
const justSet=new Set();
addEventListener('keydown',e=>{
  if(!keys[e.code]) justSet.add(e.code);
  keys[e.code]=true;
  if(['Space','Tab','KeyF','KeyE'].includes(e.code))e.preventDefault();
});
addEventListener('keyup',e=>keys[e.code]=false);
const pressed=c=>justSet.has(c);
const held=c=>!!keys[c];

let mouseDown=false;
addEventListener('mousedown',e=>{if(e.button===0)mouseDown=true;});
addEventListener('mouseup',e=>{if(e.button===0)mouseDown=false;});
addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('wheel',e=>{
  if(!S.running||S.paused)return;
  G.camDist=clamp(G.camDist+Math.sign(e.deltaY)*0.9,4.5,14);
},{passive:true});

// ---------- звук (WebAudio, синтез) ----------
const A={ctx:null,master:null,eng:null,engGain:null,siren:null,sirGain:null,sirT:0};
function audioInit(){
  if(A.ctx)return;
  try{
    A.ctx=new (window.AudioContext||window.webkitAudioContext)();
    A.master=A.ctx.createGain();A.master.gain.value=0.45;A.master.connect(A.ctx.destination);
  }catch(e){}
}
function tone(f0,f1,dur,type,vol){
  if(!A.ctx)return;
  const o=A.ctx.createOscillator(),g=A.ctx.createGain(),t=A.ctx.currentTime;
  o.type=type||'square';o.frequency.setValueAtTime(f0,t);o.frequency.exponentialRampToValueAtTime(Math.max(1,f1),t+dur);
  g.gain.setValueAtTime(vol||0.2,t);g.gain.exponentialRampToValueAtTime(0.001,t+dur);
  o.connect(g);g.connect(A.master);o.start(t);o.stop(t+dur+0.02);
}
function noiseSfx(dur,freq,vol){
  if(!A.ctx)return;
  const n=Math.floor(A.ctx.sampleRate*dur),b=A.ctx.createBuffer(1,n,A.ctx.sampleRate),d=b.getChannelData(0);
  for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*(1-i/n);
  const src=A.ctx.createBufferSource();src.buffer=b;
  const f=A.ctx.createBiquadFilter();f.type='lowpass';f.frequency.value=freq;
  const g=A.ctx.createGain();g.gain.value=vol;
  src.connect(f);f.connect(g);g.connect(A.master);src.start();
}
const sfx={
  shoot(){noiseSfx(0.1,2200,0.5);tone(180,50,0.1,'square',0.16);},
  hit(){tone(240,140,0.07,'square',0.18);},
  hurt(){tone(150,70,0.2,'sawtooth',0.28);},
  boom(){noiseSfx(0.8,320,0.8);tone(100,28,0.7,'sine',0.45);},
  pickup(){tone(660,1250,0.14,'sine',0.25);},
  cash(){tone(880,1320,0.09,'sine',0.2);setTimeout(()=>tone(1320,1760,0.09,'sine',0.2),90);},
  fail(){tone(300,120,0.5,'sawtooth',0.3);},
  win(){tone(520,780,0.15,'sine',0.25);setTimeout(()=>tone(780,1040,0.2,'sine',0.25),150);},
  siren(on){
    if(!A.ctx)return;
    if(on&&!A.siren){
      A.siren=A.ctx.createOscillator();A.siren.type='triangle';
      A.sirGain=A.ctx.createGain();A.sirGain.gain.value=0.05;
      const lfo=A.ctx.createOscillator(),lg=A.ctx.createGain();
      lfo.frequency.value=1.6;lg.gain.value=180;
      lfo.connect(lg);lg.connect(A.siren.frequency);
      A.siren.frequency.value=640;A.siren.connect(A.sirGain);A.sirGain.connect(A.master);
      A.siren.start();lfo.start();A.sirLfo=lfo;
    }else if(!on&&A.siren){
      try{A.siren.stop();A.sirLfo.stop();}catch(e){}
      A.siren=null;
    }
  },
  engine(on,rpm){
    if(!A.ctx)return;
    if(on&&!A.eng){
      A.eng=A.ctx.createOscillator();A.eng.type='sawtooth';
      A.engGain=A.ctx.createGain();A.engGain.gain.value=0.045;
      A.eng.connect(A.engGain);A.engGain.connect(A.master);A.eng.start();
    }
    if(A.eng){A.eng.frequency.value=42+rpm*95;A.engGain.gain.value=on?0.028+rpm*0.05:0;}
    if(!on&&A.eng&&A.engGain){A.engGain.gain.value=0;}
  }
};

// ---------- уведомления ----------
const NOTES=[];
function notify(text,dur){
  NOTES.push({text,dur:dur||4,t:0});
}

// ---------- большой экран (WASTED / BUSTED / миссии) ----------
function bigMsg(text,color,dur){
  const el=document.getElementById('bigmsg');
  el.textContent=text;el.style.color=color||'#e33';el.style.display='block';
  clearTimeout(bigMsg.t);
  bigMsg.t=setTimeout(()=>{el.style.display='none';},dur||2600);
}

// ---------- сейвы ----------
function saveGame(silent){
  try{
    localStorage.setItem(CONFIG.SAVE_KEY,JSON.stringify({
      money:S.money,ammo:S.ammo,armor:S.armor,missionIdx:S.missionIdx,
      stats:S.stats,health:S.health,tod:S.tod,
      px:G.player?G.player.pos.x:0,pz:G.player?G.player.pos.z:0
    }));
    if(!silent)notify('Прогресс сохранён');
  }catch(e){}
}
function loadGame(){
  try{return JSON.parse(localStorage.getItem(CONFIG.SAVE_KEY));}catch(e){return null;}
}
function wipeSave(){try{localStorage.removeItem(CONFIG.SAVE_KEY);}catch(e){}}
