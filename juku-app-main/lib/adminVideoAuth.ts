import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

function textCell(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function serviceClient(): { url: string; admin: SupabaseClient } | null {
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

export async function requireStaff(request: Request): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; callerId: string; role: 'admin' | 'teacher'; branchId: string }
> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const ready = serviceClient();
  if (!url || !anonKey || !ready) {
    return { error: NextResponse.json({ error: '動画管理の接続設定が不足しています。' }, { status: 503 }) };
  }

  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) return { error: NextResponse.json({ error: 'ログインし直してから操作してください。' }, { status: 401 }) };

  const callerClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const caller = await callerClient.auth.getUser(token);
  const callerEmail = textCell(caller.data.user?.email);
  if (caller.error || !callerEmail) {
    return { error: NextResponse.json({ error: 'ログインし直してから操作してください。' }, { status: 401 }) };
  }

  const callerId = callerEmail.toLowerCase().endsWith('@juku.app')
    ? callerEmail.slice(0, callerEmail.length - '@juku.app'.length)
    : callerEmail.split('@')[0] || '';
  const teachers = await ready.admin.from('teachers').select('id,role,branch_id');
  if (teachers.error) {
    return { error: NextResponse.json({ error: '教師情報を確認できませんでした。' }, { status: 503 }) };
  }
  const row = (teachers.data || []).find((item) => textCell(item.id).toLowerCase() === callerId.toLowerCase());
  const role = textCell(row?.role);
  if (role !== 'admin' && role !== 'teacher') {
    return { error: NextResponse.json({ error: '授業動画の管理は管理者と教師だけが行えます。' }, { status: 403 }) };
  }
  return { admin: ready.admin, callerId, role, branchId: textCell(row?.branch_id) };
}

export async function requireStudent(request: Request): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; studentId: string }
> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const ready = serviceClient();
  if (!url || !anonKey || !ready) {
    return { error: NextResponse.json({ error: '授業動画の接続設定が不足しています。' }, { status: 503 }) };
  }
  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!token) return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };
  const callerClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const caller = await callerClient.auth.getUser(token);
  const callerEmail = textCell(caller.data.user?.email);
  if (caller.error || !callerEmail) return { error: NextResponse.json({ error: 'ログインし直してください。' }, { status: 401 }) };
  const studentId = callerEmail.toLowerCase().endsWith('@juku.app')
    ? callerEmail.slice(0, callerEmail.length - '@juku.app'.length)
    : callerEmail.split('@')[0] || '';
  const exact = await ready.admin.from('students').select('id').eq('id', studentId).limit(1);
  let matchedId = textCell(exact.data?.[0]?.id);
  if (!matchedId) {
    const students = await ready.admin.from('students').select('id');
    matchedId = textCell((students.data || []).find((item) => textCell(item.id).toLowerCase() === studentId.toLowerCase())?.id);
  }
  if (exact.error || !matchedId) {
    return { error: NextResponse.json({ error: '生徒アカウントだけが授業動画を視聴できます。' }, { status: 403 }) };
  }
  return { admin: ready.admin, studentId: matchedId };
}

export function textValue(value: unknown): string {
  return textCell(value);
}
