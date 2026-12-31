import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

function textCell(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function serviceClient(): { url: string; admin: SupabaseClient } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) return null;
  return {
    url,
    admin: createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  };
}

function callerIdFromEmail(email: string): string {
  return email.toLowerCase().endsWith('@juku.app')
    ? email.slice(0, email.length - '@juku.app'.length)
    : email.split('@')[0] || '';
}

export async function requireExamViewer(request: Request): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; callerId: string; role: 'admin' | 'teacher' | 'student' }
> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const ready = serviceClient();
  if (!url || !anonKey || !ready) {
    return { error: NextResponse.json({ error: '入試データの接続設定が不足しています。' }, { status: 503 }) };
  }

  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };

  const callerClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const caller = await callerClient.auth.getUser(token);
  const callerEmail = textCell(caller.data.user?.email);
  if (caller.error || !callerEmail) {
    return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };
  }

  const callerId = callerIdFromEmail(callerEmail);
  const teachers = await ready.admin.from('teachers').select('id,role');
  if (teachers.error) {
    return { error: NextResponse.json({ error: 'アカウント情報を確認できませんでした。' }, { status: 503 }) };
  }
  const staff = (teachers.data || []).find((item) => textCell(item.id).toLowerCase() === callerId.toLowerCase());
  const staffRole = textCell(staff?.role);
  if (staffRole === 'admin' || staffRole === 'teacher') {
    return { admin: ready.admin, callerId, role: staffRole };
  }

  const exact = await ready.admin.from('students').select('id').eq('id', callerId).limit(1);
  let matchedId = textCell(exact.data?.[0]?.id);
  if (!matchedId) {
    const students = await ready.admin.from('students').select('id');
    matchedId = textCell((students.data || []).find((item) => textCell(item.id).toLowerCase() === callerId.toLowerCase())?.id);
  }
  if (exact.error || !matchedId) {
    return { error: NextResponse.json({ error: 'ログイン中のアカウントでは入試データを閲覧できません。' }, { status: 403 }) };
  }
  return { admin: ready.admin, callerId: matchedId, role: 'student' };
}

export async function requireExamAdmin(request: Request): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; callerId: string; role: 'admin' }
> {
  const auth = await requireExamViewer(request);
  if ('error' in auth) return auth;
  if (auth.role !== 'admin') {
    return { error: NextResponse.json({ error: '管理者のみ利用できます。' }, { status: 403 }) };
  }
  return { admin: auth.admin, callerId: auth.callerId, role: 'admin' };
}

export async function fetchAllRows<T>(
  admin: SupabaseClient,
  table: string,
  columns: string,
  pageSize = 1000,
): Promise<{ rows: T[]; error: string | null }> {
  const first = await admin.from(table).select(columns, { count: 'exact' }).range(0, pageSize - 1);
  if (first.error) return { rows: [], error: first.error.message };
  const rows = [...(((first.data || []) as unknown) as T[])];
  const total = first.count ?? rows.length;
  if (rows.length >= total || rows.length < pageSize) return { rows, error: null };

  const starts: number[] = [];
  for (let from = pageSize; from < total; from += pageSize) starts.push(from);
  const pages = await Promise.all(
    starts.map((from) => admin.from(table).select(columns).range(from, from + pageSize - 1)),
  );
  for (const page of pages) {
    if (page.error) return { rows: [], error: page.error.message };
    rows.push(...(((page.data || []) as unknown) as T[]));
  }
  return { rows, error: null };
}
