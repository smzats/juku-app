import { NextResponse } from 'next/server';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import type { SupabaseClient } from '@supabase/supabase-js';

export async function requireAttendanceStaff(request: Request): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; callerId: string; role: 'admin' | 'teacher'; campus: string }
> {
  return requireLineStaff(request);
}

export function resolveCampusScope(
  auth: { role: 'admin' | 'teacher'; campus: string },
  requested: string,
): { campus: string | null } | { error: NextResponse } {
  const wanted = requested.trim();
  if (auth.role === 'teacher') {
    if (wanted && wanted !== 'ALL' && wanted !== auth.campus) {
      return { error: NextResponse.json({ error: '担当校舎以外は操作できません。' }, { status: 403 }) };
    }
    return { campus: auth.campus };
  }
  if (!wanted || wanted === 'ALL') return { campus: null };
  return { campus: wanted };
}

export function studentInScope(branchId: string, campus: string | null): boolean {
  if (!campus) return true;
  return branchId === campus;
}
