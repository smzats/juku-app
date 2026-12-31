-- Phase 1: 公式LINE連携の土台。
-- Supabase SQL エディタで確認してから実行する。アプリからは自動実行しない。
-- 既存の students / teachers / student_exam_plans / 学習記録テーブル / 既存RLS関数は変更しない。
-- 電話番号・メール・住所・ふりがなは保存しない。

begin;

create table if not exists public.line_contacts (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null unique,
  display_name text,
  picture_url text,
  admin_label text,
  contact_type text not null default 'external' check (contact_type in ('external', 'linked')),
  is_blocked boolean not null default false,
  followed_at timestamptz,
  unfollowed_at timestamptz,
  last_message_at timestamptz,
  unread_count integer not null default 0 check (unread_count >= 0),
  branch_hint text,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.line_student_links (
  id uuid primary key default gen_random_uuid(),
  line_contact_id uuid not null references public.line_contacts(id) on delete cascade,
  student_id text not null references public.students(id) on delete cascade,
  relation_type text not null check (relation_type in ('student', 'guardian')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (line_contact_id, student_id)
);

create table if not exists public.line_messages (
  id uuid primary key default gen_random_uuid(),
  line_contact_id uuid not null references public.line_contacts(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound')),
  sender_teacher_id text,
  message_type text not null check (message_type in ('text', 'image', 'other')),
  body text,
  media_path text,
  line_message_id text unique,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.line_broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text,
  body text,
  media_path text,
  target_filter jsonb,
  recipient_count integer not null default 0 check (recipient_count >= 0),
  sent_by_teacher_id text,
  status text not null default 'draft' check (status in ('draft', 'sent', 'failed')),
  archived_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.line_broadcast_recipients (
  broadcast_id uuid not null references public.line_broadcasts(id) on delete cascade,
  line_contact_id uuid not null references public.line_contacts(id) on delete cascade,
  primary key (broadcast_id, line_contact_id)
);

create table if not exists public.line_link_attempts (
  line_user_id text primary key,
  fail_count integer not null default 0 check (fail_count >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists line_student_links_student_id_idx
  on public.line_student_links (student_id);

create index if not exists line_messages_contact_created_idx
  on public.line_messages (line_contact_id, created_at desc);

create index if not exists line_broadcast_recipients_contact_idx
  on public.line_broadcast_recipients (line_contact_id);

create or replace function public.line_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists line_contacts_touch_updated_at on public.line_contacts;
create trigger line_contacts_touch_updated_at
before update on public.line_contacts
for each row execute function public.line_touch_updated_at();

drop trigger if exists line_link_attempts_touch_updated_at on public.line_link_attempts;
create trigger line_link_attempts_touch_updated_at
before update on public.line_link_attempts
for each row execute function public.line_touch_updated_at();

alter table public.line_contacts enable row level security;
alter table public.line_student_links enable row level security;
alter table public.line_messages enable row level security;
alter table public.line_broadcasts enable row level security;
alter table public.line_broadcast_recipients enable row level security;
alter table public.line_link_attempts enable row level security;

revoke all on table public.line_contacts from public, anon, authenticated;
revoke all on table public.line_student_links from public, anon, authenticated;
revoke all on table public.line_messages from public, anon, authenticated;
revoke all on table public.line_broadcasts from public, anon, authenticated;
revoke all on table public.line_broadcast_recipients from public, anon, authenticated;
revoke all on table public.line_link_attempts from public, anon, authenticated;

grant all on table public.line_contacts to service_role;
grant all on table public.line_student_links to service_role;
grant all on table public.line_messages to service_role;
grant all on table public.line_broadcasts to service_role;
grant all on table public.line_broadcast_recipients to service_role;
grant all on table public.line_link_attempts to service_role;

-- クライアントからの直接参照・書込は拒否する。サーバーは service_role 経由で操作する。

commit;
