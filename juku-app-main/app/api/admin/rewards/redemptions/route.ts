import { NextResponse } from 'next/server';
import { requireAttendanceStaff, resolveCampusScope } from '@/lib/attendanceStaff';
import { listRewardRedemptions, summarizeRedemptions } from '@/lib/rewardAdmin';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  const url = new URL(request.url);
  const scope = resolveCampusScope(auth, text(url.searchParams.get('branchId') || url.searchParams.get('branch_id')));
  if ('error' in scope) return scope.error;

  const listed = await listRewardRedemptions(auth.admin, {
    month: text(url.searchParams.get('month')),
    status: text(url.searchParams.get('status')),
    campus: scope.campus,
    query: text(url.searchParams.get('q')),
  });
  if (listed.error) return NextResponse.json({ error: listed.error }, { status: listed.statusCode });
  return NextResponse.json({
    month: listed.month,
    summary: summarizeRedemptions(listed.rows),
    redemptions: listed.rows,
  });
}
