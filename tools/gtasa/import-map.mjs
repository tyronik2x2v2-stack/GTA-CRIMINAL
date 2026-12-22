#!/usr/bin/env node
import { readdir, readFile, mkdir, writeFile, stat } from "node:fs/promises";
import { extname, join, relative, resolve, basename } from "node:path";
import { getMapBounds, parseIde, parseIpl, tileInstances } from "./parse-map.mjs";

const args = process.argv.slice(2);
function arg(name, fallback = null) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] || fallback : fallback;
}
const inputArg = arg("--input");
const outputArg = arg("--output");
const tileSize = Number(arg("--tile-size", "512"));
if (!inputArg || !outputArg || args.includes("--help")) {
  console.log("Usage: node tools/gtasa/import-map.mjs --input <extracted-GTA-SA-data> --output <private-map-package> [--tile-size 512]");
  console.log("Optional: --roads road-graph.json --collisions collisions.json --water water.json");
  if (!inputArg || !outputArg) process.exit(args.includes("--help") ? 0 : 2);
}
const inputRoot = resolve(inputArg);
const outputRoot = resolve(outputArg);
if (inputRoot === outputRoot || outputRoot.startsWith(inputRoot + "\\") || outputRoot.startsWith(inputRoot + "/")) {
  throw new Error("Output folder must be outside the original source folder.");
}

async function walk(dir) {
  const out = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch (error) { throw new Error("Cannot read " + dir + ": " + error.message); }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}
async function readOptionalJson(optionName) {
  const selected = arg(optionName);
  if (!selected) return null;
  return JSON.parse(await readFile(resolve(selected), "utf8"));
}
const files = await walk(inputRoot);
const byExt = (ext) => files.filter((p) => extname(p).toLowerCase() === ext);
const ideFiles = byExt(".ide");
const iplFiles = byExt(".ipl");
const dffFiles = byExt(".dff");
const txdFiles = byExt(".txd");
const colFiles = byExt(".col");
if (!ideFiles.length || !iplFiles.length) {
  throw new Error("No text IDE/IPL files found. Extract GTA SA data/maps and provide the text .ide/.ipl files first.");
}

const modelMap = new Map();
for (const file of ideFiles) {
  for (const model of parseIde(await readFile(file, "utf8"))) if (!modelMap.has(model.id)) modelMap.set(model.id, model);
}
const modelIndex = new Map([...modelMap].map(([id, model]) => [id, model]));
const allInstances = [];
const sourceStats = [];
for (const file of iplFiles) {
  const parsed = parseIpl(await readFile(file, "utf8"), modelIndex);
  allInstances.push(...parsed);
  sourceStats.push({ file: relative(inputRoot, file).split("\\").join("/"), instances: parsed.length });
}
if (!allInstances.length) {
  throw new Error("IDE/IPL files were found, but no text inst records could be parsed. Binary IPL files need conversion/export to text first.");
}

