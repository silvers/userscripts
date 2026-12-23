# userscripts

自分用の userscript 置き場。Tampermonkey が、このリポジトリの main から自動で更新を取り込む。

<!-- scripts:start -->
| スクリプト | 内容 | |
|---|---|---|
| [Calil List Pagination Expander V2](calil-list-pagination.user.js) | カーリルの読みたい本リストのページャーを拡張（待機処理・構造判定追加版） | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/calil-list-pagination.user.js) |
| [Claude 中継ページを自動で閉じる](claude-redirect-autoclose.user.js) | Notion の「Claude で開く」から開いた中継ページ（silvers.github.io/claude）を、Claude アプリに切り替わったら閉じる | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/claude-redirect-autoclose.user.js) |
| [Better TVer Favs](tver-better-favs.user.js) | TVer のお気に入りで、再生したことのあるエピソードを非表示にする | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/tver-better-favs.user.js) |
| [TVer Deadline in Tab Title](tver-deadline-in-tab-title.user.js) | TVerのエピソードページで配信終了日をタブタイトルの先頭に出し、ページ内の「配信終了まで1週間以上」も実際の日時に書き換える | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/tver-deadline-in-tab-title.user.js) |
| [YouTube Queue Cleaner](youtube-queue-cleaner.user.js) | キューから「再生済み」「重複」を削除する。キューパネルのヘッダーに「整理」ボタンを追加 | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/youtube-queue-cleaner.user.js) |
| [YouTube Thumbnail Quick Add](youtube-thumbnail-quick-add.user.js) | サムネイル左半分クリックで「後で見る」、右半分で「キューに追加」 | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/youtube-thumbnail-quick-add.user.js) |
| [YouTube Watch Later Quick Actions](youtube-watch-later-buttons.user.js) | 後で見るページに「キューに追加」「削除」ボタンを追加 | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/youtube-watch-later-buttons.user.js) |
| [YouTube Watch Two-Pane Layout](youtube-watch-two-pane-layout.user.js) | 視聴ページを左右独立スクロールの2ペインにする。左：プレーヤー＋概要＋関連動画グリッド（縦積みカード）、右：キュー＋チャット＋コメント。シアター/全画面時は干渉しない。 | [インストール](https://raw.githubusercontent.com/silvers/userscripts/main/youtube-watch-two-pane-layout.user.js) |
<!-- scripts:end -->

サイト側の変更で動かなくなることがある。YouTube や TVer の公式とは関係ない。

## 新しいマシンに入れる

1. ブラウザに [Tampermonkey](https://www.tampermonkey.net/) を入れる。
2. 拡張機能の管理画面で Tampermonkey の詳細を開き、「ユーザー スクリプトを許可する」をオンにする。項目が無ければデベロッパーモードをオンにする（ [公式の説明](https://www.tampermonkey.net/faq.php?locale=en&q=Q209) ）。
3. 上の表の「インストール」を開き、Tampermonkey の画面で「インストール」を押す。使うスクリプトの数だけ繰り返す。

同じスクリプトを手で貼り付けて入れてあった場合は、`@name` と `@namespace` が同じなので上書きになる。

Tampermonkey の画面でコードを編集すると、そのスクリプトの自動更新が止まる。直すときは必ずこのリポジトリ側を直す。

## スクリプトを直す

```bash
node scripts/release.mjs
node --test
```

`release.mjs` は、`origin/main` から変わったスクリプトの `@version` を上げ、更新用の URL と上の表を書き直す。何度実行しても、版は1回分しか上がらない。大きく上げたいときは `@version` を手で書き換えておけば、その値が残る。

コミットして main に push すると、各マシンの Tampermonkey が次の確認で更新する。間隔の初期値は1日で、設定の「ユーザー スクリプトの更新」から変えられる。すぐに反映したいときは、Tampermonkey のアイコンを押して「ユーザー スクリプトの更新を確認」を選ぶ。GitHub 側に5分のキャッシュがあるので、push の直後だと古い版が返ることがある。

## なぜ `@require` で本体を読み込まないのか

Tampermonkey は 4.16 から、`@require` の中身をスクリプト自体が更新されたときしか取り直さない（ [更新履歴](https://www.tampermonkey.net/changelog.php?more=true) ）。本体だけ直しても反映されず、結局は読み込む側の `@version` も上げることになる。それなら1ファイルを丸ごと更新するほうが、仕組みが単純で確実だ。
