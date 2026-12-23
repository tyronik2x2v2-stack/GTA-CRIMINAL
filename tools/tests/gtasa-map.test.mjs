import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getMapBounds, gtaQuaternionToThree, parseIde, parseIpl, splitRecord, tileInstances } from "../gtasa/parse-map.mjs";

const execFileAsync = promisify(execFile);
const projectRoot = fileURLToPath(new URL("../..", import.meta.url));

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

test("GTA quaternion uses the same -90 degree X basis as the position transform", () => {
  const source = [0, 0.2, 0.3, 0.9];
  const converted = gtaQuaternionToThree(...source);
  const length = Math.hypot(...source);
  assert.ok(Math.abs(converted[0] - source[0] / length) < 1e-12);
  assert.ok(Math.abs(converted[1] - source[2] / length) < 1e-12);
  assert.ok(Math.abs(converted[2] + source[1] / length) < 1e-12);
  assert.ok(Math.abs(converted[3] - source[3] / length) < 1e-12);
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


test("CLI builds a private tiled manifest without copying source game assets", async () => {
  const temp = await mkdtemp(join(tmpdir(), "vexorium-gtasa-"));
  const input = join(temp, "source");
  const output = join(temp, "private-package");
  try {
    await mkdir(join(input, "data", "maps"), { recursive: true });
    await mkdir(join(input, "models"), { recursive: true });
    await writeFile(join(input, "data", "maps", "test.ide"), [
      "objs", "100, test_building, test_tx, 120, 0", "end",
    ].join("\n"));
    await writeFile(join(input, "data", "maps", "test.ipl"), [
      "inst", "100, test_building, 0, -20, 40, 5, 0, 0, 0, 1, -1", "end",
    ].join("\n"));
    await writeFile(join(input, "models", "test_building.dff"), "private source fixture");
    await writeFile(join(input, "models", "test_tx.txd"), "private source fixture");
    await writeFile(join(input, "models", "world.col"), "private collision fixture");
    await execFileAsync("node", [
      join(projectRoot, "tools", "gtasa", "import-map.mjs"),
      "--input", input, "--output", output, "--tile-size", "512",
    ]);
    const manifest = JSON.parse(await readFile(join(output, "manifest.json"), "utf8"));
    assert.equal(manifest.schema, "vexorium.gtasa.map.v1");
    assert.equal(manifest.ready, false);
    assert.equal(manifest.sourceInventory.ipl, 1);
    assert.equal(manifest.sourceInventory.dff, 1);
    assert.equal(manifest.sourceInventory.txd, 1);
    assert.equal(manifest.sourceInventory.col, 1);
    assert.deepEqual(manifest.bounds, { minX: -20, maxX: -20, minY: 5, maxY: 5, minZ: -40, maxZ: -40 });
    assert.equal(manifest.tiles.length, 1);
    const tile = JSON.parse(await readFile(join(output, manifest.tiles[0].url), "utf8"));
    assert.deepEqual(tile.instances[0].position, [-20, 5, -40]);
    assert.equal(manifest.missingGlb.length, 1);
    assert.equal(manifest.missingSourceModels.length, 0);
    const outputFiles = await (await import("node:fs/promises")).readdir(join(output, "models"));
    assert.deepEqual(outputFiles, []);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
