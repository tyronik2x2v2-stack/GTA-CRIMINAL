// Run with node --experimental-vm-modules tests/vehicle-network.mjs
// Exercise the production packet handler without starting WebGL or connecting to a server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SourceTextModule, SyntheticModule } from 'node:vm';

const G = { playerId: 1, player: {}, remotes: new Map(), profile: { health: 100 } };
const cars = new Set();
class Vehicle {
  constructor(model) {
    this.model = model;
    this.spec = { seats: 4 };
    this.passengers = new Map();
    cars.add(this);
  }
  dispose() {
    cars.delete(this);
    this.disposed = true;
  }
}

const deps = {
  './state.js': { G, angleLerp: () => 0, VERSION: 'test' },
  './entities.js': { Ped: null, Vehicle },
  './chat.js': { chat: {} },
  './ui.js': { notify: null, msgBox: null, confirmBox: null },
  './factions.js': { FACTIONS: {}, isLaw: null },
  './audio.js': { sfx: {} },
  './relay.js': { RelaySocket: null },
  './territory.js': { onTerrNet: null },
};
const source = readFileSync(new URL('../www/js/net.js', import.meta.url), 'utf8');
const mod = new SourceTextModule(source);
await mod.link(path => new SyntheticModule(Object.keys(deps[path]), function () {
  for (const [name, value] of Object.entries(deps[path])) this.setExport(name, value);
}));
await mod.evaluate();
const net = new mod.namespace.Net();
for (const id of [2, 3, 4]) G.remotes.set(id, { id, kind: 'remote', dispose() {} });
const packet = (id, seat, d = 2) => ({ id, x: 0, z: 0, ry: 0, s: 0,
  v: seat === null ? null : { m: 'sedan', seat, d, c: '#123456', ry: 0, sp: 0 } });
const send = (...list) => net.handle({ t: 'st', list });

// Relay may announce a passenger before its driver.
send(packet(3, 1));
assert.equal(cars.size, 0);
send(packet(2, 0));
const car = G.remotes.get(2).car;
assert.equal(car.passengers.get(1), G.remotes.get(3));
send(packet(4, undefined)); // foreign driver ID without a seat cannot spawn a vehicle
assert.equal(cars.size, 1);
send(packet(4, 2));
send(packet(2, 0));
assert.equal(car.passengers.size, 2);
send(packet(4, 2), packet(2, 0), packet(3, 1));
assert.equal(cars.size, 1);
assert.equal(G.remotes.get(4).vehicle, car);
send(packet(3, null));
assert.equal(car.passengers.size, 1);
net.removeRemote(2);
assert.equal(cars.size, 0);
assert.equal(G.remotes.get(4).vehicle, null);

// Local driver owns the only renderable car. An NPC already occupies seat 2.
const local = G.player.vehicle = new Vehicle('sedan');
local.driver = G.player;
local.passengers.set(2, { kind: 'npc' });
send(packet(3, 1, 1), packet(4, 2, 1));
assert.equal(cars.size, 1);
assert.equal(local.passengers.get(1), G.remotes.get(3));
assert.equal(local.passengers.get(2).kind, 'npc');
console.log('Vehicle replication tests passed');
