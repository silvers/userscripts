// ==UserScript==
// @name         YouTube Watch Later Quick Actions
// @namespace    http://tampermonkey.net/
// @version      1.2
// @description  後で見るページに「キューに追加」「削除」ボタンを追加
// @match        https://www.youtube.com/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/youtube-watch-later-buttons.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/youtube-watch-later-buttons.user.js
// ==/UserScript==

(function () {
  'use strict';

  const BUTTON_CLASS = 'wl-quick-action-btn';
  const LOG_PREFIX = '[WL-Quick]';

  const style = document.createElement('style');
  style.textContent = `
    .wl-quick-action-container {
      display: flex;
      gap: 6px;
      align-items: center;
      margin-right: 8px;
      flex-shrink: 0;
    }
    .${BUTTON_CLASS} {
      border: none;
      border-radius: 18px;
      padding: 6px 14px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      font-family: 'Roboto', 'Noto Sans JP', sans-serif;
      transition: opacity 0.15s;
      line-height: 1.4;
    }
    .${BUTTON_CLASS}:hover {
      opacity: 0.85;
    }
    .${BUTTON_CLASS}:active {
      opacity: 0.7;
    }
    .${BUTTON_CLASS}.wl-queue-btn {
      background: #3ea6ff;
      color: #0d0d0d;
    }
    .${BUTTON_CLASS}.wl-delete-btn {
      background: #ff4e45;
      color: #fff;
    }
    .${BUTTON_CLASS}:disabled {
      opacity: 0.4;
      cursor: default;
    }
  `;
  document.head.appendChild(style);

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // ポップアップコンテナ内のメニューアイテムを取得
  function getPopupMenuItems() {
    const popup = document.querySelector('ytd-popup-container');
    if (!popup) return [];

    // 表示中のドロップダウン内のメニューアイテムを全て取得
    const items = popup.querySelectorAll(
      'ytd-menu-service-item-renderer, ytd-menu-navigation-item-renderer'
    );
    // 表示されているもののみ返す
    return Array.from(items).filter((el) => {
      const dropdown = el.closest('tp-yt-iron-dropdown');
      if (dropdown && dropdown.style.display === 'none') return false;
      return el.offsetParent !== null;
    });
  }

  // メニューを開いて指定のテキストを含むアイテムをクリックする
  async function clickMenuItem(renderer, matchTexts) {
    // メニューボタンを探す（複数のセレクタを試行）
    const menuBtn =
      renderer.querySelector('ytd-menu-renderer #button') ||
      renderer.querySelector('ytd-menu-renderer yt-icon-button button') ||
      renderer.querySelector('ytd-menu-renderer yt-icon-button') ||
      renderer.querySelector('ytd-menu-renderer button');

    if (!menuBtn) {
      console.warn(LOG_PREFIX, 'メニューボタンが見つかりません');
      return false;
    }

    // メニューを開く
    menuBtn.click();

    // ポップアップのメニューアイテムが出現するまで待つ
    let menuItems = [];
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      menuItems = getPopupMenuItems();
      if (menuItems.length > 0) break;
    }

    if (menuItems.length === 0) {
      console.warn(LOG_PREFIX, 'メニューアイテムが見つかりません');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return false;
    }

    console.log(
      LOG_PREFIX,
      'メニューアイテム:',
      menuItems.map((el) => el.textContent.trim())
    );

    // テキストマッチでクリック
    for (const item of menuItems) {
      const text = item.textContent.trim();
      for (const match of matchTexts) {
        if (text.includes(match)) {
          console.log(LOG_PREFIX, 'クリック:', text);
          item.click();
          return true;
        }
      }
    }

    // 見つからなかった場合はEscでメニューを閉じる
    console.warn(LOG_PREFIX, '一致するメニュー項目なし。候補:', matchTexts);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return false;
  }

  function addButtons(renderer) {
    if (renderer.querySelector(`.${BUTTON_CLASS}`)) return;

    const container = document.createElement('div');
    container.className = 'wl-quick-action-container';

    const queueBtn = document.createElement('button');
    queueBtn.className = `${BUTTON_CLASS} wl-queue-btn`;
    queueBtn.textContent = 'キューに追加';
    queueBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      queueBtn.disabled = true;
      queueBtn.textContent = '...';
      const ok = await clickMenuItem(renderer, ['キューに追加', 'Add to queue']);
      queueBtn.textContent = ok ? '追加済み' : 'キューに追加';
      if (!ok) queueBtn.disabled = false;
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.className = `${BUTTON_CLASS} wl-delete-btn`;
    deleteBtn.textContent = '削除';
    deleteBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteBtn.disabled = true;
      deleteBtn.textContent = '...';
      const ok = await clickMenuItem(renderer, [
        '[後で見る]から削除',
        'Remove from Watch later',
      ]);
      if (!ok) {
        deleteBtn.textContent = '削除';
        deleteBtn.disabled = false;
      }
    });

    container.appendChild(queueBtn);
    container.appendChild(deleteBtn);

    const menuRenderer = renderer.querySelector('ytd-menu-renderer');
    if (menuRenderer) {
      menuRenderer.parentNode.insertBefore(container, menuRenderer);
    } else {
      renderer.appendChild(container);
    }
  }

  function processAll() {
    const renderers = document.querySelectorAll('ytd-playlist-video-renderer');
    renderers.forEach(addButtons);
  }

  let debounceTimer = null;
  const observer = new MutationObserver(() => {
    if (!isWatchLater()) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(processAll, 200);
  });

  function isWatchLater() {
    return (
      location.pathname === '/playlist' &&
      new URLSearchParams(location.search).get('list') === 'WL'
    );
  }

  function init() {
    processAll();
  }

  observer.observe(document.body, { childList: true, subtree: true });

  window.addEventListener('yt-navigate-finish', () => {
    if (isWatchLater()) {
      setTimeout(init, 500);
    }
  });

  if (isWatchLater()) init();
})();
