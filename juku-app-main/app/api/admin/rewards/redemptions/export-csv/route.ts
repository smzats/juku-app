import { NextResponse } from 'next/server';
import { requireAttendanceStaff, resolveCampusScope } from '@/lib/attendanceStaff';
import { buildCsv } from '@/lib/lineMergeCsv';
import { listRewardRedemptions } from '@/lib/rewardAdmin';
import { REWARD_CSV_HEADERS, formatJstDateTime, rewardStatusLabel } from '@/lib/rewardLogic';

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

  const csv = buildCsv([...REWARD_CSV_HEADERS], listed.rows.map((row) => [
    row.target_month,
    formatJstDateTime(row.requested_at),
    row.branch_id,
    row.grade,
    row.student_id,
    row.student_name,
    row.item_code_snapshot,
    row.item_name_snapshot,
    String(row.cost_points_snapshot),
    rewardStatusLabel(row.status),
    row.student_note,
    row.teacher_note,
  ]));

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="ylog_rewards_${listed.month}.csv"`,
    },
  });
}
