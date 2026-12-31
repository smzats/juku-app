-- Step 3: student_exam_plans を Y-Log の students.id（text）に合わせる。
-- 既存の public.app_login_id() / app_is_staff() / app_is_student() は上書きしない。
-- 変更対象は public.student_exam_plans のみ。
-- students / teachers / 学習記録系テーブルと既存ポリシーには触れない。
-- Supabase SQL エディタで実行すること。

begin;

-- student_id 型変更の前に、このテーブルの既存ポリシーを外す。
drop policy if exists "Allow student manage own plans" on public.student_exam_plans;
drop policy if exists ylog_student_exam_plans_select on public.student_exam_plans;
drop policy if exists ylog_student_exam_plans_insert on public.student_exam_plans;
drop policy if exists ylog_student_exam_plans_update on public.student_exam_plans;
drop policy if exists ylog_student_exam_plans_delete on public.student_exam_plans;

alter table public.student_exam_plans
  add column if not exists priority integer not null default 1;

alter table public.student_exam_plans
  add column if not exists status text not null default '検討中';

alter table public.student_exam_plans
  add column if not exists is_verified_official boolean not null default false;

alter table public.student_exam_plans
  add column if not exists custom_dates jsonb not null default '{}'::jsonb;

alter table public.student_exam_plans
  add column if not exists student_memo text;

alter table public.student_exam_plans
  add column if not exists teacher_memo text;

alter table public.student_exam_plans
  add column if not exists created_at timestamptz not null default now();

alter table public.student_exam_plans
  add column if not exists updated_at timestamptz not null default now();

do $$
declare
  fk_name text;
begin
  for fk_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'student_exam_plans'
      and con.contype = 'f'
      and pg_get_constraintdef(con.oid) ilike '%student_id%'
  loop
    execute format('alter table public.student_exam_plans drop constraint if exists %I', fk_name);
  end loop;
end $$;

alter table public.student_exam_plans
  alter column student_id type text using student_id::text;

alter table public.student_exam_plans
  drop constraint if exists student_exam_plans_student_id_fkey;

alter table public.student_exam_plans
  add constraint student_exam_plans_student_id_fkey
  foreign key (student_id) references public.students(id);

create unique index if not exists student_exam_plans_student_exam_uidx
  on public.student_exam_plans (student_id, exam_id);

alter table public.student_exam_plans enable row level security;

create policy ylog_student_exam_plans_select on public.student_exam_plans
for select to authenticated
using (
  public.app_is_staff()
  or (public.app_is_student() and lower(student_id) = lower(public.app_login_id()))
);

create policy ylog_student_exam_plans_insert on public.student_exam_plans
for insert to authenticated
with check (
  public.app_is_staff()
  or (public.app_is_student() and lower(student_id) = lower(public.app_login_id()))
);

create policy ylog_student_exam_plans_update on public.student_exam_plans
for update to authenticated
using (
  public.app_is_staff()
  or (public.app_is_student() and lower(student_id) = lower(public.app_login_id()))
)
with check (
  public.app_is_staff()
  or (public.app_is_student() and lower(student_id) = lower(public.app_login_id()))
);

create policy ylog_student_exam_plans_delete on public.student_exam_plans
for delete to authenticated
using (
  public.app_is_staff()
  or (public.app_is_student() and lower(student_id) = lower(public.app_login_id()))
);

grant select, insert, update, delete on public.student_exam_plans to authenticated;
revoke insert, update, delete on public.student_exam_plans from anon;

commit;
