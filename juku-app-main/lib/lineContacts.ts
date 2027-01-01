import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

const LOCK_FAILS = 10;
const LOCK_MINUTES = 15;

export type LinkedStudent = {
  student_id: string;
  name: string;
  grade: string;
  branch_id: string;
  relation_type: 'student' | 'guardian';
};

type StudentRow = {
  id?: unknown;
  name?: unknown;
  grade?: unknown;
  branch_id?: unknown;
  is_pending_delete?: unknown;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function lineService(): { url: string; admin: SupabaseClient; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !serviceKey || !anonKey) return null;
  return {
    url,
    anonKey,
    admin: createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  };
}

export function authEmailForStudent(id: string): string {
  const candidate = id.trim();
  if (candidate.toLowerCase().endsWith('@juku.app')) return candidate;
  return `${candidate}@juku.app`;
}

export function studentIdFromEmail(email: string): string {
  return email.toLowerCase().endsWith('@juku.app')
    ? email.slice(0, email.length - '@juku.app'.length)
    : email.split('@')[0] || '';
}

export function unavailable(): NextResponse {
  return NextResponse.json({ error: 'LINE連携の接続設定が不足しています。' }, { status: 503 });
}

export function schemaMissing(message: string): boolean {
  return /line_contacts|line_student_links|line_messages|line_broadcasts|line_broadcast_recipients|line_link_attempts|schema cache|does not exist/i.test(message);
}

export async function ensureContact(
  admin: SupabaseClient,
  lineUserId: string,
  profile?: { displayName?: string; pictureUrl?: string } | null,
): Promise<{ id: string } | { error: string }> {
  const existing = await admin.from('line_contacts').select('id,contact_type').eq('line_user_id', lineUserId).limit(1);
  if (existing.error) return { error: existing.error.message };
  const current = existing.data?.[0] as { id?: string; contact_type?: string } | undefined;
  const now = new Date().toISOString();
  if (current?.id) {
    const patch: Record<string, unknown> = {};
    if (profile?.displayName) patch.display_name = profile.displayName;
    if (profile?.pictureUrl) patch.picture_url = profile.pictureUrl;
    if (Object.keys(patch).length > 0) {
      await admin.from('line_contacts').update(patch).eq('id', current.id);
    }
    return { id: current.id };
  }
  const inserted = await admin.from('line_contacts').insert({
    line_user_id: lineUserId,
    display_name: profile?.displayName || null,
    picture_url: profile?.pictureUrl || null,
    contact_type: 'external',
    status: '外部',
    followed_at: now,
  }).select('id').limit(1);
  if (inserted.error || !inserted.data?.[0]?.id) return { error: inserted.error?.message || '友だち情報を保存できませんでした。' };
  return { id: text(inserted.data[0].id) };
}

export async function listLinkedStudents(admin: SupabaseClient, lineUserId: string): Promise<{ students: LinkedStudent[] } | { error: string }> {
  const contact = await admin.from('line_contacts').select('id').eq('line_user_id', lineUserId).limit(1);
  if (contact.error) return { error: contact.error.message };
  const contactId = text(contact.data?.[0]?.id);
  if (!contactId) return { students: [] };
  const links = await admin
    .from('line_student_links')
    .select('student_id,relation_type')
    .eq('line_contact_id', contactId);
  if (links.error) return { error: links.error.message };
  const rows = (links.data || []) as Array<{ student_id?: unknown; relation_type?: unknown }>;
  const students: LinkedStudent[] = [];
  for (const row of rows) {
    const studentId = text(row.student_id);
    const relation = text(row.relation_type) === 'guardian' ? 'guardian' : 'student';
    const student = await admin.from('students').select('id,name,grade,branch_id,is_pending_delete').eq('id', studentId).limit(1);
    if (student.error) return { error: student.error.message };
    const record = student.data?.[0] as StudentRow | undefined;
    if (!record?.id || record.is_pending_delete === true) continue;
    students.push({
      student_id: text(record.id),
      name: text(record.name) || '名前未設定',
      grade: text(record.grade),
      branch_id: text(record.branch_id),
      relation_type: relation,
    });
  }
  return { students };
}

export async function assertLinkAllowed(admin: SupabaseClient, lineUserId: string): Promise<{ error: NextResponse } | { ok: true }> {
  const attempt = await admin.from('line_link_attempts').select('fail_count,locked_until').eq('line_user_id', lineUserId).limit(1);
  if (attempt.error) {
    if (schemaMissing(attempt.error.message)) return { error: NextResponse.json({ error: 'LINE連携のテーブルが未作成です。SQLを実行してください。' }, { status: 503 }) };
    return { error: NextResponse.json({ error: attempt.error.message }, { status: 500 }) };
  }
  const lockedUntil = text(attempt.data?.[0]?.locked_until);
  if (lockedUntil && Date.parse(lockedUntil) > Date.now()) {
    return { error: NextResponse.json({ error: '連続して失敗したため、しばらく連携できません。' }, { status: 429 }) };
  }
  return { ok: true };
}

export async function recordLinkFailure(admin: SupabaseClient, lineUserId: string): Promise<void> {
  const current = await admin.from('line_link_attempts').select('fail_count').eq('line_user_id', lineUserId).limit(1);
  const fails = Number(current.data?.[0]?.fail_count || 0) + 1;
  const lockedUntil = fails >= LOCK_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
  await admin.from('line_link_attempts').upsert({
    line_user_id: lineUserId,
    fail_count: fails,
    locked_until: lockedUntil,
  });
}

export async function clearLinkFailures(admin: SupabaseClient, lineUserId: string): Promise<void> {
  await admin.from('line_link_attempts').upsert({
    line_user_id: lineUserId,
    fail_count: 0,
    locked_until: null,
  });
}

function lookupKeys(id: string): string[] {
  const keys = [id.trim()];
  const at = id.lastIndexOf('@');
  if (at > 0) keys.push(id.slice(0, at).trim());
  return keys.filter((key, index) => Boolean(key) && keys.indexOf(key) === index);
}

export async function teacherIdExists(admin: SupabaseClient, loginId: string): Promise<boolean | { error: string }> {
  const teachers = await admin.from('teachers').select('id');
  if (teachers.error) return { error: teachers.error.message };
  const wanted = loginId.trim().toLowerCase();
  return (teachers.data || []).some((row) => text(row.id).toLowerCase() === wanted);
}

export async function findStudentForLink(
  admin: SupabaseClient,
  loginId: string,
): Promise<{ student: StudentRow } | { error: string; status: number }> {
  for (const key of lookupKeys(loginId)) {
    const teacher = await teacherIdExists(admin, key);
    if (typeof teacher !== 'boolean') return { error: teacher.error, status: 500 };
    if (teacher) return { error: 'IDまたはパスワードが違います。', status: 401 };
  }

  for (const key of lookupKeys(loginId)) {
    const student = await admin.from('students').select('id,name,grade,branch_id,is_pending_delete').eq('id', key).limit(1);
    if (student.error) return { error: student.error.message, status: 500 };
    const record = student.data?.[0] as StudentRow | undefined;
    if (record?.id && record.is_pending_delete !== true) return { student: record };
  }
  return { error: 'IDまたはパスワードが違います。', status: 401 };
}
