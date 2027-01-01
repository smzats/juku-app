-- 任意実行。アプリからは自動実行しない。
-- 既存行の削除はしない。contact_type の CHECK（external / linked）は維持する。
-- 区分（生徒 / 保護者 / その他）は紐付きの relation_type からアプリ側で判定する。
-- 学年の「既卒」は students を書き換えず、配信・一覧フィルタで「高卒」として扱う。

begin;

-- 未設定かつ未連携は「外部」
update public.line_contacts
set status = '外部'
where (status is null or btrim(status) = '')
  and not exists (
    select 1 from public.line_student_links
    where line_student_links.line_contact_id = line_contacts.id
  );

-- 未設定かつ連携済は「塾生」
update public.line_contacts
set status = '塾生'
where (status is null or btrim(status) = '')
  and exists (
    select 1 from public.line_student_links
    where line_student_links.line_contact_id = line_contacts.id
  );

-- 旧ステータス「体験」は「外部」へ寄せる
update public.line_contacts
set status = '外部'
where status = '体験';

commit;
