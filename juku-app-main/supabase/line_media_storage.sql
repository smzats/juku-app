-- Phase 3: LINE配信用画像の Storage バケット。
-- Supabase SQL エディタで確認してから実行する。アプリからは自動実行しない。
-- 既存の students / teachers / 学習記録 / LINEテーブル / 既存RLS関数は変更しない。
-- LINE Messaging API は認証なしで HTTPS 画像を取得するため、バケットは公開読み取りにする。
-- ファイル名は UUID とし、クライアントからの直接アップロード・一覧取得は許可しない。

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'line-media',
  'line-media',
  true,
  2097152,
  array['image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- storage.objects は RLS 有効。anon / authenticated 向けの INSERT / UPDATE / DELETE / 一覧ポリシーは作らない。
-- 保存は service_role のサーバー API だけが行う。公開バケットの SELECT は LINE サーバー取得用。

commit;
