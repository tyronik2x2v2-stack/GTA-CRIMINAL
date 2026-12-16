import { test, expect } from '@playwright/test';

test('two players join, chat, use a vehicle and save', async ({ browser }) => {
  const a = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const b = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await a.newPage(), q = await b.newPage();
  await p.addInitScript(() => localStorage.setItem('neon-district-save-v1', JSON.stringify({version:1,x:5,z:-3,money:500,health:100,armor:0,ammo:60,mission:0,gameMinutes:720})));
  const errors = [];p.on('pageerror',e=>errors.push(e.message));q.on('pageerror',e=>errors.push(e.message));
  await Promise.all([p.goto('/'),q.goto('/')]);
  await p.locator('#player-name').fill('Аня');await q.locator('#player-name').fill('Борис');await q.locator('#player-role').selectOption('medic');
  await p.locator('#room-name').fill('smoke');await q.locator('#room-name').fill('smoke');
  await p.locator('#play').click();await q.locator('#play').click();
  await expect(p.locator('html')).toHaveAttribute('data-models','ready',{timeout:45000});
  await expect.poll(()=>p.evaluate(()=>Number(document.documentElement.dataset.assetBuildings||0)),{timeout:30000}).toBeGreaterThan(20);
  await expect.poll(()=>p.evaluate(()=>Number(document.documentElement.dataset.assetVehicles||0)),{timeout:30000}).toBeGreaterThan(3);
  await expect.poll(()=>p.evaluate(()=>Number(document.documentElement.dataset.assetPeople||0)),{timeout:30000}).toBeGreaterThan(3);
  await expect(p.locator('#online-status')).toContainText('2/8', {timeout:30000});
  await expect(q.locator('#online-status')).toContainText('2/8', {timeout:30000});
  await q.evaluate(()=>document.exitPointerLock?.());
  await q.locator('#chat-input').fill('Привет из города');await q.locator('#chat-input').press('Enter');
  await expect(p.locator('#chat-messages')).toContainText('[ВРАЧ] Борис: Привет из города');
  await p.keyboard.press('KeyE');
  await expect(p.locator('#mode')).toHaveText('ТРАНСПОРТ');
  await p.evaluate(()=>document.getElementById('pause-button').click());
  await expect(p.locator('#pause-screen')).toBeVisible();
  const save=await p.evaluate(()=>JSON.parse(localStorage.getItem('neon-district-save-v1')));expect(save).toBeTruthy();expect(save.mission).toBe(0);
  await p.reload();await expect(p.locator('#play')).toContainText('ПРОДОЛЖИТЬ');
  expect(errors).toEqual([]);await a.close();await b.close();
});

test('touch UI is available in landscape',async ({ browser })=>{
  const context=await browser.newContext({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/');
  await page.locator('#player-name').fill('Мобильный');await page.locator('#play').click();
  await expect(page.locator('#joystick')).toBeVisible();await expect(page.locator('#touch-enter')).toBeVisible();await expect(page.locator('#touch-fire')).toBeVisible();
  await expect(page.locator('#online-status')).toContainText('ОНЛАЙН',{timeout:30000});
  expect(errors).toEqual([]);await context.close();
});


test('PWA shell loads after the server becomes unavailable',async ({browser})=>{
  const context=await browser.newContext({serviceWorkers:'allow'});const page=await context.newPage();
  await page.goto('/');
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.locator('#play')).toBeVisible({timeout:30000});
  await context.close();
});

test('native wrapper asks for an external server and remains playable offline',async ({browser})=>{
  const context=await browser.newContext({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  await context.addInitScript(()=>{window.Capacitor={isNativePlatform:()=>true}});
  const page=await context.newPage();await page.goto('/');
  await expect(page.locator('#server-field')).toBeVisible();await page.locator('#play').click();
  await expect(page.locator('#online-status')).toContainText('НУЖЕН СЕРВЕР');
  await expect(page.locator('#joystick')).toBeVisible();await context.close();
});
