'use strict';
// ============ GTA CRIMINAL: инициализация и главный цикл ============
function init(){
  const canvas=document.getElementById('c');
  G.renderer=new THREE.WebGLRenderer({canvas,antialias:true});
  G.renderer.setSize(innerWidth,innerHeight);
  G.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  G.scene=new THREE.Scene();
  G.fog=new THREE.Fog(0x87b8e8,150,560);
  G.scene.fog=G.fog;
  G.camera=new THREE.PerspectiveCamera(62,innerWidth/innerHeight,0.1,1200);
  G.camera.position.set(0,6,12);

  G.hemi=new THREE.HemisphereLight(0xbfd8ff,0x33402a,0.6);
  G.sun=new THREE.DirectionalLight(0xfff2d8,0.9);
  G.sun.position.set(120,180,60);
  G.amb=new THREE.AmbientLight(0xffffff,0.35);
  G.scene.add(G.hemi,G.sun,G.amb);

  buildCity();
  initPlayer();
  initMarkers();
  spawnParkedCars(26);
  spawnPedsAround();
  spawnTrafficAround();

  // загрузка сейва
  const sv=loadGame();
  if(sv){
    S.money=sv.money??500;S.ammo=sv.ammo??24;S.armor=sv.armor||0;
    S.missionIdx=sv.missionIdx||0;S.stats=Object.assign(S.stats,sv.stats||{});
    S.tod=sv.tod??9.5;S.health=sv.health??100;
    if(typeof sv.px==='number'&&typeof sv.pz==='number'){
      G.player.pos.set(sv.px,0,sv.pz);
      if(collideCircle(G.player.pos,0.5))G.player.pos.copy(G.POINTS.spawn);
    }
  }

  initUI();
  addEventListener('resize',()=>{
    G.camera.aspect=innerWidth/innerHeight;
    G.camera.updateProjectionMatrix();
    G.renderer.setSize(innerWidth,innerHeight);
  });
  addEventListener('mousemove',e=>{
    if(document.pointerLockElement&&S.started&&!S.paused&&!S.shopOpen){
      keys._mdx=(keys._mdx||0)+e.movementX;
      keys._mdy=(keys._mdy||0)+e.movementY;
    }
  });

  const clock=new THREE.Clock();
  function loop(){
    requestAnimationFrame(loop);
    const dt=Math.min(clock.getDelta(),0.05);
    G.time+=dt;
    if(S.started&&!S.paused&&!S.shopOpen){
      S.hurtCd=Math.max(0,S.hurtCd-dt);
      G.hitFlash=Math.max(0,G.hitFlash-dt);
      updatePlayer(dt);
      updateTraffic(dt);
      if(S.inCar&&!S.dead)updatePlayerCar(dt);
      updatePeds(dt);
      updateCops(dt);
      updateGang(dt);
      updateWanted(dt);
      updateMissions(dt);
      updatePickups(dt);
    }
    updateCamera(dt);
    updateDayNight(dt);
    updateFx(dt);
    updateHUD(dt);
    drawMinimap();
    justSet.clear();
    G.renderer.render(G.scene,G.camera);
  }
  loop();
}
if(document.readyState==='loading')addEventListener('DOMContentLoaded',init);
else init();
