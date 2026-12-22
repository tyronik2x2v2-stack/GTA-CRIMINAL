import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../../www/index.html');
const main = read('../../www/js/main.js');
const css = read('../../www/css/style.css');
const state = read('../../www/js/state.js');

test('menu and auth share a single real game-character canvas', () => {
  assert.equal((html.match(/id="skin-canvas"/g) || []).length, 1);
  assert.match(html, /id="menu-character-stage"/);
  assert.match(main, /makeHuman\(skin\.id\)/);
  assert.match(main, /animateHuman\(human, dt, time, 0, 'idle'\)/);
  assert.match(main, /\$\('auth-stage'\)\.appendChild\(\$\('skin-canvas'\)\)/);
  assert.match(main, /\$\('menu-character-stage'\)\.appendChild\(\$\('skin-canvas'\)\)/);
});

test('main menu exposes play, settings and a platform-aware exit action', () => {
  assert.match(html, /id="btn-play"/);
  assert.match(html, /id="btn-settings"/);
  assert.match(html, /id="btn-exit"/);
  assert.match(main, /window\.Capacitor\?\.Plugins\?\.VxExit\?\.exitApp/);
  assert.match(read('../../tools/android/java/VxExitPlugin.java'), /finishAndRemoveTask\(\)/);
});

test('registration validates the password confirmation before server auth', () => {
  assert.match(html, /id="reg-pass-confirm"/);
  assert.match(main, /pass !== \$\('reg-pass-confirm'\)\.value/);
  assert.match(main, /Пароли не совпадают/);
});

test('preview rendering is bounded on mobile and stops before game startup', () => {
  assert.match(main, /mobile \? 1000 \/ 30 : 1000 \/ 60/);
  assert.match(main, /Math\.min\(mobile \? 1\.15 : 1\.5/);
  assert.match(main, /preview\?\.stop\(\); preview = null;/);
});

test('mobile auth layout accounts for the visual viewport and safe areas', () => {
  assert.match(main, /visualViewport\?\.addEventListener\('resize', syncViewportHeight/);
  assert.match(css, /env\(safe-area-inset/);
  assert.match(css, /var\(--vx-vh,100dvh\)/);
});

test('UI release version is advanced to 3.9.0', () => {
  assert.match(state, /VERSION = '3\.9\.0'/);
});
