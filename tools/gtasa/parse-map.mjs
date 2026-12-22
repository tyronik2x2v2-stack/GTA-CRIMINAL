const finite = (value) => Number.isFinite(Number(value));

export function splitRecord(line) {
  const fields = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (char === "," && !quoted) {
      fields.push(value.trim());
      value = "";
    } else value += char;
  }
  fields.push(value.trim());
  return fields;
}

function recordsBySection(source, wantedSections) {
  const records = [];
  let section = "";
  for (const original of String(source).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = original.replace(/\/\/.*$/, "").replace(/#.*$/, "").trim();
    if (!line) continue;
    if (/^end$/i.test(line)) { section = ""; continue; }
    const header = line.match(/^([a-z][a-z0-9_]*)$/i);
    if (header) { section = header[1].toLowerCase(); continue; }
    if (wantedSections.has(section)) records.push({ section, fields: splitRecord(line), line: original });
  }
  return records;
}

const cleanName = (value) => String(value || "").trim().replace(/^["']|["']$/g, "");

export function parseIde(source) {
  const models = new Map();
  for (const record of recordsBySection(source, new Set(["objs", "tobj"]))) {
    const f = record.fields;
    if (f.length < 3 || !finite(f[0])) continue;
    const id = Number.parseInt(f[0], 10);
    const name = cleanName(f[1]);
    const txd = cleanName(f[2]);
    const drawDistance = finite(f[3]) ? Math.max(0, Number(f[3])) : 80;
    if (!name || !txd) continue;
    models.set(id, { id, name, txd, drawDistance, type: record.section });
  }
  return [...models.values()];
}

function gtaQuaternionToThree(x, y, z, w) {
  const length = Math.hypot(x, y, z, w);
  if (!length) return [0, 0, 0, 1];
  x /= length; y /= length; z /= length; w /= length;
  const s = Math.SQRT1_2;
  const ax = s * (w + x);
  const ay = s * (y - z);
  const az = s * (z + y);
  const aw = s * (w - x);
  const result = [s * (ax - aw), s * ay, s * az, s * (aw + ax)];
  const norm = Math.hypot(...result) || 1;
  return result.map((v) => v / norm);
}

export function parseIpl(source, modelIndex = new Map()) {
  const instances = [];
  for (const record of recordsBySection(source, new Set(["inst"]))) {
    const f = record.fields;
    if (f.length < 10 || !finite(f[0])) continue;
    const modelId = Number.parseInt(f[0], 10);
    const modelName = cleanName(f[1]) || modelIndex.get(modelId)?.name || String(modelId);
    const interior = finite(f[2]) ? Number.parseInt(f[2], 10) : 0;
    const gx = Number(f[3]), gy = Number(f[4]), gz = Number(f[5]);
    const qx = Number(f[6]), qy = Number(f[7]), qz = Number(f[8]), qw = Number(f[9]);
    if (![gx, gy, gz, qx, qy, qz, qw].every(Number.isFinite)) continue;
    const lodIndex = finite(f[10]) ? Number.parseInt(f[10], 10) : -1;
    instances.push({
      modelId, modelName, interior,
      // GTA SA: Z-up; Three.js: Y-up. One game unit remains one world unit.
      position: [gx, gz, -gy],
      quaternion: gtaQuaternionToThree(qx, qy, qz, qw),
      lodIndex,
    });
  }
  return instances;
}

export function tileInstances(instances, tileSize = 512) {
  if (!Number.isFinite(tileSize) || tileSize < 64 || tileSize > 4096) {
    throw new RangeError("tileSize must be between 64 and 4096 world units");
  }
  const tiles = new Map();
  for (const instance of instances) {
    const tx = Math.floor(instance.position[0] / tileSize);
    const tz = Math.floor(instance.position[2] / tileSize);
    const key = String(tx) + "_" + String(tz);
    if (!tiles.has(key)) tiles.set(key, { id: key, x: tx, z: tz, instances: [] });
    tiles.get(key).instances.push(instance);
  }
  return [...tiles.values()].sort((a, b) => a.x - b.x || a.z - b.z);
}

export function getMapBounds(instances) {
  if (!instances.length) return null;
  const bounds = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
  for (const { position: [x, y, z] } of instances) {
    bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
    bounds.minZ = Math.min(bounds.minZ, z); bounds.maxZ = Math.max(bounds.maxZ, z);
  }
  return bounds;
}
