// 使い方: node scripts/release.mjs [--check] [比較元の git ref。既定は origin/main]
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const RAW_BASE = 'https://raw.githubusercontent.com/silvers/userscripts/main/';
const HEADER_END = '// ==/UserScript==';
const TABLE = /(<!-- scripts:start -->\n)[\s\S]*?(<!-- scripts:end -->)/;

export const scriptFiles = (root = ROOT) =>
  readdirSync(root).filter((f) => f.endsWith('.user.js')).sort();

const tagLine = (key, value) => `// @${key.padEnd(12)} ${value}`;

export function getTag(source, key) {
  const header = source.slice(0, source.indexOf(HEADER_END));
  return header.match(new RegExp(`^// @${key}[ \\t]+(.+)$`, 'm'))?.[1].trim() ?? null;
}

export function setTag(source, key, value) {
  const end = source.indexOf(HEADER_END);
  if (end < 0) throw new Error('UserScript header not found');
  const header = source.slice(0, end);
  const line = new RegExp(`^// @${key}[ \\t]+.*$`, 'm');
  const next = line.test(header)
    ? header.replace(line, () => tagLine(key, value))
    : `${header}${tagLine(key, value)}\n`;
  return next + source.slice(end);
}

function parseVersion(version) {
  if (!/^\d+(\.\d+)*$/.test(version ?? '')) {
    throw new Error(`@version must be dot-separated numbers: ${version}`);
  }
  return version.split('.').map(Number);
}

export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

export function bumpVersion(version) {
  const parts = parseVersion(version);
  parts[parts.length - 1]++;
  return parts.join('.');
}

export function prepare(file, source, published) {
  let next = source;
  for (const key of ['updateURL', 'downloadURL']) next = setTag(next, key, RAW_BASE + file);
  parseVersion(getTag(next, 'version'));
  if (published !== null && next !== published) {
    const base = getTag(published, 'version');
    if (compareVersions(getTag(next, 'version'), base) <= 0) {
      next = setTag(next, 'version', bumpVersion(base));
    }
  }
  return next;
}

export function renderTable(sources) {
  const rows = Object.entries(sources).map(([file, source]) =>
    `| [${getTag(source, 'name')}](${file}) | ${getTag(source, 'description')} | [インストール](${RAW_BASE}${file}) |`);
  return ['| スクリプト | 内容 | |', '|---|---|---|', ...rows, ''].join('\n');
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });

function main(args) {
  const check = args.includes('--check');
  const base = args.find((a) => a !== '--check') ?? 'origin/main';
  // ref の誤りを「新規ファイル」と取り違えると版が上がらないまま通るので、先に存在を確かめる
  git('rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  const published = new Set(git('ls-tree', '--name-only', base).split('\n'));

  const outputs = {};
  for (const file of scriptFiles()) {
    const source = readFileSync(join(ROOT, file), 'utf8');
    outputs[file] = prepare(file, source, published.has(file) ? git('show', `${base}:${file}`) : null);
  }
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  if (!TABLE.test(readme)) throw new Error('README.md has no scripts:start/end markers');
  const table = renderTable(outputs);
  outputs['README.md'] = readme.replace(TABLE, (_, start, end) => start + table + end);

  const stale = Object.keys(outputs)
    .filter((file) => readFileSync(join(ROOT, file), 'utf8') !== outputs[file]);
  for (const file of stale) {
    if (!check) writeFileSync(join(ROOT, file), outputs[file]);
    console.log(`${check ? 'needs release' : 'updated'}: ${file} ${getTag(outputs[file], 'version') ?? ''}`.trimEnd());
  }
  if (check && stale.length) {
    console.error('Run: node scripts/release.mjs');
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
