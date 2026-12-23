// ==UserScript==
// @name         Calil List Pagination Expander V2
// @namespace    http://tampermonkey.net/
// @version      2.0
// @description  カーリルの読みたい本リストのページャーを拡張（待機処理・構造判定追加版）
// @author       Gemini
// @match        https://calil.jp/list/*
// @grant        none
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/calil-list-pagination.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/calil-list-pagination.user.js
// ==/UserScript==

(function() {
    'use strict';

    console.log("Calil Expander: Script Started");

    // 要素が出現するのを待つ関数
    function waitForElement(selector, callback) {
        const element = document.querySelector(selector);
        if (element) {
            callback(element);
            return;
        }

        const observer = new MutationObserver((mutations, obs) => {
            const element = document.querySelector(selector);
            if (element) {
                obs.disconnect();
                callback(element);
            }
        });

        observer.observe(document.body, { childList: true, subtree: true });
    }

    // メイン処理
    waitForElement('.pagination', (container) => {
        console.log("Calil Expander: Pagination found", container);

        // 1. 最大ページ数の取得
        const textContent = container.innerText;
        const numbers = textContent.match(/\d+/g);
        if (!numbers) return;
        const maxPage = Math.max(...numbers.map(Number));
        console.log("Calil Expander: Max page is", maxPage);

        if (maxPage <= 1) return;

        // 2. 現在のページの取得
        const urlParams = new URLSearchParams(window.location.search);
        const currentPage = parseInt(urlParams.get('page')) || 1;

        // 3. コンテナのスタイル調整（折り返し表示）
        container.style.display = 'flex';
        container.style.flexWrap = 'wrap';
        container.style.height = 'auto';
        container.style.gap = '2px'; // リンク間の隙間

        // 4. HTML構造の判定 (ul/li型か、div/a型か)
        const hasUl = container.querySelector('ul') !== null;
        let listContainer = hasUl ? container.querySelector('ul') : container;

        if (hasUl) {
            listContainer.style.display = 'flex';
            listContainer.style.flexWrap = 'wrap';
        }

        // 5. 再生成
        let newHtml = '';
        for (let i = 1; i <= maxPage; i++) {
            // URL生成
            const nextParams = new URLSearchParams(window.location.search);
            nextParams.set('page', i);
            const href = '?' + nextParams.toString();

            // スタイルとクラスの決定
            // アクティブな要素には .active クラスを付与（サイトのCSSに依存）
            const isActive = (i === currentPage);
            const activeClass = isActive ? 'active' : '';
            const activeStyle = isActive ? 'font-weight:bold; background-color:#337ab7; color:white; border-color:#337ab7;' : '';

            // リンクパーツの生成
            // 元が ul > li 構造の場合
            if (hasUl) {
                newHtml += `
                    <li class="${activeClass}" style="margin: 2px;">
                        <a href="${href}" style="${isActive ? activeStyle : ''}">${i}</a>
                    </li>`;
            }
            // 元が div > a 構造の場合
            else {
                // アクティブ時は spanタグにするサイトもあるが、安全のため a または span + style で統一
                if (isActive) {
                    newHtml += `<span class="${activeClass}" style="padding: 6px 12px; border:1px solid #ddd; ${activeStyle}">${i}</span>`;
                } else {
                    newHtml += `<a href="${href}" style="padding: 6px 12px; border:1px solid #ddd; margin-left:-1px; text-decoration:none; color:#337ab7; background:#fff;">${i}</a>`;
                }
            }
        }

        listContainer.innerHTML = newHtml;
    });

})();