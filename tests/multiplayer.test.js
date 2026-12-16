import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/index.js';

function inbox(ws) {
  const messages=[];const waiters=[];
  ws.on('message', data=>{let value;try{value=JSON.parse(data.toString())}catch{return} const index=waiters.findIndex(w=>w.predicate(value));if(index>=0){const w=waiters.splice(index,1)[0];clearTimeout(w.timer);w.resolve(value)}else messages.push(value)});
  return (predicate,timeout=2000)=>{const index=messages.findIndex(predicate);if(index>=0)return Promise.resolve(messages.splice(index,1)[0]);return new Promise((resolve,reject)=>{const waiter={predicate,resolve,timer:null};waiter.timer=setTimeout(()=>{const i=waiters.indexOf(waiter);if(i>=0)waiters.splice(i,1);reject(new Error('Timed out waiting for message'))},timeout);waiters.push(waiter)})};
}

test('rooms, movement, chat and capacity',async t=>{
  const {server,wss,rooms}=createGameServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address(),base=`http://127.0.0.1:${address.port}`,url=`ws://127.0.0.1:${address.port}/ws`,sockets=[];
  t.after(async()=>{for(const s of sockets)s.terminate();await new Promise(resolve=>wss.close(resolve));await new Promise(resolve=>server.close(resolve))});
  const health=await fetch(base+'/health');assert.equal(health.status,200);assert.equal((await health.json()).ok,true);
  assert.equal((await fetch(base+'/manifest.webmanifest')).status,200);
  assert.equal((await fetch(base+'/missing')).status,404);
  async function join(name,room,role='citizen'){const ws=new WebSocket(url);sockets.push(ws);const next=inbox(ws);await once(ws,'open');ws.send(JSON.stringify({type:'join',name,room,role}));return {ws,next}}
  const a=await join('Аня','test');const aw=await a.next(x=>x.type==='welcome');assert.equal(aw.room,'test');assert.equal(aw.players.length,1);
  const b=await join('Борис','test','medic');const bw=await b.next(x=>x.type==='welcome');assert.equal(bw.players.length,2);assert.equal(bw.players.find(x=>x.id===bw.id).role,'medic');assert.equal((await a.next(x=>x.type==='join')).player.name,'Борис');
  const c=await join('Вика','other');await c.next(x=>x.type==='welcome');assert.equal(rooms.size,2);
  a.ws.send(JSON.stringify({type:'move',x:999,z:-999,angle:9,vehicle:true}));const movement=await b.next(x=>x.type==='move');assert.equal(movement.player.x,110);assert.equal(movement.player.z,-110);assert.equal(movement.player.vehicle,true);
  b.ws.send(JSON.stringify({type:'chat',text:'Привет\nгород!'}));const chat=await a.next(x=>x.type==='chat');assert.equal(chat.text,'Приветгород!');assert.equal(chat.name,'Борис');assert.equal(chat.role,'medic');await new Promise(resolve=>setTimeout(resolve,710));b.ws.send(JSON.stringify({type:'chat',text:'/me осматривает пациента'}));const action=await a.next(x=>x.type==='chat');assert.equal(action.style,'me');assert.equal(action.text,'осматривает пациента');
  assert.equal(await Promise.race([c.next(x=>x.type==='chat',150).then(()=>true).catch(()=>false),new Promise(resolve=>setTimeout(()=>resolve(false),200))]),false);
  for(let i=0;i<6;i++){const extra=await join('P'+i,'test');await extra.next(x=>x.type==='welcome')}
  const ninth=await join('лишний','test');const error=await ninth.next(x=>x.type==='error');assert.equal(error.code,'room_full');
  b.ws.close();const leave=await a.next(x=>x.type==='leave');assert.equal(leave.id,bw.id);
});
