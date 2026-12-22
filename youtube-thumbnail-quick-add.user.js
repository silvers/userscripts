// ==UserScript==
// @name         YouTube Thumbnail Quick Add
// @namespace    http://tampermonkey.net/
// @version      2.2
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

  // --- ポップアップメニュー内のアイテムを取得 ---
  function getPopupMenuItems() {
    const popup = document.querySelector('ytd-popup-container');
    if (!popup) return [];

    // 従来型 + 新型(yt-list-item-view-model) + 最新型(yt-list-view-model 内の button[role="menuitem"])
    const items = popup.querySelectorAll(
      'ytd-menu-service-item-renderer, ytd-menu-navigation-item-renderer, yt-list-item-view-model[role="menuitem"], yt-list-view-model [role="menuitem"]'
    );
    return Array.from(items).filter((el) => {
      const dropdown = el.closest('tp-yt-iron-dropdown');
      if (dropdown && dropdown.style.display === 'none') return false;
      if (dropdown && dropdown.getAttribute('aria-hidden') === 'true') return false;
      return true;
    });
  }

  // --- メニューを開いて該当項目をクリック ---
  async function clickMenuItem(menuBtn, matchTexts) {
    menuBtn.click();

    let menuItems = [];
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      menuItems = getPopupMenuItems();
      if (menuItems.length > 0) break;
    }

    if (menuItems.length === 0) {
      console.warn(LOG, 'メニューアイテムが見つかりません');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return false;
    }

    // 空白を正規化して比較
    const normalize = (s) => s.replace(/\s+/g, '');
    for (const item of menuItems) {
      const text = normalize(item.textContent);
      for (const match of matchTexts) {
        if (text.includes(normalize(match))) {
          console.log(LOG, 'クリック:', item.textContent.trim());
          item.click();
          return true;
        }
      }
    }

    console.warn(LOG, '一致なし:', matchTexts);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return false;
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
    document.querySelectorAll(`a.yt-lockup-view-model__content-image:not([${PROCESSED}])`).forEach(addOverlay);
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
    console.log(LOG, isLeft ? '後で見る' : 'キュー', '実行開始');

    try {
      if (isLeft) {
        await clickMenuItem(result.menuBtn, [
          '[後で見る]に保存',
          '後で見るに保存',
          '後で見るに追加',
          '[後で見る]に追加',
          'Save to Watch later',
          'Add to Watch later',
        ]);
      } else {
        await clickMenuItem(result.menuBtn, [
          'キューに追加',
          'Add to queue',
        ]);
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
