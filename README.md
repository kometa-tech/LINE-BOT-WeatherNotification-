# 天気通知SlackBot（Google Apps Script）

livedoor天気互換APIで天気を取得し、**Slack** の「天気通知」チャンネルや **LINE** の指定ユーザー・グループに、今日の天気・週間天気を通知するGASです。

## 必要な準備

### 1. Slack Incoming Webhook（Slack を使う場合）

1. [Slack API](https://api.slack.com/apps) でアプリを作成（または既存アプリを利用）
2. **Incoming Webhooks** を有効化し、**Add New Webhook to Workspace** でワークスペースに追加
3. 投稿先チャンネルに **「天気通知」** を選択してWebhook URLを発行
4. 発行されたURL（`https://hooks.slack.com/services/...`）をコピー

### 2. LINE Messaging API（LINE を使う場合）

1. [LINE Developers](https://developers.line.biz/console/) でプロバイダーとチャネル（Messaging API）を作成
2. ボットを **友だち追加** する（ユーザーに送る場合）。グループに送る場合はボットを **グループに追加**
3. **Channel access token**（長期）を発行してコピー
4. **ユーザーID・グループID** を取得する（Webhookでメッセージや参加イベントを受け取り、`source.userId` または `source.groupId` で確認するか、[LINE Developers Console の Basic settings](https://developers.line.biz/console/) で自分のユーザーIDを確認可能）

### 3. GASのスクリプトプロパティ

GASエディタで **プロジェクトの設定** → **スクリプト プロパティ** に次を追加します。

| プロパティ | 値 | 必須 |
|-----------|-----|------|
| `SLACK_WEBHOOK_URL` | SlackのWebhook URL（Slackを使う場合） | Slack用 |
| `WEATHER_CITY_ID` | 天気を取得する都市ID（省略時は東京 130010） | — |
| `LINE_CHANNEL_ACCESS_TOKEN` | LINEのChannel access token（LINEを使う場合） | LINE用 |
| `LINE_TARGET_IDS` | 送信先のユーザーIDまたはグループID（複数はカンマ区切り） | LINE用 |

**LINEのユーザーID・グループIDの取得例**

- **ユーザーID**: ボットが友だちになったときのWebhookイベント（`follow`）の `source.userId`、または LINE Developers Console の Basic settings で確認できる場合があります。
- **グループID**: ボットがグループに追加されたときのWebhookイベント（`join`）の `source.groupId`。
- 複数送信する場合: `LINE_TARGET_IDS` に `U1234...,C5678...` のようにカンマ区切りで指定します。

**主な都市ID例（livedoor天気互換API）**

- 130010: 東京都 東京
- 270000: 大阪
- 260010: 京都
- 140010: 横浜
- その他: https://weather.tsukumijima.net/primary_area.xml で確認可能

## 使い方

### 今日の天気

1. `postWeatherToSlack` 関数を実行（手動またはトリガー）
2. Slackの「天気通知」チャンネルに、今日の天気が **見やすいブロック形式** で投稿されます（天気・最高/最低気温・降水確率）

### 週間の天気（Slack）

1. `postWeeklyWeatherToSlack` 関数を実行（手動またはトリガー）
2. 同じチャンネルに、APIで取得できる **週間（約3日分）の天気予報** がまとめて投稿されます

### LINE への通知

- **今日の天気**: `postWeatherToLine` を実行すると、`LINE_TARGET_IDS` に登録した **全ユーザー・グループ** に今日の天気を送信します。
- **週間の天気**: `postWeeklyWeatherToLine` を実行すると、同じ送信先に週間（約3日分）の天気を送信します。

### 定期実行（トリガー）

1. エディタで **トリガー**（時計アイコン）を開く
2. **トリガーを追加** で以下を設定：
   - **今日の天気（Slack）**: 関数 `postWeatherToSlack`、イベント「時間主導型」、例: 毎日朝7時
   - **週間の天気（Slack）**: 関数 `postWeeklyWeatherToSlack`、イベント「時間主導型」、例: 毎週日曜 20時
   - **今日の天気（LINE）**: 関数 `postWeatherToLine`、イベント「時間主導型」、例: 毎日朝7時
   - **週間の天気（LINE）**: 関数 `postWeeklyWeatherToLine`、イベント「時間主導型」、例: 毎週日曜 20時

## 使用API

- **天気**: [天気予報 API（livedoor 天気互換）](https://weather.tsukumijima.net/)（weather.tsukumijima.net）

## ファイル

- `コード.js` … メインのGASコード（今日の天気・週間天気の取得、Slack／LINE への通知、SlackはBlock Kitで整形）

---

## もっとよくするには（コードを変えずにできること）

### 運用・設定

- **トリガー時間を朝にしておく**  
  天気は出かける前に見たいので、「時間主導型」で毎日 **7時前後** に実行するのがおすすめです。
- **都市IDを確認する**  
  住んでいる地域に合わせて [primary_area.xml](https://weather.tsukumijima.net/primary_area.xml) で都市IDを探し、`WEATHER_CITY_ID` を設定すると、より自分に合った天気になります。
- **本番とテストでWebhookを分ける**  
  試す用のチャンネル（例：`#天気通知-test`）用のWebhookと、本番の「天気通知」用のWebhookを別々に作り、プロパティを切り替えると安全に試せます。

### Slack側

- **チャンネルの説明を書く**  
  「天気通知」チャンネルの説明に「毎朝の天気予報（GAS）」などと書いておくと、あとから見た人にも分かりやすいです。
- **最初の投稿をピン留めする**  
  「このチャンネルは毎日○時に天気が投稿されます」といった説明を1件ピン留めしておくと便利です。

### トラブル時

- **実行ログを確認する**  
  GASエディタで **実行数** や **ログ** を開き、失敗している場合はエラーメッセージを確認します。API障害やWebhook URLの typo で止まることが多いです。
- **APIの状態を確認する**  
  投稿されない日は [天気予報 API（livedoor 天気互換）](https://weather.tsukumijima.net/) のサイトや提供元の情報を確認すると原因を切り分けしやすいです。

### 開発・管理

- **clasp でバージョン管理する**  
  `.clasp.json` がある場合は、`clasp push` / `clasp pull` でスクリプトをローカルと同期し、Git で履歴を残しておくと安心です。
- **プロパティはコードに書かない**  
  Webhook URL や都市IDは必ず **スクリプト プロパティ** で管理し、コードやGitには含めないようにすると安全です（READMEの手順どおりでOKです）。
