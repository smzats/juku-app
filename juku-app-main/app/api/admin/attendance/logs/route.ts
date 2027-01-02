import { NextResponse } from 'next/server';
import { todayJst } from '@/lib/attendanceLogic';
import { requireAttendanceStaff, resolveCampusScope } from '@/lib/attendanceStaff';
import { kioskSchemaMissing } from '@/lib/kioskAuth';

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
  const date = text(url.searchParams.get('date')) || todayJst();
  const query = text(url.searchParams.get('q')).toLowerCase();

  let logsQuery = auth.admin
    .from('student_attendance_logs')
    .select('id,student_id,branch_id,event_type,event_date_jst,source,kiosk_device_id,staff_id,scanned_at')
    .eq('event_date_jst', date)
    .order('scanned_at', { ascending: false })
    .limit(300);
  if (scope.campus) logsQuery = logsQuery.eq('branch_id', scope.campus);
  const logs = await logsQuery;
  if (logs.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(logs.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : logs.error.message,
    }, { status: kioskSchemaMissing(logs.error.message) ? 503 : 500 });
  }

  const studentIds: string[] = [];
  for (const row of logs.data || []) {
    const id = text(row.student_id);
    if (id && !studentIds.includes(id)) studentIds.push(id);
  }
  const students = studentIds.length
    ? await auth.admin.from('students').select('id,name,grade,branch_id').in('id', studentIds)
    : { data: [], error: null };
  if (students.error) return NextResponse.json({ error: students.error.message }, { status: 500 });
  const studentMap = new Map((students.data || []).map((row) => [text(row.id), row]));

  const rows = (logs.data || []).map((row) => {
    const student = studentMap.get(text(row.student_id));
    return {
      id: text(row.id),
      student_id: text(row.student_id),
      student_name: text(student?.name) || text(row.student_id),
      grade: text(student?.grade),
      branch_id: text(row.branch_id),
      event_type: text(row.event_type) === 'out' ? 'out' : 'in',
      event_date_jst: text(row.event_date_jst),
      source: text(row.source) === 'manual' ? 'manual' : 'qr',
      staff_id: text(row.staff_id) || null,
      scanned_at: text(row.scanned_at),
    };
  }).filter((row) => !query || row.student_id.toLowerCase().includes(query) || row.student_name.toLowerCase().includes(query));

  return NextResponse.json({ date, logs: rows });
}
