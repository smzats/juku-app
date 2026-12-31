# 公式LINE連携 実機接続チェックリスト

秘密鍵の値は書かない。変数名と手順だけを確認する。

## 環境変数

- `LINE_CHANNEL_SECRET`：Messaging API Webhook の署名検証
- `LINE_CHANNEL_ACCESS_TOKEN`：長期チャネルアクセストークン
- `NEXT_PUBLIC_LINE_LIFF_ID`：LIFF アプリ ID
- `LINE_LOGIN_CHANNEL_ID`：LIFF ID トークン検証用の LINEログイン チャネル ID
- `CRON_SECRET`：古いログ削除 API を定期実行するときの Bearer トークン。未設定なら定期実行は通らない

既存の Supabase 変数（`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`）も必要。

## LINE Developers

1. 同じプロバイダーの下に Messaging API チャネルと LINEログイン チャネルを置く。
2. LIFF の Scope に `openid` を含める。エンドポイントは `https://<本番ドメイン>/line/link`。
3. Messaging API の Webhook URL は `https://<本番ドメイン>/api/line/webhook`。Webhook の利用をオンにする。
4. 応答モードは Bot にする。自動応答メッセージが Webhook と二重に返さないよう、あいさつ等の自動応答は必要最小限にする。
5. リッチメニューに「マイ受験カレンダー」を置き、リンク先は LIFF の URL にする。

## Supabase

1. `supabase/line_messaging_schema.sql` を確認してから実行する。
2. `supabase/line_media_storage.sql` を確認してから実行し、バケット `line-media` ができることを確認する。
3. アプリから SQL やバケット作成は自動実行しない。

## 定期削除（任意）

リポジトリに `vercel.json` は無い。本番 Cron は自動では有効にしない。使う場合の例:

```json
{
  "crons": [
    {
      "path": "/api/line/cleanup",
      "schedule": "0 18 * * *"
    }
  ]
}
```

Vercel Cron は GET で呼び、`Authorization: Bearer <CRON_SECRET>` を付ける。`CRON_SECRET` が空だとこの経路は拒否される。GET も POST も、`dryRun: false` を明示したときだけ削除する。上の設定例はドライランのままなので、実削除する場合はパスを `/api/line/cleanup?dryRun=false` にする。本番 Cron は自動では有効にしない。

## スマホ1台の初回疎通

1. 公式アカウントを友だち追加する。
2. リッチメニューから LIFF を開き、独自IDとパスワードで生徒本人として連携する。
3. 「ご兄弟を追加で連携する」から、保護者区分でもう1人を連携する。
4. 受験カレンダーを開き、保護者操作中の表示と入力・編集ができることを確認する。
5. 管理画面の1:1チャットで送受信する。
6. 自分宛のテスト一斉配信を、画像ありで1通送る。
7. 管理者の「保管・整理」から退避ログをダウンロードし、管理者PCの暗号化フォルダへ移す。
