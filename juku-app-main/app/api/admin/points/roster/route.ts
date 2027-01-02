import { NextResponse } from 'next/server';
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
  const grade = text(url.searchParams.get('grade'));
  const query = text(url.searchParams.get('q')).toLowerCase();
  const studentId = text(url.searchParams.get('student_id'));

  let studentsQuery = auth.admin.from('students').select('id,name,grade,branch_id,is_pending_delete');
  if (scope.campus) studentsQuery = studentsQuery.eq('branch_id', scope.campus);
  if (grade) studentsQuery = studentsQuery.eq('grade', grade);
  const students = await studentsQuery;
  if (students.error) return NextResponse.json({ error: students.error.message }, { status: 500 });

  const balances = await auth.admin.from('student_point_balances').select('student_id,balance');
  const balanceMap = new Map<string, number>();
  if (balances.error) {
    if (!kioskSchemaMissing(balances.error.message)) {
      return NextResponse.json({ error: balances.error.message }, { status: 500 });
    }
    const ledger = await auth.admin.from('point_ledger').select('student_id,delta');
    if (ledger.error) {
      return NextResponse.json({
        error: kioskSchemaMissing(ledger.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : ledger.error.message,
      }, { status: kioskSchemaMissing(ledger.error.message) ? 503 : 500 });
    }
    for (const row of ledger.data || []) {
      const id = text(row.student_id);
      balanceMap.set(id, (balanceMap.get(id) || 0) + Number(row.delta || 0));
    }
  } else {
    for (const row of balances.data || []) balanceMap.set(text(row.student_id), Number(row.balance || 0));
  }

  const roster = (students.data || [])
    .filter((row) => row.is_pending_delete !== true)
    .map((row) => ({
      id: text(row.id),
      name: text(row.name) || '名前未設定',
      grade: text(row.grade),
      branch_id: text(row.branch_id),
      balance: balanceMap.get(text(row.id)) || 0,
    }))
    .filter((row) => row.id && (!query || row.id.toLowerCase().includes(query) || row.name.toLowerCase().includes(query)));

  let history: Array<Record<string, unknown>> = [];
  if (studentId) {
    const target = roster.find((row) => row.id.toLowerCase() === studentId.toLowerCase());
    if (!target) return NextResponse.json({ error: 'この生徒は閲覧できません。' }, { status: 403 });
    const ledger = await auth.admin
      .from('point_ledger')
      .select('id,delta,category,title,event_date_jst,note,created_at,created_by')
      .eq('student_id', target.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (ledger.error) {
      return NextResponse.json({
        error: kioskSchemaMissing(ledger.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : ledger.error.message,
      }, { status: kioskSchemaMissing(ledger.error.message) ? 503 : 500 });
    }
    history = (ledger.data || []).map((row) => ({
      id: text(row.id),
      delta: Number(row.delta || 0),
      category: text(row.category),
      title: text(row.title),
      event_date_jst: text(row.event_date_jst),
      note: text(row.note),
      created_at: text(row.created_at),
      created_by: text(row.created_by),
    }));
  }

  return NextResponse.json({ roster, history });
}
