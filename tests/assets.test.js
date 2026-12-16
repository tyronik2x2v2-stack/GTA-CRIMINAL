import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Vector3 } from 'three';

test('downloaded 3D assets parse locally and characters contain movement animations',async()=>{
  for(const directory of ['city','characters']){
    const files=await readdir(`public/models/${directory}`);assert.ok(files.length>0);
    for(const file of files){
      const data=await readFile(`public/models/${directory}/${file}`);
      const gltf=await new Promise((resolve,reject)=>new GLTFLoader().parse(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'',resolve,reject));
      const size=new Box3().setFromObject(gltf.scene).getSize(new Vector3());
      assert.ok(size.x>0&&size.y>0&&size.z>0,`${file} must have valid dimensions`);
      if(directory==='characters')for(const clip of ['Idle','Walk','Run'])assert.ok(gltf.animations.some(a=>a.name===clip),`${file} missing ${clip}`);
    }
  }
});
