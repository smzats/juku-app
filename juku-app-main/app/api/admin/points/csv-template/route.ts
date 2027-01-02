import { NextResponse } from 'next/server';
import { POINT_CSV_HEADERS, todayJst } from '@/lib/attendanceLogic';
import { requireAttendanceStaff, resolveCampusScope } from '@/lib/attendanceStaff';
import { buildCsv } from '@/lib/lineMergeCsv';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  const url = new URL(request.url);
  const scope = resolveCampusScope(auth, text(url.searchParams.get('branch_id')));
  if ('error' in scope) return scope.error;
  const grade = text(url.searchParams.get('grade'));

  let query = auth.admin.from('students').select('id,name,grade,branch_id,is_pending_delete');
  if (scope.campus) query = query.eq('branch_id', scope.campus);
  if (grade) query = query.eq('grade', grade);
  const students = await query;
  if (students.error) return NextResponse.json({ error: students.error.message }, { status: 500 });

  const today = todayJst();
  const rows = (students.data || [])
    .filter((row) => row.is_pending_delete !== true && text(row.id))
    .sort((a, b) => text(a.id).localeCompare(text(b.id), 'ja'))
    .map((row) => [
      text(row.id),
      text(row.name),
      text(row.branch_id),
      text(row.grade),
      '',
      '',
      '',
      today,
      '',
      '',
    ]);

  const csv = buildCsv([...POINT_CSV_HEADERS], rows);
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="point-template.csv"',
    },
  });
}
