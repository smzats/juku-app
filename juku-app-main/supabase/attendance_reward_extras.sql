-- 商品マスタの商品コード・写真、交換申請の商品コード控え。
-- レビュー・手動実行用。アプリからも自動実行しない。Supabase へは直接実行しない。
-- 既存の request_reward_redemption RPC 本体は変更しない。
-- item_code_snapshot は申請作成後にサーバーAPI（service_role）が補完する。

begin;

alter table public.reward_items
  add column if not exists item_code text;

alter table public.reward_items
  add column if not exists image_url text;

comment on column public.reward_items.item_code is
  '任意の商品コード。空でなければ一意。例: G-001';
comment on column public.reward_items.image_url is
  '任意の商品写真公開URL。アップロードは管理者API（service_role）のみ。';

create unique index if not exists reward_items_item_code_uidx
  on public.reward_items (item_code)
  where item_code is not null and btrim(item_code) <> '';

alter table public.reward_redemptions
  add column if not exists item_code_snapshot text;

comment on column public.reward_redemptions.item_code_snapshot is
  '申請時の商品コード控え。未設定の既存行はアプリが reward_items.item_code をフォールバック参照する。';

insert into storage.buckets (id, name, public)
values ('reward-images', 'reward-images', true)
on conflict (id) do nothing;

-- 公開読み取りのみ。anon / authenticated の書き込み・削除ポリシーは作らない。
drop policy if exists reward_images_public_read on storage.objects;
create policy reward_images_public_read
on storage.objects
for select
to anon, authenticated
using (bucket_id = 'reward-images');

commit;