const dffNames = new Set(dffFiles.map((p) => basename(p, extname(p)).toLowerCase()));
const txdNames = new Set(txdFiles.map((p) => basename(p, extname(p)).toLowerCase()));
const usedModelIds = new Set(allInstances.map((instance) => instance.modelId));
const models = [...modelMap.values()].filter((model) => usedModelIds.has(model.id)).map((model) => ({
  ...model,
  sourceDffPresent: dffNames.has(model.name.toLowerCase()),
  sourceTxdPresent: txdNames.has(model.txd.toLowerCase()),
  glb: "models/" + model.name.replace(/[^a-z0-9_-]/gi, "_").toLowerCase() + ".glb",
}));
if (!models.length) throw new Error("No IDE model definitions were matched to the object placements.");
const tiles = tileInstances(allInstances, tileSize);
const bounds = getMapBounds(allInstances);
const modelsRoot = join(outputRoot, "models");
await mkdir(join(outputRoot, "tiles"), { recursive: true });
await mkdir(modelsRoot, { recursive: true });
const exportedGlbNames = new Set((await readdir(modelsRoot)).filter((name) => extname(name).toLowerCase() === ".glb").map((name) => name.toLowerCase()));
for (const tile of tiles) {
  await writeFile(join(outputRoot, "tiles", tile.id + ".json"), JSON.stringify({
    schema: "vexorium.gtasa.tile.v1",
    id: tile.id,
    tileSize,
    bounds: [tile.x * tileSize, tile.z * tileSize, (tile.x + 1) * tileSize, (tile.z + 1) * tileSize],
    instances: tile.instances,
  }, null, 2));
}
const roads = await readOptionalJson("--roads");
const collisions = await readOptionalJson("--collisions");
const water = await readOptionalJson("--water");
const missingGlb = models.filter((model) => !exportedGlbNames.has(basename(model.glb).toLowerCase()));
const missingSourceModels = models.filter((model) => !model.sourceDffPresent || !model.sourceTxdPresent);
const report = {
  schema: "vexorium.gtasa.map.v1",
  status: "awaiting-conversion",
  ready: false,
  coordinateSystem: { source: "GTA San Andreas Z-up", target: "Three.js Y-up", units: "1 GTA world unit = 1 VEXORIUM world unit", transform: "[x, z, -y]" },
  tileSize,
  cities: ["Los Santos", "San Fierro", "Las Venturas"],
  bounds,
  models,
  tiles: tiles.map(({ id, x, z, instances }) => ({ id, x, z, url: "tiles/" + id + ".json", instanceCount: instances.length })),
  sourceInventory: {
    ide: ideFiles.length, ipl: iplFiles.length, dff: dffFiles.length, txd: txdFiles.length, col: colFiles.length,
    sourceIpl: sourceStats,
  },
  externalData: {
    roadGraph: roads ? "road-graph.json" : null,
    collisionData: collisions ? "collisions.json" : null,
    waterData: water ? "water.json" : null,
  },
  missingGlb: missingGlb.map(({ id, name, txd, glb }) => ({ id, name, txd, glb })),
  missingSourceModels: missingSourceModels.map(({ id, name, txd, sourceDffPresent, sourceTxdPresent }) => ({ id, name, txd, sourceDffPresent, sourceTxdPresent })),
  note: "Original DFF/TXD/COL/IDE/IPL data is read from the user's local input folder and is never copied to this output package.",
};
if (roads) await writeFile(join(outputRoot, "road-graph.json"), JSON.stringify(roads));
if (collisions) await writeFile(join(outputRoot, "collisions.json"), JSON.stringify(collisions));
if (water) await writeFile(join(outputRoot, "water.json"), JSON.stringify(water));
await writeFile(join(outputRoot, "manifest.json"), JSON.stringify(report, null, 2));
const outputStat = await stat(join(outputRoot, "manifest.json"));
await writeFile(join(outputRoot, "IMPORT-REPORT.txt"), [
  "VEXORIUM GTA SA map import report",
  "IDE: " + ideFiles.length + "; IPL: " + iplFiles.length + "; DFF: " + dffFiles.length + "; TXD: " + txdFiles.length + "; COL: " + colFiles.length,
  "Instances: " + allInstances.length + "; models indexed: " + models.length + "; tiles: " + tiles.length,
  "Models not yet exported to GLB: " + missingGlb.length,
  "IDE models missing source DFF or TXD: " + missingSourceModels.length,
  "Road graph: " + (roads ? "provided" : "not provided") + "; collision sidecar: " + (collisions ? "provided" : "not provided") + "; water sidecar: " + (water ? "provided" : "not provided"),
  "Status: awaiting model conversion and runtime collision/road data. This package is metadata only until validated.",
].join("\n") + "\n");
console.log("Indexed " + allInstances.length + " placements into " + tiles.length + " tiles; " + models.length + " IDE models; " + outputStat.size + " byte manifest.");
console.log("Local package: " + outputRoot);
console.log("Still required before game activation: GLB conversion, road graph, collision sidecar and water data.");
