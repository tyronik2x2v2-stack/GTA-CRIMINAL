// оружие, посадка в машину, авария, все скины
export default async ({ js, say, shot, sleep, page }) => {
  const step = async (name, f, wait = 5000) => { try { const r = await js(f); if (r !== undefined) say(name, r); } catch (e) { say('ШАГ', name, String(e).slice(0, 300)); } await sleep(wait); await shot(name); };
  for (const k of ['pistol', 'rifle', 'shotgun', 'taser']) await step('gun-' + k, `(() => { const w = window.G.weapons; w.give('${k}', 60, true); w.equip('${k}'); window.G.player.anim = 'aim'; return { sel: w.p.wsel, prop: window.G.player.h.propName }; })()`, 3500);
  await js(() => { window.G.weapons.equip(''); });
  await step('car', async () => {
    const G = window.G, pl = G.player, v = G.vehicles.filter((v) => v.m.gta && v.spec.kind !== 'bike' && !v.driver).sort((a, b) => Math.hypot(a.x - pl.x, a.z - pl.z) - Math.hypot(b.x - pl.x, b.z - pl.z))[0];
    if (!v) return 'машин рядом нет';
    v.locked = false; pl.x = v.x + Math.cos(v.ry) * 1.8; pl.z = v.z - Math.sin(v.ry) * 1.8; window.__v = v;
    return { model: v.model, at: [v.x | 0, v.z | 0] };
  }, 6000);
  await page.keyboard.press('f'); await sleep(1500); await shot('enter'); await sleep(5000); await shot('inside');
  await page.keyboard.press('e'); await sleep(3000);
  await step('crash', () => { const v = window.__v, d = v.dmg; d.prepare(); d.swap(true); const P = d.parts; if (P) for (const k in P.panels) d.progress(P.panels[k], 2); return { panels: P && Object.keys(P.panels), tires: d.tires.length }; }, 3000);
  // каждый скин и каждая машина игры собираются из своей модели
  say('скины', await js(async () => {
    const M = await import('./js/models.js'), S = await import('./js/assets.js'), bad = [];
    for (const s of M.SKINS) { try { await S.loadChar(s.model); const h = M.makeHuman(s.id); if (h.missing || !h.root) bad.push([s.id, s.model, 'нет модели']); } catch (e) { bad.push([s.id, s.model, String(e)]); } S.trimChars(S.charsInScene()); }
    return { всего: M.SKINS.length, bad };
  }));
  say('машины', await js(async () => {
    const M = await import('./js/models.js'), S = await import('./js/assets.js'), P = await import('./js/carparts.js'), bad = [], names = Object.keys(M.CAR_MODELS); let n = 0;
    for (const k of names) { try { await S.loadFleet(k).catch(() => {}); const m = M.makeCar(k); if (m.blank || !m.gta) { bad.push([k, m.blank ? 'пусто' : 'не GTA']); continue; } n++; if (m.spec.kind === 'car' && !P.buildParts({ m, spec: m.spec, model: k })) bad.push([k, 'нет деталей']); } catch (e) { bad.push([k, String(e).slice(0, 120)]); } S.trimFleet?.(new Set()); }
    return { всего: names.length, n, bad };
  }));
  await sleep(1500); await shot('end');
};
