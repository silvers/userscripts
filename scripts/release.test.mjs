import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  RAW_BASE, ROOT, bumpVersion, compareVersions, getTag, prepare, scriptFiles,
} from './release.mjs';

const script = (version, body = 'run();') =>
  `// ==UserScript==\n// @name         X\n// @version      ${version}\n// ==/UserScript==\n${body}\n`;
const published = prepare('x.user.js', script('1.9'), null);

test('adds update URLs that point at the file itself', () => {
  assert.equal(getTag(published, 'updateURL'), `${RAW_BASE}x.user.js`);
  assert.equal(getTag(published, 'downloadURL'), `${RAW_BASE}x.user.js`);
});

test('keeps the version when nothing changed', () => {
  assert.equal(prepare('x.user.js', published, published), published);
});

test('bumps once when the body changed, and is idempotent', () => {
  const once = prepare('x.user.js', published.replace('run()', 'walk()'), published);
  assert.equal(getTag(once, 'version'), '1.10');
  assert.equal(prepare('x.user.js', once, published), once);
});

test('keeps a version that was already raised by hand', () => {
  const edited = published.replace('run()', 'walk()').replace('1.9', '2.0');
  assert.equal(getTag(prepare('x.user.js', edited, published), 'version'), '2.0');
});

test('does not touch tag-like text outside the header', () => {
  const body = '// @version      0.1';
  assert.ok(prepare('x.user.js', script('1.0', body), null).endsWith(`${body}\n`));
});

test('orders versions numerically', () => {
  assert.equal(compareVersions('1.10', '1.9'), 1);
  assert.equal(compareVersions('1.0', '1'), 0);
  assert.equal(bumpVersion('8.5'), '8.6');
  assert.throws(() => bumpVersion('1.0-beta'));
});

for (const file of scriptFiles()) {
  test(`${file} has a complete header and valid syntax`, () => {
    const source = readFileSync(join(ROOT, file), 'utf8');
    for (const key of ['name', 'namespace', 'version', 'description', 'match', 'grant']) {
      assert.ok(getTag(source, key), `@${key} is missing`);
    }
    execFileSync(process.execPath, ['--check', join(ROOT, file)]);
  });
}
