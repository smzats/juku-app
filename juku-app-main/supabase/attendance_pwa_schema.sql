-- 出退PWA / 保護者分離 / ポイント台帳 / 商品交換 / Web Push の新規スキーマ案。
-- レビュー用。Supabase へは実行しない。アプリからも自動実行しない。
-- 既存の students / teachers / student_exam_plans / 学習記録テーブル /
-- line_contacts / line_student_links / 既存RLS関数は変更しない。
-- 本ファイルは新規テーブル・新規ビュー・新規関数の追加だけを行う。
--
-- 実スキーマ合わせ:
--   public.students.id                 text  （独自ID。例: 画面上の生徒ID）
--   public.students.branch_id          text  （校舎）
--   public.students.grade              text  （学年）
--   public.teachers.id                 text
--   public.line_contacts.id            uuid
--   public.line_student_links.student_id        text references students(id)
--   public.line_student_links.line_contact_id   uuid references line_contacts(id)
--   public.line_student_links.relation_type     'student' | 'guardian'
--   unique (line_contact_id, student_id)  … 1つのLINEにきょうだい複数紐づけ可
--
-- 保護者コード採番（アプリ側。本SQLは保存先だけ用意する）:
--   形式は <代表生徒ID>p<連番> 例: exs002p1 / exs002p2
--   代表生徒IDは、その LINE 連絡先が初めて保護者連携した students.id
--   同一 line_contact_id には guardian_accounts を1行だけ作り、再連携で再採番しない
--   2人目以降の保護者LINEは、同じ代表生徒IDの次番号を振る
--   きょうだいの閲覧対象は既存 line_student_links
--     （同一 line_contact_id かつ relation_type = 'guardian'）から解決する
--   既存 line_student_links は変更しない
--
-- 商品交換:
--   生徒本人のみ。申請した瞬間（requested）から生徒・教師ともにキャンセル不可。
--   取消・自動返還なし（例外は手動 adjustment +pt と教師メモで対応）。
--
-- 退塾・削除予定:
--   students.is_pending_delete の生徒は保護者ビュー・出退・商品交換から除外する。
--
-- ON DELETE 方針:
--   出退ログ・ポイント台帳・交換履歴の student_id は RESTRICT。
--   生徒の物理削除で履歴が連鎖削除されない。履歴がある生徒の物理削除は止まる。
--   通常運用の退塾は既存どおり is_pending_delete を使う前提。
--   LINE連携解除（line_student_links の削除）では新規テーブルは消えない。
--   line_contacts 削除時のみ guardian_accounts 以下の認証・Push行を CASCADE する。

begin;

-- ---------------------------------------------------------------------------
-- 補助関数（新規）
-- ---------------------------------------------------------------------------

create or replace function public.attendance_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.attendance_event_date_jst(p_ts timestamptz default now())
returns date
language sql
stable
as $$
  select (p_ts at time zone 'Asia/Tokyo')::date;
$$;

-- ---------------------------------------------------------------------------
-- 1. 保護者認証
-- ---------------------------------------------------------------------------

