// ==UserScript==
// @name         Claude 中継ページを自動で閉じる
// @namespace    https://silvers.github.io/
// @version      1.1
// @description  Notion の「Claude で開く」から開いた中継ページ（silvers.github.io/claude）を、Claude アプリに切り替わったら閉じる
// @match        https://silvers.github.io/claude/*
// @grant        window.close
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/claude-redirect-autoclose.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/claude-redirect-autoclose.user.js
// ==/UserScript==

(function () {
  'use strict';
  // ページ自身の window.close() はブラウザに止められるので、Tampermonkey の権限で閉じる。
  // 「Claude を開きますか？」の確認中に閉じるとアプリが開かないため、タブが裏に回るまで待つ
  const close = () => setTimeout(() => window.close(), 300);
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  window.addEventListener('blur', close);
})();
