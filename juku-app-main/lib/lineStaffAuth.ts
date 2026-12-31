import { NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadStaffCampus } from '@/lib/examPlanCsv';

export const runtime = 'nodejs';

function textCell(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function callerIdFromEmail(email: string): string {
  return email.toLowerCase().endsWith('@juku.app')
    ? email.slice(0, email.length - '@juku.app'.length)
    : email.split('@')[0] || '';
}

export async function requireLineStaff(request: Request): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; callerId: string; role: 'admin' | 'teacher'; campus: string }
> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !anonKey || !serviceKey) {
    return { error: NextResponse.json({ error: 'LINE連絡の接続設定が不足しています。' }, { status: 503 }) };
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

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const callerId = callerIdFromEmail(callerEmail);
  const teachers = await admin.from('teachers').select('id,role,branch_id');
  if (teachers.error) {
    return { error: NextResponse.json({ error: 'アカウント情報を確認できませんでした。' }, { status: 503 }) };
  }
  const staff = (teachers.data || []).find((item) => textCell(item.id).toLowerCase() === callerId.toLowerCase());
  const staffRole = textCell(staff?.role);
  if (staffRole !== 'admin' && staffRole !== 'teacher') {
    return { error: NextResponse.json({ error: '生徒アカウントではLINE連絡を利用できません。' }, { status: 403 }) };
  }

  if (staffRole === 'teacher') {
    const staffCampus = await loadStaffCampus(admin, callerId);
    if (staffCampus.error) return { error: NextResponse.json({ error: staffCampus.error }, { status: 500 }) };
    if (!staffCampus.campus) {
      return { error: NextResponse.json({ error: '担当校舎が設定されていないためLINE連絡を利用できません。' }, { status: 403 }) };
    }
    return { admin, callerId, role: 'teacher', campus: staffCampus.campus };
  }

  return { admin, callerId, role: 'admin', campus: textCell(staff?.branch_id) };
}

export async function requireLineAdmin(request: Request): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; callerId: string; role: 'admin'; campus: string }
> {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth;
  if (auth.role !== 'admin') {
    return { error: NextResponse.json({ error: '管理者のみ利用できます。' }, { status: 403 }) };
  }
  return { admin: auth.admin, callerId: auth.callerId, role: 'admin', campus: auth.campus };
}
