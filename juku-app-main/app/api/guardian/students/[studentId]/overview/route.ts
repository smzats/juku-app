import { NextResponse } from 'next/server';
import { guardianSchemaMissing, requireGuardianStudent, todayJst } from '@/lib/guardianAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request, context: { params: { studentId: string } }) {
  const auth = await requireGuardianStudent(request, context.params.studentId);
  if ('error' in auth) return auth.error;

  const balanceResult = await auth.admin
    .from('student_point_balances')
    .select('balance')
    .eq('student_id', auth.student.id)
    .limit(1);
  let pointBalance = 0;
  if (balanceResult.error) {
    if (guardianSchemaMissing(balanceResult.error.message)) {
      const ledger = await auth.admin.from('point_ledger').select('delta').eq('student_id', auth.student.id);
      if (ledger.error) {
        return NextResponse.json({
          error: guardianSchemaMissing(ledger.error.message) ? '保護者用テーブルが未作成です。SQLを実行してください。' : ledger.error.message,
        }, { status: guardianSchemaMissing(ledger.error.message) ? 503 : 500 });
      }
      pointBalance = (ledger.data || []).reduce((sum, row) => sum + Number(row.delta || 0), 0);
    } else {
      return NextResponse.json({ error: balanceResult.error.message }, { status: 500 });
    }
  } else {
    pointBalance = Number(balanceResult.data?.[0]?.balance || 0);
  }

  const logs = await auth.admin
    .from('student_attendance_logs')
    .select('id,event_type,event_date_jst,source,scanned_at,branch_id')
    .eq('student_id', auth.student.id)
    .order('scanned_at', { ascending: false })
    .limit(60);
  if (logs.error) {
    return NextResponse.json({
      error: guardianSchemaMissing(logs.error.message) ? '保護者用テーブルが未作成です。SQLを実行してください。' : logs.error.message,
    }, { status: guardianSchemaMissing(logs.error.message) ? 503 : 500 });
  }

  const history = (logs.data || []).map((row) => ({
    id: text(row.id),
    event_type: text(row.event_type) === 'out' ? 'out' : 'in',
    event_date_jst: text(row.event_date_jst),
    source: text(row.source) === 'manual' ? 'manual' : 'qr',
    scanned_at: text(row.scanned_at),
    branch_id: text(row.branch_id),
  }));
  const today = todayJst();
  const todayLogs = history.filter((row) => row.event_date_jst === today);
  const latestToday = todayLogs[0] || null;

  return NextResponse.json({
    student: auth.student,
    point_balance: pointBalance,
    today: {
      date_jst: today,
      status: latestToday ? latestToday.event_type : 'none',
      last_event_at: latestToday?.scanned_at || null,
    },
    attendance: history,
  });
}
