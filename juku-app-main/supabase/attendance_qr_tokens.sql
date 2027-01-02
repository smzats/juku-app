-- 生徒固定QRトークン。レビュー・手動実行用。Supabase へは直接実行しない。
-- 既存テーブル（students / teachers / LINE系）および attendance_pwa_schema.sql の
-- 作成済みテーブル構造は変更しない。本ファイルは新規1テーブルだけを追加する。
--
-- qr_token はアプリ側で ylog_qr_ + 32桁hex を発行し、生徒ごとに固定する。
-- 物理削除ではなく students.is_pending_delete を前提とするため、
-- student_id は students(id) への ON DELETE CASCADE とする。

begin;

create table if not exists public.student_qr_tokens (
  student_id text primary key references public.students(id) on delete cascade,
  qr_token text not null unique,
  created_at timestamptz not null default now(),
  constraint student_qr_tokens_token_not_blank_chk
    check (length(trim(qr_token)) > 0)
);

comment on table public.student_qr_tokens is
  '生徒の受付用固定QRトークン。1生徒1行。推測できないランダム文字列を保存する。';
comment on column public.student_qr_tokens.qr_token is
  '受付タブレットが読み取る固定トークン。例: ylog_qr_ + 32桁hex。';

alter table public.student_qr_tokens enable row level security;

revoke all on table public.student_qr_tokens from public, anon, authenticated;
grant all on table public.student_qr_tokens to service_role;

commit;
