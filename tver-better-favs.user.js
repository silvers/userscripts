// ==UserScript==
// @name         Better TVer Favs
// @namespace    http://tampermonkey.net/
// @version      0.2
// @description  TVer のお気に入りで、再生したことのあるエピソードを非表示にする
// @match        https://tver.jp/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=tver.jp
// @grant        none
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/tver-better-favs.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/tver-better-favs.user.js
// ==/UserScript==

(function () {
  'use strict';

  // @match を /mypage/fav に絞ると、サイト内の移動で開いたときに実行されない。
  // 続きはスクロールで読み込まれるので、要素を1回だけ書き換える方法では後の分が残る。
  // クラス名の末尾はサイトの更新で変わるため、前方だけで照合する。
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    [class*="FavoriteGroupRail_carouselItem__"]:has([class*="Thumbnail_progressBar__"]) {
      display: none !important;
    }
  `);
  document.adoptedStyleSheets.push(sheet);
})();
