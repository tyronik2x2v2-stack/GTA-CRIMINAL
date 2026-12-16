import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
const cache = new Map();
const MODEL_ROOT = '/models/';

// City meshes use many flat-colour materials; bake their colours into the
// vertices to keep each instance to one draw call on mobile GPUs.
function optimizeStatic(scene) {
  scene.updateMatrixWorld(true);
  const geometries=[], originals=new Set();
  scene.traverse(object => {
    if (!object.isMesh) return;
    const source=object.geometry;originals.add(source);
    const geometry=source.index ? source.toNonIndexed() : source.clone();
    geometry.applyMatrix4(object.matrixWorld);
    // The kit has flat colour materials and no textures. Keeping only these
    // common attributes allows all primitives to be combined safely.
    for(const name of Object.keys(geometry.attributes))if(name!=='position'&&name!=='normal')geometry.deleteAttribute(name);
    const colors=new Float32Array(geometry.attributes.position.count*3);
    const groups=Array.isArray(object.material)&&geometry.groups.length?geometry.groups:[{start:0,count:geometry.attributes.position.count,materialIndex:0}];
    const materials=Array.isArray(object.material)?object.material:[object.material];
    for(const group of groups){
      const color=materials[group.materialIndex]?.color || new THREE.Color(0xffffff);
      for(let i=group.start;i<Math.min(group.start+group.count,geometry.attributes.position.count);i++){colors[i*3]=color.r;colors[i*3+1]=color.g;colors[i*3+2]=color.b}
    }
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));geometry.clearGroups();geometries.push(geometry);
  });
  if(!geometries.length)return;
  const merged=mergeGeometries(geometries);for(const geometry of geometries)geometry.dispose();
  if(!merged)throw new Error('Could not combine city model geometry');
  for(const geometry of originals)geometry.dispose();scene.clear();
  const mesh=new THREE.Mesh(merged,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85}));
  mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.sharedAsset=true;scene.add(mesh);
}

function load(path, isCharacter=false) {
  if(!cache.has(path)) cache.set(path, loader.loadAsync(MODEL_ROOT+path).then(gltf=>{
    if(!isCharacter) optimizeStatic(gltf.scene);
    else gltf.scene.traverse(node=>{if(node.isMesh){node.castShadow=true;node.receiveShadow=true;node.userData.sharedAsset=true}});
    return gltf;
  }));
  return cache.get(path);
}
function placeFitted(parent, original, size) {
  const model=original.clone(true), bounds=new THREE.Box3().setFromObject(model), dim=bounds.getSize(new THREE.Vector3());
  if(!dim.x||!dim.y||!dim.z)throw new Error('Invalid model bounds');
  const scale=new THREE.Vector3(size.x/dim.x,size.y/dim.y,size.z/dim.z);
  const center=bounds.getCenter(new THREE.Vector3());
  model.scale.copy(scale);model.position.set(-center.x*scale.x,-bounds.min.y*scale.y,-center.z*scale.z);
  parent.add(model);return model;
}
function markLoaded(type) { const key='asset'+type; document.documentElement.dataset[key]=String((Number(document.documentElement.dataset[key])||0)+1); }
function hideFallback(group) { for(const child of group.children) if(child.userData.placeholder) child.visible=false; }

export function addBuilding(group, variant, size) {
  load(`city/${variant}.glb`).then(asset=>{placeFitted(group,asset.scene,size);hideFallback(group);markLoaded('Buildings')}).catch(()=>{});
}
export function addVehicle(group, variant, police=false) {
  load(`city/${variant}.glb`).then(asset=>{
    // Source vehicles face -Z; gameplay cars move in the +Z direction.
    const rotation=new THREE.Group();rotation.rotation.y=Math.PI;group.add(rotation);
    placeFitted(rotation,asset.scene,new THREE.Vector3(3.1,2.3,5.9));hideFallback(group);markLoaded('Vehicles');
    if(police){const beacon=new THREE.Mesh(new THREE.BoxGeometry(1,.25,.45),new THREE.MeshStandardMaterial({color:0x4a8dff,emissive:0x2255ff,emissiveIntensity:.5}));beacon.position.y=2.45;group.add(beacon)}
  }).catch(()=>{});
}
export function addPerson(group, variant='Casual2_Male') {
  load(`characters/${variant}.glb`,true).then(asset=>{
    const model=cloneSkeleton(asset.scene),bounds=new THREE.Box3().setFromObject(model),dim=bounds.getSize(new THREE.Vector3());
    if(!dim.y)throw new Error('Invalid character bounds');
    const scale=3/dim.y,center=bounds.getCenter(new THREE.Vector3());
    const facing=new THREE.Group();facing.rotation.y=Math.PI;group.add(facing);facing.add(model);
    model.scale.setScalar(scale);model.position.set(-center.x*scale,-bounds.min.y*scale,-center.z*scale);
    hideFallback(group);
    const mixer=new THREE.AnimationMixer(model),actions={};
    for(const name of ['Idle','Walk','Run']){const clip=THREE.AnimationClip.findByName(asset.animations,name);if(clip)actions[name]=mixer.clipAction(clip)}
    let current=null;
    group.userData.tickModel=(state,dt)=>{const action=actions[state]||actions.Idle;if(action&&action!==current){action.reset().fadeIn(.18).play();if(current)current.fadeOut(.18);current=action}mixer.update(dt)};
    group.userData.tickModel('Idle',0.01);markLoaded('People');
  }).catch(()=>{});
}
export function addProp(scene, name, x, z, height, width=height) {
  load(`city/${name}.glb`).then(asset=>{
    const group=new THREE.Group();group.position.set(x,.05,z);scene.add(group);
    placeFitted(group,asset.scene,new THREE.Vector3(width,height,width));markLoaded('Props');
  }).catch(()=>{});
}
export const assetPaths = [
  ...['carro','carro_eletrico','taxi','escritorio','hotel','loja_esquina','restaurante','predio_alto','predio_apartamentos','predio_economico','buriti','ipe_amarelo','ponto_onibus','hidrante','semaforo'].map(name=>`city/${name}.glb`),
  'characters/Casual2_Male.glb','characters/Casual2_Female.glb'
];
export function preloadAssets(){return Promise.allSettled(assetPaths.map(path=>load(path,path.startsWith('characters/'))))}
