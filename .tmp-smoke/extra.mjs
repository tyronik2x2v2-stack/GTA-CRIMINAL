export default async ({ js, say, shot, sleep, page }) => {
  await js(() => { for (const b of document.querySelectorAll('button, a, div')) if (b.textContent.trim() === 'Пропустить') b.click(); });
  say('позы', await js(async () => {
    const THREE = await import('./lib/three.module.min.js'), M = await import('./js/models.js'), S = await import('./js/assets.js');
    const c = document.createElement('canvas'); c.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99999'; document.body.append(c);
    const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, preserveDrawingBuffer: true }); r.setSize(844, 390, false); r.outputColorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Scene(); s.background = new THREE.Color('#8899aa'); s.add(new THREE.HemisphereLight('#fff', '#667', 3)); const d = new THREE.DirectionalLight('#fff', 2); d.position.set(2, 4, 5); s.add(d);
    const cam = new THREE.PerspectiveCamera(30, 844 / 390, 0.1, 100); cam.position.set(0, 1.2, 9.6); cam.lookAt(0, 0.95, 0);
    const poses = [[0, 0, 'walk'], [11, 1.4, 'walk'], [2, 5, 'walk'], [18, 0, 'aim', 'rifle'], [10, 0, 'aim', 'pistol'], [5, 1.4, 'walk'], [7, 0, 'phone'], [23, 0, 'cuffed'], [14, 0, 'sit']], out = [];
    let x = -4.4;
    for (const [id, sp, st, w] of poses) {
      await S.loadChar(M.SKINS[id].model); const h = M.makeHuman(id); if (w) h.weapon = w; s.add(h.group); h.group.position.x = x; h.group.rotation.y = 0.7; x += 1.1;
      let t = 0; for (let i = 0; i < 100; i++) { t += 1 / 60; M.animateHuman(h, 1 / 60, t, sp, st); }
      s.updateMatrixWorld(true); const b = new THREE.Box3(); for (const k in h.bones) b.expandByPoint(h.bones[k].getWorldPosition(new THREE.Vector3()));
      out.push([M.SKINS[id].model, st, sp, h.propName || '', +b.min.y.toFixed(2), +b.max.y.toFixed(2)]);
    }
    r.render(s, cam); return out;
  }));
  await sleep(500); await shot('poses');
};
