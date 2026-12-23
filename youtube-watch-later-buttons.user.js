// ==UserScript==
// @name         YouTube Watch Later Quick Actions
// @namespace    http://tampermonkey.net/
// @version      1.3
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
  const TOAST_ID = 'wl-quick-action-toast';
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

  const removesFromWatchLater = (setVideoId) => (command) => {
    const edit = command.playlistEditEndpoint;
    return !!setVideoId && edit?.playlistId === 'WL' && !!edit.actions?.some((a) =>
      a.action === 'ACTION_REMOVE_VIDEO' && a.setVideoId === setVideoId);
  };

  function findMenuItem(isTarget) {
    return Array.from(
      document.querySelectorAll('ytd-popup-container ytd-menu-service-item-renderer')
    ).find((el) => el.getClientRects().length > 0 && isTarget(el.data?.serviceEndpoint ?? {}));
  }

  function closeMenu() {
    document.querySelectorAll('ytd-popup-container tp-yt-iron-dropdown').forEach((d) => {
      if (d.opened) d.close();
    });
  }

  // 戻り値: null = 成功 / 文字列 = 失敗理由
  async function clickMenuItem(renderer, isTarget) {
    const menuBtn =
      renderer.querySelector('ytd-menu-renderer #button') ||
      renderer.querySelector('ytd-menu-renderer yt-icon-button button') ||
      renderer.querySelector('ytd-menu-renderer yt-icon-button') ||
      renderer.querySelector('ytd-menu-renderer button');
    if (!menuBtn) return 'no-menu-button';

    menuBtn.click();

    // ポップアップは全動画で1個を使い回し、閉じた後も前の動画の項目が残る。
    // 文言や開閉状態では区別できないので、項目が実行する命令の ID が対象と一致するまで待つ
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      const item = findMenuItem(isTarget);
      if (item) {
        item.click();
        return null;
      }
    }

    closeMenu();
    return 'menu-not-matched';
  }

  function reportFailure(action, reason) {
    console.warn(LOG_PREFIX, action, '失敗', reason);
    showToast(`「${action}」に失敗しました (${reason})`);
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
      const reason = await clickMenuItem(renderer, addsToQueue(renderer.data?.videoId));
      queueBtn.textContent = reason ? 'キューに追加' : '追加済み';
      if (reason) {
        queueBtn.disabled = false;
        reportFailure('キューに追加', reason);
      }
    });

    const deleteBtn = document.createElement('button');
    deleteBtn.className = `${BUTTON_CLASS} wl-delete-btn`;
    deleteBtn.textContent = '削除';
    deleteBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteBtn.disabled = true;
      deleteBtn.textContent = '...';
      const reason = await clickMenuItem(
        renderer,
        removesFromWatchLater(renderer.data?.setVideoId)
      );
      if (reason) {
        deleteBtn.textContent = '削除';
        deleteBtn.disabled = false;
        reportFailure('削除', reason);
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
