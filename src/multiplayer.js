import * as THREE from 'three';

// A lightweight, non-authoritative prototype: remote transforms are visual only.
export function createMultiplayer({ scene, makePerson, makeCar, getState }) {
  const status = document.getElementById('online-status');
  const list = document.getElementById('chat-messages');
  const form = document.getElementById('chat-form');
  const field = document.getElementById('chat-input');
  const peers = new Map();
  let socket = null, identity = null, room = '', role = 'citizen', ownId = '', online = false, endpoint = ''; 
  const roleNames={citizen:'ЖИТЕЛЬ',police:'ПОЛИЦИЯ',medic:'ВРАЧ',taxi:'ТАКСИ',courier:'КУРЬЕР'};
  let elapsed = 0, retryTimer = null, retryCount = 0, stopped = false;
  const notify = (message, kind = '') => {
    const row = document.createElement('div'); row.className = kind; row.textContent = message; list.appendChild(row);
    while (list.children.length > 30) list.firstChild.remove(); list.scrollTop = list.scrollHeight;
  };
  const updateStatus = (text) => { status.textContent = text; };
  function label(name) {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 64;
    const ctx=canvas.getContext('2d'); ctx.font='bold 25px sans-serif';ctx.textAlign='center';
    ctx.fillStyle='rgba(8,18,18,.78)';ctx.fillRect(6,7,244,49);ctx.fillStyle='#fff';ctx.fillText(name,128,40,225);
    const tex=new THREE.CanvasTexture(canvas);const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true,depthTest:false}));sprite.scale.set(5,1.25,1);sprite.position.y=4.5;return sprite;
  }
  function makePeer(p) {
    if(!p || typeof p.id!=='string' || p.id===ownId || peers.has(p.id)) return;
    const group = new THREE.Group(), body = makePerson(0x566d9b), car=makeCar(0x748eab,0,0).g;
    scene.remove(car);group.add(body,car);const nameplate=label(`${p.name || 'Игрок'} · ${roleNames[p.role]||'ЖИТЕЛЬ'}`);group.add(nameplate);
    group.position.set(Number(p.x)||0,0,Number(p.z)||0);scene.add(group);
    const entry={group,body,car,nameplate,samples:[],name:p.name || 'Игрок'};peers.set(p.id,entry);pushSample(entry,p);
  }
  function removePeer(id) {
    const peer=peers.get(id);if(!peer)return;scene.remove(peer.group);
    peer.group.traverse(child=>{if(child.isMesh&&!child.userData.sharedAsset)child.geometry.dispose()});peer.nameplate.material.map.dispose();peer.nameplate.material.dispose();peers.delete(id);
  }
  function pushSample(peer,p) {
    if(!Number.isFinite(p.x)||!Number.isFinite(p.z)||!Number.isFinite(p.angle))return;
    peer.samples.push({time:performance.now(),x:p.x,z:p.z,angle:p.angle,vehicle:p.vehicle===true});
    if(peer.samples.length>12)peer.samples.shift();
  }
  function clearPeers(){for(const id of [...peers.keys()])removePeer(id)}
  function connect() {
    if(stopped)return;
    updateStatus('ПОДКЛЮЧЕНИЕ...');
    socket=new WebSocket(endpoint);
    socket.addEventListener('open',()=>socket.send(JSON.stringify({type:'join',name:identity,room,role})));
    socket.addEventListener('message',event=>{
      let msg;try{msg=JSON.parse(event.data)}catch{return}
      if(msg.type==='welcome'){
        ownId=msg.id;room=msg.room;retryCount=0;online=true;clearPeers();
        for(const p of msg.players || [])makePeer(p);updateStatus(`ОНЛАЙН · ${peers.size+1}/8`);notify(`Комната ${room}. Добро пожаловать!`,'system');
      } else if(msg.type==='join') {makePeer(msg.player);updateStatus(`ОНЛАЙН · ${peers.size+1}/8`);notify(`${msg.player.name} в городе`,'system');}
      else if(msg.type==='leave'){removePeer(msg.id);updateStatus(`ОНЛАЙН · ${peers.size+1}/8`);notify(`${msg.name} покинул город`,'system');}
      else if(msg.type==='move'){let peer=peers.get(msg.player?.id);if(!peer){makePeer(msg.player);peer=peers.get(msg.player?.id)}if(peer)pushSample(peer,msg.player);}
      else if(msg.type==='chat'){const tag=roleNames[msg.role]||'ЖИТЕЛЬ';if(msg.style==='me')notify(`* ${msg.name} ${msg.text}`,'roleplay');else if(msg.style==='do')notify(`* ${msg.text} (${msg.name})`,'roleplay');else notify(`[${tag}] ${msg.name}: ${msg.text}`)}
      else if(msg.type==='error'){notify(msg.message || 'Ошибка подключения','system');if(msg.code==='room_full')stopped=true;}
    });
    socket.addEventListener('close',()=>{online=false;ownId='';clearPeers();updateStatus(stopped?'КОМНАТА ЗАПОЛНЕНА':'ОФЛАЙН');if(!stopped){retryTimer=setTimeout(connect,Math.min(15000,2000*2**retryCount++));}});
    socket.addEventListener('error',()=>{});
  }
  form.addEventListener('submit',event=>{event.preventDefault();const text=field.value.trim().slice(0,160);if(!text)return;if(online&&socket.readyState===WebSocket.OPEN){socket.send(JSON.stringify({type:'chat',text}));field.value='';}else notify('Нет соединения с сервером','system');field.blur()});
  return {
    start(name,roomName,chosenRole,address='',native=false){
      identity=(name||'Гость').trim().slice(0,20) || 'Гость';room=(roomName||'city').trim();role=roleNames[chosenRole]?chosenRole:'citizen';stopped=false;
      if(native&&!address){updateStatus('ОФЛАЙН · НУЖЕН СЕРВЕР');notify('Для онлайн-игры укажи HTTPS-адрес сервера на начальном экране.','system');return}
      try{
        const url=address?new URL(address):new URL(location.origin);
        if(url.username||url.password||!['https:','wss:','http:','ws:'].includes(url.protocol)||(native&&!['https:','wss:'].includes(url.protocol)))throw new Error('invalid endpoint');
        url.protocol=['https:','wss:'].includes(url.protocol)?'wss:':'ws:';url.pathname='/ws';url.search='';url.hash='';endpoint=url.href;
      }catch{updateStatus('ОФЛАЙН · НЕВЕРНЫЙ АДРЕС');notify('Укажи полный HTTPS-адрес сервера без логина и пароля.','system');return}
      connect();
    },
    update(dt){
      if(online&&socket?.readyState===WebSocket.OPEN){elapsed+=dt;if(elapsed>=.1){elapsed=0;socket.send(JSON.stringify({type:'move',...getState()}));}}
      const renderAt=performance.now()-150;
      for(const peer of peers.values()){
        const samples=peer.samples;while(samples.length>2&&samples[1].time<=renderAt)samples.shift();if(!samples.length)continue;
        const a=samples[0],b=samples[1]||a;const t=a===b?1:THREE.MathUtils.clamp((renderAt-a.time)/(b.time-a.time||1),0,1);
        peer.group.position.set(THREE.MathUtils.lerp(a.x,b.x,t),0,THREE.MathUtils.lerp(a.z,b.z,t));
        const diff=Math.atan2(Math.sin(b.angle-a.angle),Math.cos(b.angle-a.angle));peer.group.rotation.y=a.angle+diff*t;
        peer.body.visible=!b.vehicle;peer.car.visible=b.vehicle;const moved=Math.hypot(b.x-a.x,b.z-a.z);peer.body.userData.tickModel?.(moved>.05?'Walk':'Idle',dt);
      }
    },
    positions(){return [...peers.values()].map(p=>p.group.position)},
    stop(){stopped=true;clearTimeout(retryTimer);socket?.close();clearPeers()}
  };
}
