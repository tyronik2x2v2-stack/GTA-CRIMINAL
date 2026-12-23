import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../ios/main.m', import.meta.url), 'utf8');

test('iOS map loader resumes multipart archives instead of reinstalling each part as a complete map', () => {
  assert.match(source, /while \(self\.part < parts\.count && \[MapFiles hasPart:self\.part \+ 1\]\)/);
  assert.match(source, /\[MapFiles add:loc progress:/);
  assert.match(source, /\[MapFiles sumFile:loc\.path\]/);
  assert.doesNotMatch(source, /installPrivatePack/);
});

test('iOS startup reports no map download once the manifest is installed', () => {
  const start = source.indexOf('- (void)baseScripts:');
  const end = source.indexOf('\n}', start);
  const block = source.slice(start, end);
  assert.match(block, /\[MapFiles installed\]/);
  assert.match(block, /\[MapFiles hasPart:i \+ 1\]/);
  assert.match(source, /\[MapFiles finalizeIfComplete\]/);
});
