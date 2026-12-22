// ==UserScript==
// @name         YouTube Watch Two-Pane Layout
// @namespace    http://tampermonkey.net/
// @version      6.1
// @description  視聴ページを左右独立スクロールの2ペインにする。左：プレーヤー＋概要＋関連動画グリッド（縦積みカード）、右：キュー＋チャット＋コメント。シアター/全画面時は干渉しない。
// @author       silvers
// @match        https://www.youtube.com/*
// @grant        none
// @run-at       document-end
// @updateURL    https://raw.githubusercontent.com/silvers/userscripts/main/youtube-watch-two-pane-layout.user.js
// @downloadURL  https://raw.githubusercontent.com/silvers/userscripts/main/youtube-watch-two-pane-layout.user.js
// ==/UserScript==

(function () {
    'use strict';

    const CONFIG = {
        STYLE_ID: 'yt-two-pane-layout-v6',
        MASTHEAD_HEIGHT: '56px',
        SIDEBAR_WIDTH: '400px',
        // カードの最小幅。列数はこの値と画面幅から自動決定される（広い画面で4列、狭ければ2〜3列）
        CARD_MIN_WIDTH: '320px',
        GRID_GAP: '24px 16px',
        DEBOUNCE_MS: 200,
    };

    // 移動対象: [対象, 移動先, この要素の直後に挿入（任意）]
    const MOVES = [
        // コメント・プレイリスト（キュー）・ライブチャットは右ペインへ
        ['ytd-comments#comments', '#secondary-inner', null],
        ['ytd-playlist-panel-renderer#playlist', '#secondary-inner', null],
        ['ytd-live-chat-frame#chat', '#secondary-inner', null],
        // 関連動画は左ペインの動画情報直下へ
        ['#related', '#primary-inner > #below', 'ytd-watch-metadata'],
        ['ytd-watch-next-secondary-results-renderer', '#primary-inner > #below', 'ytd-watch-metadata'],
    ];

    // 通常モードのみ2ペイン化する（シアター/全画面では素のレイアウトに戻す）
    const NORMAL = 'ytd-watch-flexy:not([theater]):not([fullscreen])';

    const CSS = `
        /* ==========================================================
           全体レイアウト & 独立スクロール（通常モード限定）
           ========================================================== */

        ${NORMAL} #columns.ytd-watch-flexy {
            display: flex !important;
            height: calc(100vh - ${CONFIG.MASTHEAD_HEIGHT}) !important;
            overflow: hidden !important;
            padding: 0 16px !important;
            box-sizing: border-box !important;
            width: 100vw !important;
        }

        /* 左ペイン: プレーヤー + 概要欄 + 関連動画 */
        ${NORMAL} #primary.ytd-watch-flexy,
        ${NORMAL} #primary-inner {
            height: 100% !important;
            display: flex !important;
            flex-direction: column !important;
            flex: 1 1 auto !important;
            min-width: 0 !important;
            overflow: hidden !important;
        }

        /* 関連動画エリアだけ独立スクロール */
        ${NORMAL} #primary-inner > #below {
            flex: 1 1 auto !important;
            overflow-y: auto !important;
            overflow-x: hidden !important;
            scrollbar-gutter: stable !important;
            display: block !important;
            padding-bottom: 120px !important;
        }

        /* 右ペイン: キュー + チャット + コメント */
        ${NORMAL} #secondary.ytd-watch-flexy {
            height: 100% !important;
            flex: 0 0 ${CONFIG.SIDEBAR_WIDTH} !important;
            display: flex !important;
            flex-direction: column !important;
            overflow: hidden !important;
        }

        ${NORMAL} #secondary-inner {
            display: flex !important;
            flex-direction: column !important;
            height: 100% !important;
            overflow-y: auto !important;
        }

        /* ==========================================================
           関連動画グリッド
           ========================================================== */

        /* 移動してきた関連動画コンテナが元のサイドバー幅を引きずらないようにする */
        #below #related,
        #below ytd-watch-next-secondary-results-renderer,
        #below ytd-watch-next-secondary-results-renderer #items {
            width: 100% !important;
            max-width: 100% !important;
            min-width: 0 !important;
        }

        /* 概要欄の行は margin-right: -12px を持っていて横はみ出しの原因になる */
        #below ytd-watch-metadata #bottom-row {
            margin-right: 0 !important;
        }

        #below ytd-item-section-renderer #contents {
            display: grid !important;
            grid-template-columns: repeat(auto-fill, minmax(${CONFIG.CARD_MIN_WIDTH}, 1fr)) !important;
            gap: ${CONFIG.GRID_GAP} !important;
            width: 100% !important;
            padding-top: 20px !important;
        }

        #below ytd-item-section-renderer #contents > * {
            min-width: 0 !important;
            margin: 0 !important;
        }

        /* 読み込み中スピナー等は全幅で */
        #below ytd-item-section-renderer #contents > ytd-continuation-item-renderer {
            grid-column: 1 / -1 !important;
        }

        /* ----------------------------------------------------------
           カード内部を縦積みに（サムネ上・タイトル下）
           YouTubeはクラス命名が過渡期で、camelCase（新）とBEM（旧）が
           混在して配信されるため両方に対応する
           ---------------------------------------------------------- */

        /* 新UI (camelCase): 横並びレイアウトを解除 */
        #below .ytLockupViewModelHost {
            display: flex !important;
            flex-direction: column !important;
            width: 100% !important;
            max-width: none !important;
        }

        #below .ytLockupViewModelContentImage {
            display: block !important;
            box-sizing: border-box !important;
            width: 100% !important;
            max-width: none !important;
            height: auto !important;
            flex: none !important;
            padding: 0 !important;
            aspect-ratio: 16 / 9 !important;
        }

        #below .ytLockupViewModelMetadata {
            width: 100% !important;
            max-width: none !important;
            padding-left: 0 !important;
            margin: 8px 0 0 0 !important;
        }

        /* メニューボタン(⋮)は right: -10px でカード外にはみ出すので戻す */
        #below .ytLockupMetadataViewModelMenuButton {
            right: 0 !important;
        }

        #below .ytThumbnailViewModelImage,
        #below .ytThumbnailViewModelImage img {
            width: 100% !important;
            max-width: 100% !important;
        }

        /* 旧UI (BEM) */
        #below yt-lockup-view-model,
        #below .yt-lockup-view-model--horizontal {
            display: flex !important;
            flex-direction: column !important;
            width: 100% !important;
            max-width: none !important;
        }

        #below .yt-lockup-view-model__content-image {
            display: block !important;
            box-sizing: border-box !important;
            width: 100% !important;
            max-width: none !important;
            height: auto !important;
            flex: none !important;
            padding: 0 !important;
            aspect-ratio: 16 / 9 !important;
        }

        #below .yt-lockup-view-model__metadata {
            width: 100% !important;
            max-width: none !important;
            padding-left: 0 !important;
            margin: 8px 0 0 0 !important;
        }

        /* 旧UI (ytd-compact-video-renderer) */
        #below ytd-compact-video-renderer {
            width: 100% !important;
            max-width: none !important;
        }

        #below ytd-compact-video-renderer #dismissible {
            flex-direction: column !important;
        }

        #below ytd-compact-video-renderer ytd-thumbnail {
            width: 100% !important;
            max-width: none !important;
            min-width: 0 !important;
            margin: 0 0 8px 0 !important;
            aspect-ratio: 16 / 9 !important;
        }

        /* タイトルを大きく・2行まで */
        #below a.ytLockupMetadataViewModelTitle,
        #below .yt-lockup-metadata-view-model__title,
        #below #video-title {
            font-size: 1.4rem !important;
            line-height: 2rem !important;
            font-weight: 500 !important;
            display: -webkit-box !important;
            -webkit-line-clamp: 2 !important;
            -webkit-box-orient: vertical !important;
            white-space: normal !important;
            overflow: hidden !important;
        }

        /* ==========================================================
           右ペイン内のパーツ
           ========================================================== */

        ${NORMAL} #secondary-inner ytd-playlist-panel-renderer {
            flex: 0 0 auto !important;
            max-height: 50vh !important;
        }

        ${NORMAL} #secondary-inner ytd-live-chat-frame {
            flex: 0 0 auto !important;
        }

        /* スクロールバー装飾 */
        #secondary-inner::-webkit-scrollbar,
        #below::-webkit-scrollbar { width: 8px !important; }
        #secondary-inner::-webkit-scrollbar-thumb,
        #below::-webkit-scrollbar-thumb {
            background: rgba(128, 128, 128, 0.4) !important;
            border-radius: 4px !important;
        }
    `;

    const injectStyles = () => {
        if (document.getElementById(CONFIG.STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = CONFIG.STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);
    };

    const safelyMove = (targetSel, destSel, refSel) => {
        const target = document.querySelector(targetSel);
        const dest = document.querySelector(destSel);
        if (!target || !dest || dest.contains(target)) return;

        const ref = refSel && dest.querySelector(`:scope > ${refSel}`);
        if (ref) {
            ref.after(target);
        } else {
            dest.appendChild(target);
        }
    };

    const run = () => {
        injectStyles();
        if (location.pathname !== '/watch') return;
        for (const [targetSel, destSel, refSel] of MOVES) {
            safelyMove(targetSel, destSel, refSel);
        }
    };

    // DOM変異のたびに即実行せず、まとめて1回だけ実行する
    let timer = null;
    const scheduleRun = () => {
        if (timer !== null) return;
        timer = setTimeout(() => {
            timer = null;
            run();
        }, CONFIG.DEBOUNCE_MS);
    };

    new MutationObserver(scheduleRun).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('yt-navigate-finish', run);
    run();
})();
