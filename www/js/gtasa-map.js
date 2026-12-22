// On-demand renderer for a locally generated GTA SA tile package.
// Copyrighted source assets remain in a private external package, never in this repository.
import * as THREE from "../lib/three.module.min.js";
import { GLTFLoader } from "../lib/addons/loaders/GLTFLoader.js";

const MAP_SCHEMA = "vexorium.gtasa.map.v1";

export class GtaSaMapStreamer {
  constructor(scene, { quality = "medium", drawDistance = 500, onStatus = () => {} } = {}) {
    this.scene = scene;
    this.quality = quality;
    this.drawDistance = drawDistance;
    this.onStatus = onStatus;
    this.loader = new GLTFLoader();
    this.manifest = null;
    this.baseUrl = null;
    this.models = new Map();
    this.loaded = new Map();
    this.pending = new Map();
    this.queue = [];
    this.wanted = new Set();
    this.inFlight = 0;
    this.enabled = false;
    this.lastCenter = null;
    this.failed = new Set();
    this.currentPosition = { x: 0, z: 0 };
    this.waterGroup = null;
    this.maxConcurrent = quality === "low" ? 2 : quality === "high" ? 5 : 3;
  }

  configure({ quality = this.quality, drawDistance = this.drawDistance } = {}) {
    this.quality = quality;
    this.drawDistance = Math.max(120, Math.min(2000, Number(drawDistance) || 500));
    this.maxConcurrent = quality === "low" ? 2 : quality === "high" ? 5 : 3;
  }

  async init(manifestUrl = "./assets/gtasa/manifest.json") {
    let url;
    try {
      url = new URL(manifestUrl, window.location.href);
      const response = await fetch(url.href, { cache: "no-store" });
      if (!response.ok) return { ready: false, reason: "private-map-package-missing" };
      const manifest = await response.json();
      if (manifest.schema !== MAP_SCHEMA || manifest.ready !== true) {
        return { ready: false, reason: "map-package-incomplete" };
      }
      if (manifest.worldAdapterVersion !== 1) {
        return { ready: false, reason: "world-runtime-adapter-incomplete" };
      }
      if (!Array.isArray(manifest.tiles) || !Array.isArray(manifest.models) ||
          !manifest.externalData?.roadGraph || !manifest.externalData?.collisionData || !manifest.externalData?.waterData) {
        return { ready: false, reason: "map-package-needs-roads-collisions-and-water" };
      }
      this.manifest = manifest;
      this.baseUrl = new URL("./", url);
      this.tileIndex = new Map(manifest.tiles.map((tile) => [tile.id, tile]));
      this.modelIndex = new Map(manifest.models.map((model) => [model.id, model]));
      const [roads, collisions] = await Promise.all([
        this.fetchJson(manifest.externalData.roadGraph),
        this.fetchJson(manifest.externalData.collisionData),
      ]);
      if (!Array.isArray(roads.nodes) || !Array.isArray(roads.edges) || !Array.isArray(collisions.colliders)) {
        return { ready: false, reason: "map-sidecar-schema-invalid" };
      }
      this.roadGraph = roads;
      this.collisionData = collisions;
      if (manifest.externalData.waterData) {
        const water = await this.fetchJson(manifest.externalData.waterData);
        this.buildWater(water);
      }
      this.enabled = true;
      this.onStatus({ type: "ready", tiles: manifest.tiles.length });
      return { ready: true };
    } catch (error) {
      this.onStatus({ type: "error", error });
      return { ready: false, reason: "map-package-unreadable" };
    }
  }

  async fetchJson(path) {
    const response = await fetch(new URL(path, this.baseUrl).href);
    if (!response.ok) throw new Error("Map package request failed: " + path + " (" + response.status + ")");
    return response.json();
  }

  buildWater(data) {
    const areas = Array.isArray(data) ? data : Array.isArray(data?.areas) ? data.areas : [];
    if (!areas.length) return;
    const group = new THREE.Group();
    group.name = "GTA SA water surfaces";
    const material = new THREE.MeshStandardMaterial({
      color: "#277fa8", roughness: 0.18, metalness: 0.04,
      transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide,
    });
    for (const area of areas) {
      const points = area.points || area.pts || area.poly;
      if (!Array.isArray(points) || points.length < 3) continue;
      const shape = new THREE.Shape();
      points.forEach((point, index) => {
        const x = Array.isArray(point) ? Number(point[0]) : Number(point.x);
        const z = Array.isArray(point) ? Number(point[1]) : Number(point.z);
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        if (index === 0) shape.moveTo(x, z); else shape.lineTo(x, z);
      });
      shape.closePath();
      const geometry = new THREE.ShapeGeometry(shape);
      geometry.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.y = Number.isFinite(Number(area.height)) ? Number(area.height) : 0;
      mesh.renderOrder = 1;
      mesh.frustumCulled = true;
      group.add(mesh);
    }
    if (group.children.length) {
      this.scene.add(group);
      this.waterGroup = group;
    } else material.dispose();
  }

  tileRadius() {
    const qualityRadius = this.quality === "low" ? 1 : this.quality === "high" ? 3 : 2;
    const distanceRadius = Math.max(1, Math.ceil(this.drawDistance / this.manifest.tileSize));
    return Math.min(qualityRadius, distanceRadius);
  }

