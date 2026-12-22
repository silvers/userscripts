// ==UserScript==
// @name         TVer Deadline in Tab Title
// @namespace    http://tampermonkey.net/
// @version      1.2
// @description  TVerのエピソードページで配信終了日をタブタイトルの先頭に出し、ページ内の「配信終了まで1週間以上」も実際の日時に書き換える
// @match        https://tver.jp/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/tver-deadline-in-tab-title.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/tver-deadline-in-tab-title.user.js
// ==/UserScript==

(function () {
  'use strict';

  const LOG_PREFIX = '[TVer-Deadline]';
  const API_BASE = 'https://contents-api.tver.jp/contents/api/v2/episodes/';
  const RENDER_DEBOUNCE_MS = 200;

  const endAtCache = new Map();

  function currentEpisodeId() {
    const match = location.pathname.match(/^\/episodes\/([^/?#]+)/);
    return match ? match[1] : null;
  }

  function fetchEndAt(episodeId) {
    if (!endAtCache.has(episodeId)) {
      const promise = fetch(API_BASE + episodeId, {
        headers: { 'x-tver-platform-type': 'web' },
      })
        .then((res) => {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then((json) => {
          const endAt = json && json.episode && json.episode.end_at;
          return endAt ? new Date(endAt) : null;
        })
        .catch((err) => {
          console.warn(LOG_PREFIX, 'failed to fetch', episodeId, err);
          // 失敗も結果としてキャッシュする。DOM 監視から何度も render されるので、
          // 再試行させるとエラー時に TVer を叩き続けることになる
          return null;
        });
      endAtCache.set(episodeId, promise);
    }
    return endAtCache.get(episodeId);
  }

  // end_at は UTC で返るので、閲覧端末のタイムゾーンに関係なく JST で見せる
  function jstParts(date) {
    const parts = new Intl.DateTimeFormat('ja-JP', {
      timeZone: 'Asia/Tokyo',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    return parts.reduce((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});
  }

  function titlePrefix(date) {
    const p = jstParts(date);
    return `${p.month}/${p.day} `;
  }

  function badgeLabel(date) {
    const p = jstParts(date);
    return `${p.month}月${p.day}日(${p.weekday})${p.hour}:${p.minute} 終了予定`;
  }

  function badgeElement() {
    const byClass = document.querySelector('[class*="EpisodeDescription_endAtLabel"]');
    if (byClass) return byClass;
    // CSS Modules のハッシュ付きクラス名はビルドごとに変わるので、文言からも探す。
    // エピソードカード内の同じ表示を拾わないようリンクの外に限定する
    return (
      [...document.querySelectorAll('div, span')].find(
        (el) =>
          el.children.length === 0 &&
          /配信終了まで|終了予定/.test(el.textContent) &&
          !el.closest('a[href*="/episodes/"]')
      ) || null
    );
  }

  let currentPrefix = '';
  let appliedPrefix = '';
  let renderToken = 0;

  // 番組名自体が "11/1 " で始まることもあるので、パターンではなく自分が付けた文字列と照合する
  function stripPrefix(title) {
    return appliedPrefix && title.startsWith(appliedPrefix)
      ? title.slice(appliedPrefix.length)
      : title;
  }

  function applyTitle() {
    if (!currentPrefix) return;
    const next = currentPrefix + stripPrefix(document.title);
    if (document.title !== next) {
      document.title = next;
      appliedPrefix = currentPrefix;
    }
  }

  async function render() {
    const episodeId = currentEpisodeId();
    if (!episodeId) {
      currentPrefix = '';
      return;
    }

    const token = ++renderToken;
    const endAt = await fetchEndAt(episodeId);
    if (token !== renderToken || !endAt) return;

    currentPrefix = titlePrefix(endAt);
    applyTitle();

    const badge = badgeElement();
    if (badge) {
      const label = badgeLabel(endAt);
      if (badge.textContent !== label) badge.textContent = label;
    }
  }

  function debounce(fn, ms) {
    let timer = null;
    return function () {
      clearTimeout(timer);
      timer = setTimeout(fn, ms);
    };
  }

  const scheduleRender = debounce(render, RENDER_DEBOUNCE_MS);

  let lastPath = location.pathname;
  function onLocationChange() {
    if (location.pathname === lastPath) return;
    lastPath = location.pathname;
    // 遷移先がエピソードページとは限らないので、前の期限はここで必ず剥がす
    currentPrefix = '';
    document.title = stripPrefix(document.title);
    appliedPrefix = '';
    render();
  }

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function () {
      const result = original.apply(this, arguments);
      onLocationChange();
      return result;
    };
  }
  window.addEventListener('popstate', onLocationChange);

  new MutationObserver(applyTitle).observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  new MutationObserver(scheduleRender).observe(document.body, {
    childList: true,
    subtree: true,
  });

  render();
})();
