// ==UserScript==
// @name         YouTube Thumbnail Quick Add
// @namespace    http://tampermonkey.net/
// @version      2.4
// @description  サムネイル左半分クリックで「後で見る」、右半分で「キューに追加」
// @match        https://www.youtube.com/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/youtube-thumbnail-quick-add.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/youtube-thumbnail-quick-add.user.js
// ==/UserScript==

(function () {
  'use strict';

  const LOG = '[YT-ThumbQ]';
  const PROCESSED = 'data-thumbq';
  const TOAST_ID = 'thumbq-toast';

  const EXCLUDED_PATHS = ['/feed/history', '/playlist?list=WL'];

  function isExcluded() {
    const path = location.pathname + location.search;
    return EXCLUDED_PATHS.some((p) => path.startsWith(p));
  }

  // --- スタイル ---
  const style = document.createElement('style');
  style.textContent = `
    .thumbq-overlay {
      position: absolute;
      top: 0;
      bottom: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transition: opacity 0.15s;
      pointer-events: none;
      z-index: 500;
      font-family: 'Roboto', 'Noto Sans JP', sans-serif;
      font-size: 12px;
      font-weight: 600;
      color: #fff;
      text-shadow: 0 1px 3px rgba(0,0,0,0.8);
    }
    .thumbq-overlay-left {
      left: 0;
      width: 50%;
      background: rgba(62, 166, 255, 0.25);
      border-right: 1px solid rgba(255,255,255,0.2);
    }
    .thumbq-overlay-right {
      left: 50%;
      width: 50%;
      background: rgba(255, 152, 0, 0.25);
    }
    /* ホバーで表示 - 各種サムネイルコンテナに対応 */
    ytd-thumbnail:hover .thumbq-overlay,
    yt-thumbnail:hover .thumbq-overlay,
    a.yt-lockup-view-model__content-image:hover .thumbq-overlay,
    a.ytLockupViewModelContentImage:hover .thumbq-overlay,
    [class*="thumbnail"]:hover .thumbq-overlay {
      opacity: 1;
    }
  `;
  document.head.appendChild(style);

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // --- サムネイルのリンク要素を特定 ---
  function findThumbnailLink(target) {
    // クリックされた要素からサムネイルリンクを探す
    // 1) 従来型: ytd-thumbnail 内の a#thumbnail
    const ytdThumb = target.closest('ytd-thumbnail');
    if (ytdThumb) {
      return ytdThumb.querySelector('a#thumbnail') || ytdThumb.querySelector('a');
    }
    // 2) 新型ホーム: yt-lockup-view-model の画像リンク
    const lockupLink = target.closest('a.yt-lockup-view-model__content-image');
    if (lockupLink) return lockupLink;
    // 3) yt-thumbnail 内のリンク
    const ytThumb = target.closest('yt-thumbnail');
    if (ytThumb) {
      return ytThumb.querySelector('a') || ytThumb;
    }
    // 4) サムネイルっぽいリンク（href に /watch を含む画像リンク）
    const link = target.closest('a[href*="/watch"]');
    if (link && link.querySelector('img, yt-image, yt-img-shadow')) {
      return link;
    }
    return null;
  }

  function videoIdOf(thumbLink) {
    const href = thumbLink.closest('a')?.href;
    if (!href) return null;
    const url = new URL(href);
    return url.searchParams.get('v') || url.pathname.match(/^\/shorts\/([^/]+)/)?.[1] || null;
  }

  // --- 動画コンテナとメニューを探す ---
  function findContainerAndMenu(thumbLink) {
    // 上方向にコンテナを探す
    const containers = [
      'ytd-rich-item-renderer',
      'ytd-video-renderer',
      'ytd-compact-video-renderer',
      'ytd-grid-video-renderer',
      'ytd-reel-item-renderer',
      'yt-lockup-view-model',
      'ytd-rich-grid-media',
    ];

    let container = null;
    for (const sel of containers) {
      container = thumbLink.closest(sel);
      if (container) break;
    }

    if (!container) {
      // フォールバック: 一番近い大きなコンテナ
      container = thumbLink.closest('[class*="renderer"], [class*="lockup"]');
    }

    if (!container) {
      console.warn(LOG, 'コンテナが見つかりません');
      return null;
    }

    // メニューボタンを探す
    const menuBtn =
      container.querySelector('ytd-menu-renderer #button button') ||
      container.querySelector('ytd-menu-renderer #button') ||
      container.querySelector('ytd-menu-renderer yt-icon-button button') ||
      container.querySelector('ytd-menu-renderer yt-icon-button') ||
      container.querySelector('ytd-menu-renderer button') ||
      container.querySelector('button[aria-label*="操作"]') ||
      container.querySelector('button[aria-label*="Action"]') ||
      container.querySelector('yt-button-shape button');

    if (!menuBtn) {
      console.warn(LOG, 'メニューボタンが見つかりません。コンテナ:', container.tagName, container.className);
      return null;
    }

    return { container, menuBtn };
  }

  function showToast(message) {
    document.getElementById(TOAST_ID)?.remove();
    const toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed; top: 80px; right: 24px; z-index: 9999;
      background: rgba(0,0,0,0.9); color: #fff;
      padding: 12px 24px; border-radius: 8px;
      font-size: 14px; font-family: Roboto, Arial, sans-serif;
      pointer-events: none;
    `;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 4000);
  }

  const addsToQueue = (videoId) => (command) =>
    !!videoId && !!command.signalServiceEndpoint?.actions?.some(({ addToPlaylistCommand: add }) =>
      add?.listType === 'PLAYLIST_EDIT_LIST_TYPE_QUEUE' && add.videoId === videoId);

  const addsToWatchLater = (videoId) => (command) => {
    const edit = command.playlistEditEndpoint;
    return !!videoId && edit?.playlistId === 'WL' && !!edit.actions?.some((a) =>
      a.action === 'ACTION_ADD_VIDEO' && a.addedVideoId === videoId);
  };

  // --- メニュー項目が実行する命令を取り出す ---
  function commandOf(item) {
    if (item.data?.serviceEndpoint) return item.data.serviceEndpoint;
    // 新型は項目自身ではなく、項目を包む要素が命令を持つ
    for (let el = item; el && el.tagName !== 'YTD-POPUP-CONTAINER'; el = el.parentElement) {
      const command = el.data?.rendererContext?.commandContext?.onTap?.innertubeCommand;
      if (command) return command;
    }
    return {};
  }

  const MODERN_ITEM = 'ytd-popup-container yt-list-view-model [role="menuitem"]';

  const visibleItems = (selector) => Array.from(document.querySelectorAll(selector))
    .filter((el) => el.getClientRects().length > 0);

  const findItem = (isTarget) =>
    visibleItems(`ytd-popup-container ytd-menu-service-item-renderer, ${MODERN_ITEM}`)
      .find((el) => isTarget(commandOf(el)));

  // 新型の「[後で見る] に保存」だけは、画面の項目から命令を取り出せない。
  // メニューの元データには命令があるが、画面の項目より先に次の動画へ切り替わるため、
  // 元データの一致だけで押すと前の動画を保存しうる。同じメニューのキュー項目で画面側も照合する
  function findModernSaveItem(videoId) {
    const items = visibleItems(MODERN_ITEM);
    if (!items.some((el) => addsToQueue(videoId)(commandOf(el)))) return undefined;

    const entries = document.querySelector('ytd-popup-container')
      ?.polymerController?.popups_?.['yt-sheet-view-model']
      ?.openPopupAction?.popup?.sheetViewModel?.content?.listViewModel?.listItems ?? [];
    if (entries.length !== items.length) return undefined;

    return items.find((el, i) => {
      const entry = entries[i].listItemViewModel;
      const command = entry?.rendererContext?.commandContext?.onTap?.innertubeCommand;
      return !!command && addsToWatchLater(videoId)(command)
        && entry.title?.content?.trim() === el.textContent.trim();
    });
  }

  const findQueueItem = (videoId) => findItem(addsToQueue(videoId));
  const findSaveItem = (videoId) =>
    findItem(addsToWatchLater(videoId)) ?? findModernSaveItem(videoId);

  function closeMenu() {
    document.querySelectorAll('ytd-popup-container tp-yt-iron-dropdown').forEach((d) => {
      if (d.opened) d.close();
    });
  }

  // --- メニューを開いて該当項目をクリック ---
  // 戻り値: null = 成功 / 文字列 = 失敗理由
  async function clickMenuItem(menuBtn, findTarget) {
    menuBtn.click();

    // ポップアップは全動画で1個を使い回し、閉じた後も前の動画の項目が残る。
    // 文言や開閉状態では区別できないので、項目が実行する命令の ID が対象と一致するまで待つ
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      const item = findTarget();
      if (item) {
        item.click();
        return null;
      }
    }

    closeMenu();
    return 'menu-not-matched';
  }

  // --- オーバーレイを追加 ---
  function addOverlay(el) {
    if (el.hasAttribute(PROCESSED)) return;
    el.setAttribute(PROCESSED, '1');

    const computed = getComputedStyle(el);
    if (computed.position === 'static') {
      el.style.position = 'relative';
    }

    const overlayLeft = document.createElement('div');
    overlayLeft.className = 'thumbq-overlay thumbq-overlay-left';
    overlayLeft.textContent = '後で見る';

    const overlayRight = document.createElement('div');
    overlayRight.className = 'thumbq-overlay thumbq-overlay-right';
    overlayRight.textContent = 'キュー';

    el.appendChild(overlayLeft);
    el.appendChild(overlayRight);
  }

  function processOverlays() {
    if (isExcluded()) return;
    // 従来型
    document.querySelectorAll(`ytd-thumbnail:not([${PROCESSED}])`).forEach((t) => {
      const link = t.querySelector('a#thumbnail') || t.querySelector('a');
      if (link) addOverlay(link);
      addOverlay(t);
    });
    // 新型ホーム
    document.querySelectorAll(
      `:is(a.yt-lockup-view-model__content-image, a.ytLockupViewModelContentImage):not([${PROCESSED}])`
    ).forEach(addOverlay);
    // yt-thumbnail
    document.querySelectorAll(`yt-thumbnail:not([${PROCESSED}])`).forEach((t) => {
      const link = t.querySelector('a');
      if (link) addOverlay(link);
      addOverlay(t);
    });
  }

  // --- 処理中フラグ ---
  let processing = false;

  // --- document レベルでクリックをキャプチャ ---
  document.addEventListener('click', async function (e) {
    if (isExcluded()) return;
    if (processing) {
      // 処理中の追加クリックをブロック
      const thumbLink = findThumbnailLink(e.target);
      if (thumbLink) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }

    const thumbLink = findThumbnailLink(e.target);
    if (!thumbLink) return; // サムネイル以外のクリックはスルー

    const videoId = videoIdOf(thumbLink);
    if (!videoId) return; // 再生リストなど、動画を特定できないものは通常遷移させる

    const result = findContainerAndMenu(thumbLink);
    if (!result) return; // メニューが見つからない場合はスルー（通常遷移させる）

    // サムネイルクリックをブロック
    e.preventDefault();
    e.stopImmediatePropagation();

    // 左右判定
    const rect = thumbLink.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const isLeft = clickX < rect.width / 2;

    processing = true;
    const action = isLeft ? '後で見るに追加' : 'キューに追加';

    try {
      const findTarget = () => (isLeft ? findSaveItem(videoId) : findQueueItem(videoId));
      const reason = await clickMenuItem(result.menuBtn, findTarget);
      if (reason) {
        console.warn(LOG, action, '失敗', reason, videoId);
        showToast(`「${action}」に失敗しました (${reason})`);
      }
    } finally {
      processing = false;
    }
  }, true); // capture phase — YouTubeのハンドラより先に発火

  // --- オーバーレイの定期追加 ---
  const observer = new MutationObserver(() => processOverlays());

  function init() {
    processOverlays();
    observer.observe(document.body, { childList: true, subtree: true });
  }

  window.addEventListener('yt-navigate-finish', () => {
    setTimeout(processOverlays, 500);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