  update(x, z) {
    if (!this.enabled || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const size = this.manifest.tileSize;
    this.currentPosition.x = x;
    this.currentPosition.z = z;
    const cx = Math.floor(x / size), cz = Math.floor(z / size);
    const radius = this.tileRadius();
    const centerKey = cx + ":" + cz + ":" + radius;
    if (centerKey === this.lastCenter) return;
    this.lastCenter = centerKey;
    const wanted = new Set();
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const key = (cx + dx) + "_" + (cz + dz);
        if (this.tileIndex.has(key)) wanted.add(key);
      }
    }
    this.wanted = wanted;
    this.queue = this.queue.filter((key) => wanted.has(key) && !this.loaded.has(key) && !this.pending.has(key));
    for (const key of wanted) {
      if (!this.loaded.has(key) && !this.pending.has(key) && !this.failed.has(key) && !this.queue.includes(key)) this.queue.push(key);
    }
    for (const [key, tile] of this.loaded) if (!wanted.has(key)) this.releaseTile(key, tile);
    this.pump();
  }

  pump() {
    while (this.enabled && this.inFlight < this.maxConcurrent && this.queue.length) {
      const key = this.queue.shift();
      if (!this.wanted.has(key) || this.loaded.has(key) || this.pending.has(key)) continue;
      this.inFlight++;
      const task = this.loadTile(key)
        .catch((error) => {
          this.failed.add(key);
          this.onStatus({ type: "tile-error", tile: key, error });
        })
        .finally(() => {
          this.pending.delete(key);
          this.inFlight--;
          this.pump();
        });
      this.pending.set(key, task);
    }
  }

  async getModel(model, useLod = false) {
    const path = useLod && model?.lodGlb ? model.lodGlb : model?.glb;
    if (!model || typeof path !== "string") throw new Error("Map manifest contains a model without a GLB path.");
    const key = String(model.id) + (useLod && model.lodGlb ? ":lod" : ":base");
    let record = this.models.get(key);
    if (!record) {
      record = { refs: 0, root: null, promise: null };
      record.promise = this.loader.loadAsync(new URL(path, this.baseUrl).href).then((gltf) => {
        record.root = gltf.scene;
        return record.root;
      }).catch((error) => {
        if (this.models.get(key) === record) this.models.delete(key);
        throw error;
      });
      this.models.set(key, record);
    }
    record.refs++;
    try {
      await record.promise;
      return record;
    } catch (error) {
      record.refs = Math.max(0, record.refs - 1);
      throw error;
    }
  }

  async loadTile(key) {
    const descriptor = this.tileIndex.get(key);
    const data = await this.fetchJson(descriptor.url);
    if (data.schema !== "vexorium.gtasa.tile.v1" || !Array.isArray(data.instances)) {
      throw new Error("Tile schema is invalid: " + key);
    }
    const root = new THREE.Group();
    root.name = "GTA-SA tile " + key;
    const usedModels = new Set();
    const instances = data.instances;
    try {
      for (let i = 0; i < instances.length; i++) {
        const item = instances[i];
        const model = this.modelIndex.get(item.modelId);
        if (!model || !model.glb || !Array.isArray(item.position) || item.position.length < 3) continue;
        const distance = Math.hypot(item.position[0] - this.currentPosition.x, item.position[2] - this.currentPosition.z);
        if (Number.isFinite(model.drawDistance) && model.drawDistance > 0 && distance > model.drawDistance) continue;
        const useLod = !!model.lodGlb && distance > (Number(model.lodStart) || model.drawDistance * 0.55);
        const modelKey = String(model.id) + (useLod ? ":lod" : ":base");
        let cached;
        if (!usedModels.has(modelKey)) {
          cached = await this.getModel(model, useLod);
          usedModels.add(modelKey);
        } else cached = this.models.get(modelKey);
        const object = cached.root.clone(true);
        object.position.fromArray(item.position);
        object.quaternion.fromArray(item.quaternion || [0, 0, 0, 1]);
        if (Number.isFinite(item.scale) && item.scale > 0) object.scale.setScalar(item.scale);
        object.traverse((node) => {
          if (node.isMesh) {
            node.castShadow = this.quality === "high";
            node.receiveShadow = this.quality !== "low";
            if (node.material) node.material.needsUpdate = false;
          }
        });
        root.add(object);
      }
      if (!this.wanted.has(key)) {
        for (const id of usedModels) this.releaseModel(id);
        return;
      }
      this.scene.add(root);
      this.loaded.set(key, { root, usedModels });
    } catch (error) {
      for (const id of usedModels) this.releaseModel(id);
      throw error;
    }
    this.onStatus({ type: "tile-loaded", tile: key, instances: instances.length });
  }

  releaseTile(key, tile) {
    this.scene.remove(tile.root);
    for (const id of tile.usedModels) this.releaseModel(id);
    this.loaded.delete(key);
  }

  releaseModel(id) {
    const record = this.models.get(id);
    if (!record) return;
    record.refs = Math.max(0, record.refs - 1);
    if (record.refs !== 0 || !record.root) return;
    record.root.traverse((node) => {
      if (node.isMesh) {
        node.geometry?.dispose?.();
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) {
          if (!material) continue;
          for (const value of Object.values(material)) if (value?.isTexture) value.dispose();
          material.dispose?.();
        }
      }
    });
    this.models.delete(id);
  }

  dispose() {
    this.enabled = false;
    this.queue.length = 0;
    this.wanted.clear();
    for (const [key, tile] of [...this.loaded]) this.releaseTile(key, tile);
    if (this.waterGroup) {
      this.scene.remove(this.waterGroup);
      for (const mesh of this.waterGroup.children) mesh.geometry?.dispose?.();
      this.waterGroup.children[0]?.material?.dispose?.();
      this.waterGroup = null;
    }
    this.models.clear();
    this.pending.clear();
  }
}
