import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { lineService } from '@/lib/lineContacts';

export const GUARDIAN_COOKIE = 'ylog_guardian_session';
export const GUARDIAN_CODE_TTL_MS = 10 * 60 * 1000;
export const GUARDIAN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const GUARDIAN_CODE_MAX_ATTEMPTS = 5;

export type GuardianStudent = {
  id: string;
  name: string;
  grade: string;
  branch_id: string;
};

export type GuardianAccount = {
  id: string;
  guardian_code: string;
  line_contact_id: string;
  primary_student_id: string;
};

export type GuardianSession = {
  id: string;
  guardian_account_id: string;
  guardian_code: string;
  line_contact_id: string;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function guardianSchemaMissing(message: string): boolean {
  return /guardian_accounts|guardian_login_codes|guardian_sessions|guardian_linked_students|student_attendance_logs|student_point_balances|point_ledger|schema cache|does not exist/i.test(message);
}

export function guardianUnavailable(): NextResponse {
  return NextResponse.json({ error: '保護者機能の接続設定が不足しています。' }, { status: 503 });
}

export function guardianSchemaError(): NextResponse {
  return NextResponse.json({ error: '保護者用テーブルが未作成です。SQLを実行してください。' }, { status: 503 });
}

export function hashLoginCode(code: string, salt = randomBytes(16).toString('hex')): string {
  const hash = scryptSync(code, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyLoginCode(code: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const next = scryptSync(code, salt, 32);
  const prev = Buffer.from(hash, 'hex');
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSessionToken(): string {
  return randomBytes(32).toString('hex');
}

export function createSixDigitCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function nextGuardianCode(existingCodes: string[], primaryStudentId: string): string {
  const prefix = `${primaryStudentId}p`;
  let max = 0;
  for (const code of existingCodes) {
    if (!code.startsWith(prefix)) continue;
    const serial = Number(code.slice(prefix.length));
    if (Number.isInteger(serial) && serial > max) max = serial;
  }
  return `${prefix}${max + 1}`;
}

export function readCookie(request: Request, name: string): string {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('=') || '');
  }
  return '';
}

export function guardianCookieHeader(token: string, maxAgeSec: number): string {
  const parts = [
    `${GUARDIAN_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  return parts.join('; ');
}

export function clearGuardianCookieHeader(): string {
  const parts = [
    `${GUARDIAN_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  return parts.join('; ');
}

export function todayJst(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

async function loadContactId(admin: SupabaseClient, lineUserId: string): Promise<{ id: string } | { error: string }> {
  const contact = await admin.from('line_contacts').select('id').eq('line_user_id', lineUserId).limit(1);
  if (contact.error) return { error: contact.error.message };
  const id = text(contact.data?.[0]?.id);
  if (!id) return { error: 'LINE連携が見つかりません。' };
  return { id };
}

export async function listGuardianStudents(
  admin: SupabaseClient,
  lineContactId: string,
): Promise<{ students: GuardianStudent[] } | { error: string }> {
  const links = await admin
    .from('line_student_links')
    .select('student_id,created_at')
    .eq('line_contact_id', lineContactId)
    .eq('relation_type', 'guardian')
    .order('created_at', { ascending: true });
  if (links.error) return { error: links.error.message };

  const students: GuardianStudent[] = [];
  for (const row of links.data || []) {
    const studentId = text(row.student_id);
    if (!studentId) continue;
    const student = await admin
      .from('students')
      .select('id,name,grade,branch_id,is_pending_delete')
      .eq('id', studentId)
      .limit(1);
    if (student.error) return { error: student.error.message };
    const record = student.data?.[0] as { id?: unknown; name?: unknown; grade?: unknown; branch_id?: unknown; is_pending_delete?: unknown } | undefined;
    if (!record?.id || record.is_pending_delete === true) continue;
    students.push({
      id: text(record.id),
      name: text(record.name) || '名前未設定',
      grade: text(record.grade),
      branch_id: text(record.branch_id),
    });
  }
  return { students };
}

async function firstGuardianStudentId(
  admin: SupabaseClient,
  lineContactId: string,
  fallbackStudentId: string,
): Promise<{ id: string } | { error: string }> {
  const links = await admin
    .from('line_student_links')
    .select('student_id,created_at')
    .eq('line_contact_id', lineContactId)
    .eq('relation_type', 'guardian')
    .order('created_at', { ascending: true })
    .limit(1);
  if (links.error) return { error: links.error.message };
  const linkedId = text(links.data?.[0]?.student_id);
  const candidate = linkedId || fallbackStudentId;
  if (!candidate) return { error: '保護者連携が見つかりません。' };
  return { id: candidate };
}

export async function ensureGuardianAccount(
  admin: SupabaseClient,
  lineContactId: string,
  fallbackStudentId: string,
): Promise<{ account: GuardianAccount } | { error: string }> {
  const existing = await admin
    .from('guardian_accounts')
    .select('id,guardian_code,line_contact_id,primary_student_id')
    .eq('line_contact_id', lineContactId)
    .limit(1);
  if (existing.error) return { error: existing.error.message };
  const current = existing.data?.[0] as GuardianAccount | undefined;
  if (current?.id) {
    return {
      account: {
        id: text(current.id),
        guardian_code: text(current.guardian_code),
        line_contact_id: text(current.line_contact_id),
        primary_student_id: text(current.primary_student_id),
      },
    };
  }

  const primary = await firstGuardianStudentId(admin, lineContactId, fallbackStudentId);
  if ('error' in primary) return primary;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const raced = await admin
      .from('guardian_accounts')
      .select('id,guardian_code,line_contact_id,primary_student_id')
      .eq('line_contact_id', lineContactId)
      .limit(1);
    if (raced.error) return { error: raced.error.message };
    const racedAccount = raced.data?.[0] as GuardianAccount | undefined;
    if (racedAccount?.id) {
      return {
        account: {
          id: text(racedAccount.id),
          guardian_code: text(racedAccount.guardian_code),
          line_contact_id: text(racedAccount.line_contact_id),
          primary_student_id: text(racedAccount.primary_student_id),
        },
      };
    }

    const codes = await admin
      .from('guardian_accounts')
      .select('guardian_code')
      .eq('primary_student_id', primary.id);
    if (codes.error) return { error: codes.error.message };
    const guardianCode = nextGuardianCode(
      (codes.data || []).map((row) => text(row.guardian_code)).filter(Boolean),
      primary.id,
    );
    const inserted = await admin.from('guardian_accounts').insert({
      guardian_code: guardianCode,
      line_contact_id: lineContactId,
      primary_student_id: primary.id,
    }).select('id,guardian_code,line_contact_id,primary_student_id').limit(1);
    if (!inserted.error && inserted.data?.[0]?.id) {
      const row = inserted.data[0] as GuardianAccount;
      return {
        account: {
          id: text(row.id),
          guardian_code: text(row.guardian_code),
          line_contact_id: text(row.line_contact_id),
          primary_student_id: text(row.primary_student_id),
        },
      };
    }
    const message = inserted.error?.message || '';
    if (!/duplicate|unique/i.test(message)) return { error: message || '保護者IDを発行できませんでした。' };
  }
  return { error: '保護者IDを発行できませんでした。' };
}

export async function ensureGuardianAccountForLineUser(
  admin: SupabaseClient,
  lineUserId: string,
  fallbackStudentId = '',
): Promise<{ account: GuardianAccount; students: GuardianStudent[] } | { error: string; status: number }> {
  const contact = await loadContactId(admin, lineUserId);
  if ('error' in contact) return { error: contact.error, status: 404 };
  const students = await listGuardianStudents(admin, contact.id);
  if ('error' in students) return { error: students.error, status: 500 };
  if (students.students.length === 0 && !fallbackStudentId) {
    return { error: '保護者連携が見つかりません。', status: 403 };
  }
  const ensured = await ensureGuardianAccount(admin, contact.id, fallbackStudentId || students.students[0]?.id || '');
  if ('error' in ensured) {
    return { error: ensured.error, status: guardianSchemaMissing(ensured.error) ? 503 : 500 };
  }
  return { account: ensured.account, students: students.students };
}

export async function requireGuardianSession(
  request: Request,
): Promise<{ admin: SupabaseClient; session: GuardianSession } | { error: NextResponse }> {
  const ready = lineService();
  if (!ready) return { error: guardianUnavailable() };
  const token = readCookie(request, GUARDIAN_COOKIE);
  if (!token) return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };

  const found = await ready.admin
    .from('guardian_sessions')
    .select('id,guardian_account_id,expires_at,revoked_at')
    .eq('token_hash', hashSessionToken(token))
    .limit(1);
  if (found.error) {
    return { error: guardianSchemaMissing(found.error.message) ? guardianSchemaError() : NextResponse.json({ error: found.error.message }, { status: 500 }) };
  }
  const row = found.data?.[0] as { id?: unknown; guardian_account_id?: unknown; expires_at?: unknown; revoked_at?: unknown } | undefined;
  if (!row?.id || row.revoked_at) {
    return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };
  }
  const expiresAt = text(row.expires_at);
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
    return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };
  }

  const account = await ready.admin
    .from('guardian_accounts')
    .select('id,guardian_code,line_contact_id')
    .eq('id', text(row.guardian_account_id))
    .limit(1);
  if (account.error) {
    return { error: guardianSchemaMissing(account.error.message) ? guardianSchemaError() : NextResponse.json({ error: account.error.message }, { status: 500 }) };
  }
  const guardian = account.data?.[0] as { id?: unknown; guardian_code?: unknown; line_contact_id?: unknown } | undefined;
  if (!guardian?.id) return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };

  await ready.admin.from('guardian_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', text(row.id));
  return {
    admin: ready.admin,
    session: {
      id: text(row.id),
      guardian_account_id: text(guardian.id),
      guardian_code: text(guardian.guardian_code),
      line_contact_id: text(guardian.line_contact_id),
    },
  };
}

export async function requireGuardianStudent(
  request: Request,
  studentId: string,
): Promise<{ admin: SupabaseClient; session: GuardianSession; student: GuardianStudent } | { error: NextResponse }> {
  const auth = await requireGuardianSession(request);
  if ('error' in auth) return auth;
  const wanted = text(studentId);
  if (!wanted) return { error: NextResponse.json({ error: '生徒が指定されていません。' }, { status: 400 }) };
  const listed = await listGuardianStudents(auth.admin, auth.session.line_contact_id);
  if ('error' in listed) {
    return { error: NextResponse.json({ error: listed.error }, { status: 500 }) };
  }
  const student = listed.students.find((item) => item.id.toLowerCase() === wanted.toLowerCase());
  if (!student) return { error: NextResponse.json({ error: 'この生徒は閲覧できません。' }, { status: 403 }) };
  return { admin: auth.admin, session: auth.session, student };
}
