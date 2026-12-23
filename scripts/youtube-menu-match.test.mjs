import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { ROOT } from './release.mjs';

const queueCommand = (id) => ({ signalServiceEndpoint: { actions: [
  { addToPlaylistCommand: { listType: 'PLAYLIST_EDIT_LIST_TYPE_QUEUE', videoId: id } }] } });
const removeCommand = (id) => ({ playlistEditEndpoint: { playlistId: 'WL', actions: [
  { action: 'ACTION_REMOVE_VIDEO', setVideoId: `set-${id}` }] } });
const saveCommand = (id) => ({ playlistEditEndpoint: { playlistId: 'WL', actions: [
  { action: 'ACTION_ADD_VIDEO', addedVideoId: id }] } });

const rendererContext = (command) => ({ commandContext: { onTap: { innertubeCommand: command } } });

function element(props = {}) {
  const listeners = {};
  return {
    style: {}, tagName: 'DIV', offsetParent: {},
    appendChild() {}, remove() {}, setAttribute() {}, hasAttribute: () => false,
    getAttribute: () => null, closest: () => null,
    querySelector: () => null, querySelectorAll: () => [],
    getClientRects: () => [{}],
    addEventListener: (type, fn) => { listeners[type] = fn; },
    fire: (type, event) => listeners[type]({ preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...event }),
    ...props,
  };
}

// 共有メニューを1個だけ持つページ。rebinds が false なら、開いても前の動画の項目が残る
// data は画面の項目とは別に切り替わる、新型メニューの元データの動画
function page({ url, itemsFor, rebinds, data = 'TARGET' }) {
  const pressed = [];
  const created = [];
  const popup = element({ bound: 'OLD', opened: false, close() { this.opened = false; } });
  const items = () => (popup.opened ? itemsFor(popup.bound, pressed) : []);
  popup.querySelectorAll = (sel) => (/item/.test(sel) ? items() : []);
  popup.polymerController = { popups_: { 'yt-sheet-view-model': { openPopupAction: { popup: { sheetViewModel: {
    content: { listViewModel: { listItems: itemsFor(data, []).map((item) => ({ listItemViewModel: {
      title: { content: item.textContent }, rendererContext: rendererContext(item.command) } })) } } } } } } } };
  const menuButton = element({ click() { popup.opened = true; if (rebinds) popup.bound = 'TARGET'; } });
  const rows = [];
  const document = element({
    readyState: 'complete', head: element(), body: element(),
    getElementById: () => null,
    createElement: () => { const el = element(); created.push(el); return el; },
    dispatchEvent() {},
    querySelector: (sel) => (sel === 'ytd-popup-container' ? popup : null),
    querySelectorAll: (sel) => {
      if (sel === 'ytd-playlist-video-renderer') return rows;
      if (sel.endsWith('tp-yt-iron-dropdown')) return [popup];
      return /item/.test(sel) ? items() : [];
    },
  });
  const load = (file) => vm.runInNewContext(readFileSync(join(ROOT, file), 'utf8'), {
    document, window: element(), location: new URL(url), URL, URLSearchParams,
    MutationObserver: class { observe() {} }, KeyboardEvent: class {},
    getComputedStyle: () => ({ position: 'static' }), clearTimeout,
    setTimeout: (fn) => setImmediate(fn), console: { log() {}, warn() {}, error() {} },
  });
  const settle = async () => { for (let i = 0; i < 100; i++) await new Promise(setImmediate); };
  const toast = () => created.find((el) => /失敗/.test(el.textContent ?? ''))?.textContent;
  return { pressed, created, popup, menuButton, rows, document, load, settle, toast };
}

const legacyItem = (text, command, press) =>
  element({ textContent: text, data: { serviceEndpoint: command }, click: press });
// 実際の新型メニューと同じく、保存の項目だけは画面側に命令を持たない
const modernItem = (text, command, press) => element({
  tagName: 'BUTTON', textContent: text, click: press, command,
  parentElement: element(command.playlistEditEndpoint ? {} : { data: { rendererContext: rendererContext(command) } }),
});

const menu = (make, entries) => (id, pressed) => entries.map(([name, text, command]) =>
  make(text, command(id), () => pressed.push(`${name}:${id}`)));

const watchLaterMenu = menu(legacyItem, [
  ['queue', 'キューに追加', queueCommand], ['remove', '[後で見る]から削除', removeCommand]]);

async function pressRowButton(label, rebinds) {
  const p = page({ url: 'https://www.youtube.com/playlist?list=WL', itemsFor: watchLaterMenu, rebinds });
  p.rows.push(element({
    data: { videoId: 'TARGET', setVideoId: 'set-TARGET' },
    querySelector: (sel) => (sel.startsWith('ytd-menu-renderer #button') ? p.menuButton : null),
  }));
  p.load('youtube-watch-later-buttons.user.js');
  p.created.find((el) => el.textContent === label).fire('click');
  await p.settle();
  return p;
}

async function clickThumbnail(clientX, make, rebinds, data) {
  const p = page({ url: 'https://www.youtube.com/', rebinds, data, itemsFor: menu(make, [
    ['queue', 'キューに追加', queueCommand], ['save', '[後で見る] に保存', saveCommand]]) });
  const container = element({ querySelector: () => p.menuButton });
  const link = element({
    href: 'https://www.youtube.com/watch?v=TARGET',
    getBoundingClientRect: () => ({ left: 0, width: 100 }),
    closest: (sel) => {
      if (sel === 'a' || sel === 'a.yt-lockup-view-model__content-image') return link;
      return sel === 'yt-lockup-view-model' ? container : null;
    },
  });
  p.load('youtube-thumbnail-quick-add.user.js');
  p.document.fire('click', { target: link, clientX });
  await p.settle();
  return p;
}

const cases = [
  ['watch later: queue', 'queue', (rebinds) => pressRowButton('キューに追加', rebinds)],
  ['watch later: remove', 'remove', (rebinds) => pressRowButton('削除', rebinds)],
  ['thumbnail: save (modern menu)', 'save', (rebinds) => clickThumbnail(10, modernItem, rebinds)],
  ['thumbnail: queue (modern menu)', 'queue', (rebinds) => clickThumbnail(90, modernItem, rebinds)],
  ['thumbnail: save (legacy menu)', 'save', (rebinds) => clickThumbnail(10, legacyItem, rebinds)],
  ['thumbnail: queue (legacy menu)', 'queue', (rebinds) => clickThumbnail(90, legacyItem, rebinds)],
];

for (const [name, action, run] of cases) {
  test(`${name}: presses the item bound to the target video`, async () => {
    const p = await run(true);
    assert.deepEqual(p.pressed, [`${action}:TARGET`]);
    assert.equal(p.toast(), undefined);
  });

  test(`${name}: presses nothing and reports failure while the menu is stale`, async () => {
    const p = await run(false);
    assert.deepEqual(p.pressed, []);
    assert.match(p.toast(), /menu-not-matched/);
    assert.equal(p.popup.opened, false);
  });
}

test('thumbnail: save (modern menu): presses nothing while only the menu data is stale', async () => {
  const p = await clickThumbnail(10, modernItem, true, 'OLD');
  assert.deepEqual(p.pressed, []);
  assert.match(p.toast(), /menu-not-matched/);
});
