# userscripts

Tampermonkey 用の userscript。main に push した内容が、各マシンへ自動で配られる。使い方と更新の仕組みは README.md にある。

## 方針

- 1スクリプト1ファイルで完結させる。共通ライブラリや抽象化は不要。
- ファイル名は `<対象サイト>-<機能>.user.js` にし、名前だけで内容がわかるようにする。
- 既存のスクリプトは同じファイルを直す。別名のコピーを作ると、Tampermonkey に両方入って二重に動く。
- `@name` と `@namespace` は変えない。Tampermonkey がこの2つで同じスクリプトか判断するので、変えると別物として入る。
- 変更したら `node scripts/release.mjs` と `node --test` を実行してからコミットする。`@version` が上がっていないと、push しても更新されない。
- README の表と `@updateURL`・`@downloadURL` は `release.mjs` が書くので、手で直さない。
- メールアドレス、ホームのパス、アカウントの ID、トークンを書かない。