create table if not exists public.guardian_accounts (
  id uuid primary key default gen_random_uuid(),
  guardian_code text not null unique,
  line_contact_id uuid not null unique references public.line_contacts(id) on delete cascade,
  primary_student_id text not null references public.students(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guardian_accounts_code_not_blank_chk
    check (length(trim(guardian_code)) > 0)
);

comment on table public.guardian_accounts is
  '保護者専用アカウント。guardian_code は代表生徒ID + p + 連番。同一LINEの再連携では行を増やさない。';
comment on column public.guardian_accounts.primary_student_id is
  '初回保護者連携時の代表生徒ID。きょうだい追加後もコードは維持する。物理削除は RESTRICT。';
comment on column public.guardian_accounts.line_contact_id is
  '既存 line_contacts.id。閲覧できる生徒は line_student_links の guardian 行から解決する。';

create table if not exists public.guardian_login_codes (
  id uuid primary key default gen_random_uuid(),
  guardian_account_id uuid not null references public.guardian_accounts(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  invalidated_at timestamptz,
  created_at timestamptz not null default now(),
  constraint guardian_login_codes_expiry_chk
    check (expires_at > created_at)
);

comment on table public.guardian_login_codes is
  'PWA初回ログイン用6桁コード。平文は保存せず code_hash のみ。有効期限10分・1回限り・連続5回失敗で invalidated_at を入れる。';

create index if not exists guardian_login_codes_account_created_idx
  on public.guardian_login_codes (guardian_account_id, created_at desc);

create index if not exists guardian_login_codes_account_expires_idx
  on public.guardian_login_codes (guardian_account_id, expires_at desc);

create table if not exists public.guardian_sessions (
  id uuid primary key default gen_random_uuid(),
  guardian_account_id uuid not null references public.guardian_accounts(id) on delete cascade,
  token_hash text not null unique,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz
);

comment on table public.guardian_sessions is
  'ホーム画面PWA用セッション。token_hash のみ保存し、revoked_at で端末単位に失効できる。既存の Supabase Auth（生徒JWT）は流用しない。';

create index if not exists guardian_sessions_account_idx
  on public.guardian_sessions (guardian_account_id, created_at desc);

-- きょうだいを含む保護者の閲覧対象。既存 line_student_links は読むだけ。
create or replace view public.guardian_linked_students as
select
  ga.id as guardian_account_id,
  ga.guardian_code,
  ga.line_contact_id,
  lsl.student_id,
  s.name as student_name,
  s.grade,
  s.branch_id
from public.guardian_accounts ga
join public.line_student_links lsl
  on lsl.line_contact_id = ga.line_contact_id
 and lsl.relation_type = 'guardian'
join public.students s
  on s.id = lsl.student_id
where s.is_pending_delete is not true;

comment on view public.guardian_linked_students is
  '保護者が見てよい生徒一覧。学習ログは含めない。is_pending_delete の生徒は除外する。';

-- ---------------------------------------------------------------------------
-- 2. 受付端末・出退ログ
-- ---------------------------------------------------------------------------

create table if not exists public.kiosk_devices (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null,
  device_name text not null,
  token_hash text not null unique,
  is_active boolean not null default true,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.kiosk_devices is
  '校舎別の受付タブレット。平文トークンは保存せず token_hash で端末認証する。branch_id は students.branch_id と同じ text。';

create index if not exists kiosk_devices_branch_idx
  on public.kiosk_devices (branch_id, is_active);

create table if not exists public.student_attendance_logs (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.students(id) on delete restrict,
  branch_id text not null,
  event_type text not null check (event_type in ('in', 'out')),
  event_date_jst date not null,
  source text not null check (source in ('qr', 'manual')),
  kiosk_device_id uuid references public.kiosk_devices(id) on delete set null,
  staff_id text references public.teachers(id) on delete set null,
  scanned_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

comment on table public.student_attendance_logs is
  '出退ログ。3分以内の再スキャン無視と、日本時間の日付変更で入室からリセットする判定はアプリ側。event_date_jst は Asia/Tokyo の日付。is_pending_delete の生徒はアプリ側で打刻拒否する。student_id は RESTRICT。';
comment on column public.student_attendance_logs.staff_id is
  '手動救済の代理打刻スタッフ。QR打刻では null。';

create index if not exists student_attendance_logs_student_scanned_idx
  on public.student_attendance_logs (student_id, scanned_at desc);

create index if not exists student_attendance_logs_student_date_idx
  on public.student_attendance_logs (student_id, event_date_jst, scanned_at);

create index if not exists student_attendance_logs_branch_date_idx
  on public.student_attendance_logs (branch_id, event_date_jst, scanned_at desc);

-- ---------------------------------------------------------------------------
-- 3. ポイント台帳・CSV一括取り込み
-- ---------------------------------------------------------------------------

create table if not exists public.point_import_batches (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  imported_by text not null references public.teachers(id) on delete restrict,
  row_count integer not null default 0 check (row_count >= 0),
  total_delta integer not null default 0,
  created_at timestamptz not null default now()
);

comment on table public.point_import_batches is
  '教師画面のポイントCSV一括取り込み履歴。正負の delta に対応する。';

create table if not exists public.point_ledger (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.students(id) on delete restrict,
  delta integer not null check (delta <> 0),
  category text not null check (category in (
    'attendance',
    'course',
    'referral',
    'bonus',
    'adjustment',
    'redemption'
  )),
  title text not null,
  event_date_jst date,
  reference_key text unique,
  import_batch_id uuid references public.point_import_batches(id) on delete set null,
  created_by text,
  note text,
  created_at timestamptz not null default now()
);

comment on table public.point_ledger is
  '交換可能ポイントの追記専用台帳。残高は SUM(delta)。行の更新・削除で残高を直さない。取消・自動返還なし（例外は手動 adjustment +pt と教師メモで対応）。';
comment on column public.point_ledger.reference_key is
  '重複防止キー。UNIQUE かつ NULL は複数可。出席は att:<student_id>:<YYYY-MM-DD> で1日1回 +2pt。CSVは csv:<batch安定キー>:<行キー>。交換は redeem:<redemption_id>。';
comment on column public.point_ledger.category is
  'attendance / course / referral / bonus / adjustment / redemption。手動補正は adjustment。';

create index if not exists point_ledger_student_created_idx
  on public.point_ledger (student_id, created_at desc);

create index if not exists point_ledger_student_category_idx
  on public.point_ledger (student_id, category);

create index if not exists point_ledger_import_batch_idx
  on public.point_ledger (import_batch_id);

create or replace view public.student_point_balances as
select
  s.id as student_id,
  coalesce(sum(pl.delta), 0)::integer as balance
from public.students s
left join public.point_ledger pl
  on pl.student_id = s.id
where s.is_pending_delete is not true
group by s.id;

comment on view public.student_point_balances is
  '生徒別の交換可能ポイント残高。保護者APIは balance の数値だけを返す。is_pending_delete の生徒は除外する。';

-- ---------------------------------------------------------------------------
-- 4. 商品交換（生徒本人のみ）
-- 取消・自動返還なし（例外は手動 adjustment +pt と教師メモで対応）。
-- ---------------------------------------------------------------------------

create table if not exists public.reward_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  cost_points integer not null check (cost_points > 0),
  display_order integer not null default 0,
  is_open boolean not null default true,
  stock_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.reward_items is
  '交換商品マスタ。生徒本人だけが参照・申請する。保護者APIからは返さない。';

create index if not exists reward_items_open_order_idx
  on public.reward_items (is_open, display_order, name);

create table if not exists public.reward_redemptions (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.students(id) on delete restrict,
  reward_item_id uuid not null references public.reward_items(id) on delete restrict,
  item_name_snapshot text not null,
  cost_points_snapshot integer not null check (cost_points_snapshot > 0),
  target_month text not null check (target_month ~ '^[0-9]{4}-[0-9]{2}$'),
  status text not null default 'requested'
    check (status in ('requested', 'ordered', 'delivered')),
  ledger_entry_id uuid not null unique references public.point_ledger(id) on delete restrict,
  student_note text,
  teacher_note text,
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.reward_redemptions is
  '商品交換申請。申請時に即時減算する。requested 以降は生徒・教師ともにキャンセル不可。取消・自動返還なし（例外は手動 adjustment +pt と教師メモで対応）。保護者は非関与。is_pending_delete の生徒は申請不可。student_id は RESTRICT。';

create index if not exists reward_redemptions_student_requested_idx
  on public.reward_redemptions (student_id, requested_at desc);

create index if not exists reward_redemptions_student_status_idx
  on public.reward_redemptions (student_id, status, requested_at desc);

create index if not exists reward_redemptions_month_status_idx
  on public.reward_redemptions (target_month, status, requested_at);

-- ---------------------------------------------------------------------------
-- 5. Web Push 通知購読
-- ---------------------------------------------------------------------------

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  guardian_account_id uuid not null references public.guardian_accounts(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz
);

comment on table public.push_subscriptions is
  'ホーム画面追加済み保護者端末の Web Push 購読。出退記録時にサーバーから配信する。';

create index if not exists push_subscriptions_guardian_active_idx
  on public.push_subscriptions (guardian_account_id, is_active);

-- ---------------------------------------------------------------------------
-- 更新日時トリガー（新規テーブルのみ）
-- ---------------------------------------------------------------------------

drop trigger if exists guardian_accounts_touch_updated_at on public.guardian_accounts;
create trigger guardian_accounts_touch_updated_at
before update on public.guardian_accounts
for each row execute function public.attendance_touch_updated_at();

drop trigger if exists kiosk_devices_touch_updated_at on public.kiosk_devices;
create trigger kiosk_devices_touch_updated_at
before update on public.kiosk_devices
for each row execute function public.attendance_touch_updated_at();

drop trigger if exists reward_items_touch_updated_at on public.reward_items;
create trigger reward_items_touch_updated_at
before update on public.reward_items
for each row execute function public.attendance_touch_updated_at();

drop trigger if exists reward_redemptions_touch_updated_at on public.reward_redemptions;
create trigger reward_redemptions_touch_updated_at
before update on public.reward_redemptions
for each row execute function public.attendance_touch_updated_at();

-- ---------------------------------------------------------------------------
-- 原子性確保 RPC（service role 限定）
-- 取消・自動返還なし（例外は手動 adjustment +pt と教師メモで対応）。
-- ---------------------------------------------------------------------------

create or replace function public.request_reward_redemption(
  p_student_id text,
  p_reward_item_id uuid,
  p_target_month text,
  p_student_note text default null
)
returns public.reward_redemptions
language plpgsql
as $$
declare
  v_item public.reward_items%rowtype;
  v_student public.students%rowtype;
  v_balance integer;
  v_ledger public.point_ledger%rowtype;
  v_redemption public.reward_redemptions%rowtype;
  v_redemption_id uuid := gen_random_uuid();
begin
  if p_student_id is null or length(trim(p_student_id)) = 0 then
    raise exception 'student_id is required';
  end if;
  if p_target_month is null or p_target_month !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'target_month must be YYYY-MM';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(trim(p_student_id), 0));

  select * into v_student
  from public.students
  where id = trim(p_student_id);

  if not found then
    raise exception 'student not found';
  end if;
  if v_student.is_pending_delete is true then
    raise exception 'student is pending delete';
  end if;

  select * into v_item
  from public.reward_items
  where id = p_reward_item_id
  for update;

  if not found then
    raise exception 'reward item not found';
  end if;
  if v_item.is_open is not true then
    raise exception 'reward item is closed';
  end if;

  select coalesce(sum(delta), 0) into v_balance
  from public.point_ledger
  where student_id = trim(p_student_id);

  if v_balance < v_item.cost_points then
    raise exception 'insufficient points';
  end if;

  insert into public.point_ledger (
    student_id, delta, category, title, event_date_jst, reference_key, created_by, note
  ) values (
    trim(p_student_id),
    -v_item.cost_points,
    'redemption',
    v_item.name,
    public.attendance_event_date_jst(now()),
    'redeem:' || v_redemption_id::text,
    trim(p_student_id),
    p_student_note
  )
  returning * into v_ledger;

  insert into public.reward_redemptions (
    id,
    student_id,
    reward_item_id,
    item_name_snapshot,
    cost_points_snapshot,
    target_month,
    status,
    ledger_entry_id,
    student_note
  ) values (
    v_redemption_id,
    trim(p_student_id),
    v_item.id,
    v_item.name,
    v_item.cost_points,
    p_target_month,
    'requested',
    v_ledger.id,
    p_student_note
  )
  returning * into v_redemption;

  return v_redemption;
end;
$$;

comment on function public.request_reward_redemption(text, uuid, text, text) is
  '生徒単位ロック下で削除予定でないことを確認し、残高チェック → 台帳へ負数挿入 → 交換申請作成を1トランザクションで行う。取消RPCは持たない。';

-- ---------------------------------------------------------------------------
-- 6. RLS / 権限
-- 既存テーブルのRLS・ポリシーは変更しない。
-- 新規テーブルは RLS を有効化し、anon / authenticated からの直接操作を拒否する。
-- アプリは既存どおりサーバーの service_role 経由でアクセスする。
-- ---------------------------------------------------------------------------

alter table public.guardian_accounts enable row level security;
alter table public.guardian_login_codes enable row level security;
alter table public.guardian_sessions enable row level security;
alter table public.kiosk_devices enable row level security;
alter table public.student_attendance_logs enable row level security;
alter table public.point_import_batches enable row level security;
alter table public.point_ledger enable row level security;
alter table public.reward_items enable row level security;
alter table public.reward_redemptions enable row level security;
alter table public.push_subscriptions enable row level security;

revoke all on table public.guardian_accounts from public, anon, authenticated;
revoke all on table public.guardian_login_codes from public, anon, authenticated;
revoke all on table public.guardian_sessions from public, anon, authenticated;
revoke all on table public.kiosk_devices from public, anon, authenticated;
revoke all on table public.student_attendance_logs from public, anon, authenticated;
revoke all on table public.point_import_batches from public, anon, authenticated;
revoke all on table public.point_ledger from public, anon, authenticated;
revoke all on table public.reward_items from public, anon, authenticated;
revoke all on table public.reward_redemptions from public, anon, authenticated;
revoke all on table public.push_subscriptions from public, anon, authenticated;

grant all on table public.guardian_accounts to service_role;
grant all on table public.guardian_login_codes to service_role;
grant all on table public.guardian_sessions to service_role;
grant all on table public.kiosk_devices to service_role;
grant all on table public.student_attendance_logs to service_role;
grant all on table public.point_import_batches to service_role;
grant all on table public.point_ledger to service_role;
grant all on table public.reward_items to service_role;
grant all on table public.reward_redemptions to service_role;
grant all on table public.push_subscriptions to service_role;

revoke all on table public.guardian_linked_students from public, anon, authenticated;
revoke all on table public.student_point_balances from public, anon, authenticated;
grant select on table public.guardian_linked_students to service_role;
grant select on table public.student_point_balances to service_role;

revoke all on function public.attendance_touch_updated_at() from public, anon, authenticated;
revoke all on function public.attendance_event_date_jst(timestamptz) from public, anon, authenticated;
revoke all on function public.request_reward_redemption(text, uuid, text, text) from public, anon, authenticated;

grant execute on function public.attendance_touch_updated_at() to service_role;
grant execute on function public.attendance_event_date_jst(timestamptz) to service_role;
grant execute on function public.request_reward_redemption(text, uuid, text, text) to service_role;

commit;
