import assert from "node:assert/strict";
import test from "node:test";
import { getMapBounds, parseIde, parseIpl, splitRecord, tileInstances } from "../gtasa/parse-map.mjs";

test("splitRecord keeps quoted commas together", () => {
  assert.deepEqual(splitRecord('12, "building, name", txd, 80, 0'), ["12", "building, name", "txd", "80", "0"]);
});

test("parseIde reads objects and timed objects but ignores unrelated sections", () => {
  const source = [
    "objs", "100, city_building, city_tx, 160, 0", "end",
    "tobj", "101, city_lamp, city_tx, 120, 0, 0, 23, 0", "end",
    "cars", "400, landstalker, vehicle, car, NULL, 5, 0", "end",
  ].join("\n");
  const models = parseIde(source);
  assert.equal(models.length, 2);
  assert.equal(models[0].id, 100);
  assert.equal(models[1].type, "tobj");
  assert.equal(models[0].drawDistance, 160);
});

test("parseIpl preserves 1:1 coordinates and maps Z-up to Y-up", () => {
  const models = new Map([[100, { name: "city_building" }]]);
  const records = parseIpl([
    "inst",
    "100, city_building, 0, 10, 20, 30, 0, 0, 0, 1, -1",
    "end",
  ].join("\n"), models);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].position, [10, 30, -20]);
  assert.ok(Math.abs(Math.hypot(...records[0].quaternion) - 1) < 1e-9);
  assert.equal(records[0].lodIndex, -1);
});

test("tileInstances handles negative coordinates and stable tile bounds", () => {
  const tiled = tileInstances([
    { position: [-1, 0, 0], modelId: 1 },
    { position: [0, 0, 0], modelId: 2 },
    { position: [512, 0, -512], modelId: 3 },
  ], 512);
  assert.deepEqual(tiled.map((t) => t.id), ["-1_0", "0_0", "1_-1"]);
  assert.equal(tiled.reduce((count, tile) => count + tile.instances.length, 0), 3);
});

test("getMapBounds returns null for no placements and exact bounds otherwise", () => {
  assert.equal(getMapBounds([]), null);
  assert.deepEqual(getMapBounds([
    { position: [-4, 1, 9] },
    { position: [10, 3, -2] },
  ]), { minX: -4, maxX: 10, minY: 1, maxY: 3, minZ: -2, maxZ: 9 });
});
