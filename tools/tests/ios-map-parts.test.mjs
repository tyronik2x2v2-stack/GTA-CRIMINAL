import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const source = fs.readFileSync(new URL('../ios/main.m', import.meta.url), 'utf8');
const pack = fs.readFileSync(new URL('../ios/mappack.h', import.meta.url), 'utf8');
const body = (head) => { const i = source.indexOf(head); assert.ok(i >= 0, 'нет метода ' + head); return source.slice(i, source.indexOf('\n}', i)); };

test('iOS map loader resumes multipart archives instead of reinstalling each part as a complete map', () => {
  assert.match(body('- (void)next {'), /while \(self\.part < parts\.count && !\[self needs:self\.part\]\)/);
  assert.match(source, /- \(BOOL\)needs:.*!\[MapFiles hasPart:i \+ 1\]/);
  assert.match(source, /\[MapFiles add:file progress:/);
  assert.match(source, /\[MapFiles sumFile:loc\.path\]/);
  assert.doesNotMatch(source, /installPrivatePack/);
});

test('iOS startup reports no map download once the manifest is installed', () => {
  const block = body('- (void)baseScripts:');
  assert.match(block, /\[MapFiles installed\]/);
  assert.match(block, /\[MapFiles hasPart:i \+ 1\]/);
  assert.match(source, /\[MapFiles finalizeIfComplete\]/);
});

test('iOS: скачанная часть, которая не распаковалась, остаётся на диске и второй раз не качается', () => {
  const next = body('- (void)next {'), done = body('- (void)URLSession:(NSURLSession *)s downloadTask:(NSURLSessionDownloadTask *)t didFinishDownloadingToURL:(NSURL *)loc {\n  NSInteger code = [t.response isKindOfClass:[NSHTTPURLResponse class]] ? ((NSHTTPURLResponse *)t.response).statusCode : 200;\n  if (code != 200 && code != 206)');
  assert.ok(next.indexOf('[MapFiles kept:') > 0 && next.indexOf('[MapFiles kept:') < next.indexOf('downloadTaskWithURL'), 'сначала проверяется сохранённая часть');
  assert.match(done, /\[MapFiles keep:loc/);
  assert.match(body('- (BOOL)install:(NSURL *)file {'), /if \(self\.fail\) \{ self\.stop = YES; return NO; \}/);
});

test('iOS: восстановление качает только части, где проверка нашла повреждённые файлы', () => {
  assert.match(body('- (void)loadMap:(BOOL)repair {'), /self\.map\.repair = repair && \[MapFiles installed\] && self\.badParts\.count \? \[self\.badParts mutableCopy\] : nil;/);
});

test('iOS: прежняя карта удаляется, только когда новая уже на месте', () => {
  const b = body('+ (void)swap {'), move = b.indexOf('moveItemAtPath:[self stage]');
  assert.ok(move > 0 && b.lastIndexOf('removeItemAtPath:old') > move);
  assert.match(b, /else if \(had\) \[fm moveItemAtPath:old toPath:\[self dir\]/);
  assert.doesNotMatch(b, /removeItemAtPath:\[self dir\]/);
});

test('iOS: закрытие страницы названо нехваткой памяти, только если это подтверждено', () => {
  const b = body('- (void)pageGone:(NSInteger)reason {');
  assert.match(b, /BOOL memory = active && \(reason == 0 \|\| now - self\.lowMemAt < 20\);/);
  for (const line of b.split('\n')) if (/не хватает памяти|не хватило памяти/.test(line)) assert.match(line, /memory \?/, line);
  assert.doesNotMatch(source, /vxCrash=1/);
});

test('iOS: «не хватает места» пишется только по коду системы', () => {
  assert.equal(pack.split('не хватает места').length, 2); // один раз, в mp_io
  assert.match(pack, /case ENOSPC:[\s\S]{0,60}case EDQUOT:[\s\S]{0,20}#endif\s+return "не хватает места/);
  for (const line of source.split('\n')) if (/места/.test(line) && !/^\s*\/\//.test(line)) assert.match(line, /space < want/, line);
});

test('iOS: список сумм карты совпадает с пакетами, иначе исправная карта считалась бы повреждённой', () => {
  const packs = JSON.parse(fs.readFileSync(new URL('../ios/mapurls.json', import.meta.url), 'utf8'));
  const lines = fs.readFileSync(new URL('../ios/map.sum', import.meta.url), 'utf8').split('\n');
  const parts = packs.map(() => createHash('sha256'));
  for (const l of lines) { const m = /^([1-9]) ([0-9a-f]{64}) (\S+)$/.exec(l); assert.ok(m, l); parts[m[1] - 1].update(`${m[2]} ${m[3]}\n`); }
  assert.deepEqual(parts.map((h) => h.digest('hex')), packs.map((p) => p.list));
  assert.equal(new Set(lines.map((l) => l.split(' ')[2])).size, lines.length); // один файл — одна часть
});

test('iOS: релиз собирается со списком сумм, иначе повреждённую карту нечем проверить', () => {
  for (const f of ['release.yml', 'ios.yml']) {
    const run = fs.readFileSync(new URL('../../.github/workflows/' + f, import.meta.url), 'utf8').split('\n').filter((l) => l.includes('tools/ios/build-ipa.sh'));
    assert.ok(run.length, f);
    for (const l of run) assert.match(l, /MAPURLS=\S*mapurls\.json" MAPSUMS=\S*map\.sum"/, f);
  }
});

test('iOS: полная сверка карты — по кнопке и после сбоя карты, при запуске проверяется наличие файлов', () => {
  const b = body('+ (NSDictionary *)full:(BOOL)full run:');
  assert.match(b, /if \(ok && full\) ok = \[\[MapFiles sumFile:f\] isEqualToString:c\[1\]\];/);
  assert.match(source, /\[self verify:\[b\[@"full"\] isEqual:@1\]\]/);
});
