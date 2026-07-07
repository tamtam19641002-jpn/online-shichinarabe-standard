# オンライン七並べ Standard

無料のNode.js対応Webサービスへ公開するための、標準トランプ版です。

- 標準デザインのトランプ52枚、裏面、JOKER 2枚を同梱
- スキャン画像・絵師カード・クレジット画面を含みません
- WebSocketによる複数ルーム対戦
- 1ルーム最大4人。空席はNPCで補充
- スマホ表示対応

## ローカル起動

```powershell
npm install
npm start
```

ブラウザで `http://localhost:3000` を開きます。

## 公開

このフォルダーだけを別のGitリポジトリとしてアップロードし、Node.js対応サービスへ接続します。

- Build Command: `npm install`
- Start Command: `npm start`
- Health Check: `/`

`PORT` は公開サービスから渡された値を自動使用します。
