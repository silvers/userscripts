// ==UserScript==
// @name         YouTube Queue Cleaner
// @namespace    http://tampermonkey.net/
// @version      8.6
// @description  キューから「再生済み」「重複」を削除する。キューパネルのヘッダーに「整理」ボタンを追加
// @author       silvers
// @match        https://www.youtube.com/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/youtube-queue-cleaner.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/youtube-queue-cleaner.user.js
// ==/UserScript==

(function () {
  'use strict';

  const BTN_ID = 'yt-queue-cleaner-btn';
  const TOAST_ID = 'yt-queue-cleaner-toast';
  const PLAYED_THRESHOLD = 95; // 視聴率(%)がこれ以上なら再生済みとみなす
  const MENU_TIMEOUT = 3000;
  const REMOVE_TIMEOUT = 5000;
  const MAX_STEPS = 400; // 無限ループ防止

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // 固定の sleep で待つと、YouTube 側の非同期な再バインドが終わる前に次を触ってしまい
  // 「前の動画に紐づいたままのメニュー」をクリックする事故が起きる。状態が揃うまでポーリングする
  async function waitFor(fn, timeout) {
    const limit = Date.now() + timeout;
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() > limit) return null;
      await sleep(50);
    }
  }

  // --- トースト通知 ---
  function showToast(message) {
    document.getElementById(TOAST_ID)?.remove();
    const toast = document.createElement('div');
    toast.id = TOAST_ID;
    toast.textContent = message;
    toast.style.cssText = `
      position: fixed; top: 80px; right: 24px; z-index: 9999;
      background-color: rgba(0,0,0,0.9); color: #fff;
      padding: 12px 24px; border-radius: 8px;
      font-size: 14px; font-family: Roboto, Arial, sans-serif;
      box-shadow: 0 4px 12px rgba(0,0,0,0.5);
      opacity: 0; transition: opacity 0.3s ease-in-out; pointer-events: none;
    `;
    document.body.appendChild(toast);
    requestAnimationFrame(() => { toast.style.opacity = '1'; });
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  // --- キューの読み取り ---
  const queueItems = () =>
    Array.from(document.querySelectorAll(
      'ytd-playlist-panel-renderer#playlist ytd-playlist-panel-video-renderer'
    ));

  // 再生中の項目の a[href] は空になるため、DOM ではなく Polymer のデータから取る
  function videoIdOf(item) {
    if (item.data?.videoId) return item.data.videoId;
    const link = item.querySelector('a#thumbnail, a#wc-endpoint');
    return link ? new URLSearchParams(link.search).get('v') : null;
  }

  function watchedPercentOf(item) {
    const overlay = (item.data?.thumbnailOverlays || [])
      .find((o) => o.thumbnailOverlayResumePlaybackRenderer);
    if (overlay) return overlay.thumbnailOverlayResumePlaybackRenderer.percentDurationWatched || 0;
    // データに無い場合の保険。新旧どちらのプログレスバー実装でも拾えるようにしておく
    const el = item.querySelector(
      'ytd-thumbnail-overlay-resume-playback-renderer #progress,' +
      '.ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment'
    );
    return el && el.style.width ? parseFloat(el.style.width) || 0 : 0;
  }

  function currentIndex(items) {
    const marked = items.findIndex((i) => i.hasAttribute('selected') || i.data?.selected === true);
    if (marked >= 0) return marked;
    const playing = new URLSearchParams(location.search).get('v');
    return playing ? items.findIndex((i) => videoIdOf(i) === playing) : -1;
  }

  // --- 1件削除 ---
  function isRemoveEntry(renderer) {
    // ラベル文言は UI 言語でも YouTube 側の変更でも揺れる（「キューから削除」→「再生リストから削除」）。
    // 文字列ではなくエンドポイントで判定する
    return !!(renderer && renderer.serviceEndpoint && renderer.serviceEndpoint.playlistEditEndpoint);
  }

  function removeEntryOf(item) {
    const entries = (item.data?.menu?.menuRenderer?.items || []).map((e) => Object.values(e)[0]);
    return entries.find(isRemoveEntry) || null;
  }

  function setVideoIdOf(entry) {
    const actions = entry?.serviceEndpoint?.playlistEditEndpoint?.actions || [];
    return actions.find((a) => a.action === 'ACTION_REMOVE_VIDEO')?.setVideoId || null;
  }

  // element.click() では Polymer の tap ジェスチャが発火せずメニューが開かない。
  // pointerdown/pointerup を含む実際のポインタ操作を再現する必要がある
  function realClick(el) {
    const r = el.getBoundingClientRect();
    const base = {
      bubbles: true, cancelable: true, composed: true, view: window, button: 0,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
    };
    const pointer = { pointerId: 1, isPrimary: true, pointerType: 'mouse' };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...base, ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...base, buttons: 1 }));
    el.dispatchEvent(new PointerEvent('pointerup', { ...base, ...pointer, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('mouseup', { ...base, buttons: 0 }));
    el.dispatchEvent(new MouseEvent('click', { ...base, buttons: 0 }));
  }

  // 削除のたびに YouTube がキューを組み直す（別の動画を補充する）ことがある。
  // その最中に次の項目を触るとメニューが正しく開かないので、構成が落ち着くまで待つ
  async function settleQueue(timeout = 1500) {
    const signature = () => queueItems().map((x) => x.data?.playlistSetVideoId).join(',');
    const limit = Date.now() + timeout;
    let last = null;
    let stable = 0;
    while (Date.now() < limit) {
      const sig = signature();
      if (sig === last) {
        if (++stable >= 3) return;
      } else {
        last = sig;
        stable = 0;
      }
      await sleep(100);
    }
  }

  function closeMenu() {
    document.querySelector('ytd-popup-container tp-yt-iron-dropdown')?.close?.();
  }

  // 戻り値: null = 成功 / 文字列 = 失敗理由
  async function removeItem(item) {
    const entry = removeEntryOf(item);
    if (!entry) return 'no-menu-data';

    const setVideoId = setVideoIdOf(entry) || item.data?.playlistSetVideoId || null;
    const countKey = () =>
      setVideoId ? queueItems().filter((x) => x.data?.playlistSetVideoId === setVideoId).length : -1;
    const before = queueItems().length;
    const beforeKeyCount = countKey();

    const trigger = item.querySelector(
      'yt-icon-button.dropdown-trigger, button.dropdown-trigger'
    );
    if (!trigger) return 'no-trigger';

    item.scrollIntoView({ block: 'nearest' });
    realClick(trigger);

    // ポップアップは全項目で 1 個を使い回すので、開いた「つもり」で触ると前の項目の
    // メニューを押してしまう。ドロップダウンの開閉状態ではなく、行が持つ削除エンドポイントの
    // setVideoId がこの項目のものかで特定する（Polymer はデータをコピーして渡すため
    // オブジェクトの同一性では判定できない）
    const row = await waitFor(() => {
      if (!setVideoId) return null;
      for (const r of document.querySelectorAll('ytd-menu-service-item-renderer')) {
        if (r.data && setVideoIdOf(r.data) === setVideoId) return r;
      }
      return null;
    }, MENU_TIMEOUT);
    if (!row) { closeMenu(); return 'menu-not-bound'; }

    row.click();

    // Polymer は要素を使い回すので「element が DOM から消えたか」では判定できない。
    // 削除してもキューが別の動画で補充されて総数が変わらないことがあるため、
    // 総数の減少だけでなく「その setVideoId を持つ項目が減ったか」も見る
    const ok = await waitFor(() => {
      const items = queueItems();
      if (items.length < before) return true;
      return beforeKeyCount > 0 && countKey() < beforeKeyCount;
    }, REMOVE_TIMEOUT);
    if (!ok) { closeMenu(); return 'remove-not-confirmed'; }

    await settleQueue();
    return null;
  }

  // --- 整理本体 ---
  async function cleanupQueue() {
    if (queueItems().length === 0) {
      showToast('キューが見つかりません');
      return;
    }

    const seen = new Set();
    const seenSetIds = new Set();
    const failures = [];
    let dupes = 0;
    let played = 0;
    let i = 0;
    let steps = 0;

    // 削除のたびにリストが組み替わり要素も使い回されるので、
    // 最初に取った配列を持ち回さず毎回引き直す
    while (i < queueItems().length && steps++ < MAX_STEPS) {
      const items = queueItems();
      const current = currentIndex(items);
      const item = items[i];
      const videoId = videoIdOf(item);

      // 再生中の項目を消すと再生が飛ぶ。重複判定の基準としてだけ記録する
      if (i === current) {
        if (videoId) seen.add(videoId);
        i++;
        continue;
      }

      // 同じ setVideoId が複数行に現れることがある（実体は 1 エントリで描画だけが重複した状態）。
      // 削除しても消えないので、失敗を積み上げないよう 2 行目以降は触らない
      const setId = item.data?.playlistSetVideoId;
      if (setId && seenSetIds.has(setId)) { i++; continue; }
      if (setId) seenSetIds.add(setId);

      const isPlayed = watchedPercentOf(item) >= PLAYED_THRESHOLD;
      const isDupe = !isPlayed && videoId && seen.has(videoId);

      if (!isPlayed && !isDupe) {
        if (videoId) seen.add(videoId);
        i++;
        continue;
      }

      const reason = await removeItem(item);
      if (reason === null) {
        if (isPlayed) played++; else dupes++;
        // 削除できた場合は後続が繰り上がるので i は据え置き
      } else {
        failures.push(reason);
        console.warn('[QueueCleaner] 削除失敗', reason, videoId, item);
        if (videoId) seen.add(videoId);
        i++;
      }
    }

    const total = dupes + played;
    if (total === 0 && failures.length === 0) {
      showToast('削除対象はありませんでした');
      return;
    }
    // 失敗したときに何が起きたか分からないと直しようがないので理由まで出す
    const topReason = failures.length
      ? Object.entries(failures.reduce((a, r) => (a[r] = (a[r] || 0) + 1, a), {}))
          .sort((a, b) => b[1] - a[1])[0][0]
      : null;
    showToast(
      `整理完了: ${total}件削除 (重複:${dupes}, 済:${played})` +
      (failures.length ? ` / 失敗:${failures.length} (${topReason})` : '')
    );
  }

  // --- ボタン ---
  function createButton() {
    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.textContent = '整理';
    btn.style.cssText = `
      background: transparent; color: var(--yt-spec-text-secondary);
      border: none; padding: 0 8px; margin-right: 4px;
      font-size: 14px; font-weight: 500; cursor: pointer; white-space: nowrap;
      height: 36px; line-height: 36px; border-radius: 2px;
      display: inline-block; vertical-align: middle;
    `;
    btn.onmouseover = () => { btn.style.color = 'var(--yt-spec-text-primary)'; };
    btn.onmouseout = () => { btn.style.color = 'var(--yt-spec-text-secondary)'; };
    btn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '...';
      try {
        await cleanupQueue();
      } catch (err) {
        console.error('[QueueCleaner]', err);
        showToast('エラーが発生しました（コンソール参照）');
      } finally {
        btn.disabled = false;
        btn.textContent = '整理';
      }
    };
    return btn;
  }

  function injectButton() {
    const panel = document.querySelector('ytd-playlist-panel-renderer#playlist');
    if (!panel) return;
    if (panel.querySelector('#' + BTN_ID)) return;

    const actions = panel.querySelector('#playlist-actions');
    // #playlist-actions は start/end の 2 カラム構成なので、直下ではなく end 側に入れないと崩れる
    const target = actions?.querySelector('#end-actions') || actions;
    if (!target) return;

    target.insertBefore(createButton(), target.firstChild);
  }

  let scheduled = false;
  const scheduleInject = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; injectButton(); });
  };

  // YouTube は DOM 変更が非常に多いので、毎回の実行ではなくフレーム単位にまとめる
  new MutationObserver(scheduleInject).observe(document.body, { childList: true, subtree: true });
  document.addEventListener('yt-navigate-finish', scheduleInject);
  scheduleInject();
})();
