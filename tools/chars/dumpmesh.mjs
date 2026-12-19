// Дамп мешей в позе покоя (со скиннингом) -> JSON для numpy
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [inp, out] = process.argv.slice(2);
const doc = await io.read(inp);
function mul(a,b){const o=new Array(16).fill(0);for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];o[c*4+r]=s;}return o;}
function tp(m,p,w){return [m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12]*w, m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13]*w, m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14]*w];}
const res = {}; const bones={};
for (const n of doc.getRoot().listNodes()) { const m=n.getWorldMatrix(); bones[n.getName()]=[m[12],m[13],m[14]]; }
for (const n of doc.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const skin = n.getSkin();
  let mats = null;
  if (skin) { const ibm = skin.getInverseBindMatrices(); mats = skin.listJoints().map((j,i)=>mul(j.getWorldMatrix(), ibm.getElement(i,[]))); }
  for (const p of mesh.listPrimitives()) {
    const P=p.getAttribute('POSITION'), N=p.getAttribute('NORMAL'), T=p.getAttribute('TEXCOORD_0'), J=p.getAttribute('JOINTS_0'), W=p.getAttribute('WEIGHTS_0');
    const cnt=P.getCount(); const pos=[],nor=[],uv=[];
    for (let i=0;i<cnt;i++){ const v=P.getElement(i,[]), nn=N?N.getElement(i,[]):[0,1,0];
      let pp=[0,0,0], nq=[0,0,0];
      if (mats){ const j=J.getElement(i,[]), w=W.getElement(i,[]); for(let k=0;k<4;k++){ if(!w[k])continue; const a=tp(mats[j[k]],v,1), b=tp(mats[j[k]],nn,0); for(let c=0;c<3;c++){pp[c]+=a[c]*w[k]; nq[c]+=b[c]*w[k];} } }
      else { const m=n.getWorldMatrix(); pp=tp(m,v,1); nq=tp(m,nn,0); }
      pos.push(...pp); nor.push(...nq); uv.push(...(T?T.getElement(i,[]):[0,0])); }
    const idx = p.getIndices()? Array.from(p.getIndices().getArray()) : [...Array(cnt).keys()];
    res[(p.getMaterial()?.getName()||'none')] = {node:n.getName(), pos, nor, uv, idx};
  }
}
fs.writeFileSync(out, JSON.stringify({meshes:res, bones}));
