import { NextResponse } from 'next/server';
import { requireStudent } from '@/lib/adminVideoAuth';
import { getOrCreateStudentQrToken, getPointBalance, loadAttendanceStudent, schemaErrorMessage } from '@/lib/attendancePoints';
import { kioskSchemaMissing } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireStudent(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadAttendanceStudent(auth.admin, auth.studentId);
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.httpStatus });
  if (loaded.student.is_pending_delete) {
    return NextResponse.json({ error: 'このアカウントでは受付QRを表示できません。' }, { status: 403 });
  }

  const qr = await getOrCreateStudentQrToken(auth.admin, loaded.student.id);
  if ('error' in qr) {
    return NextResponse.json({
      error: kioskSchemaMissing(qr.error) ? '固定QR用テーブルが未作成です。SQLを実行してください。' : qr.error,
    }, { status: kioskSchemaMissing(qr.error) ? 503 : 500 });
  }

  const balance = await getPointBalance(auth.admin, loaded.student.id);
  if ('error' in balance) {
    return NextResponse.json({ error: schemaErrorMessage(balance.error) }, { status: kioskSchemaMissing(balance.error) ? 503 : 500 });
  }

  const logs = await auth.admin
    .from('student_attendance_logs')
    .select('id,event_type,event_date_jst,source,scanned_at')
    .eq('student_id', loaded.student.id)
    .order('scanned_at', { ascending: false })
    .limit(30);
  if (logs.error) {
    return NextResponse.json({ error: schemaErrorMessage(logs.error.message) }, { status: kioskSchemaMissing(logs.error.message) ? 503 : 500 });
  }

  const points = await auth.admin
    .from('point_ledger')
    .select('id,delta,category,title,event_date_jst,created_at')
    .eq('student_id', loaded.student.id)
    .order('created_at', { ascending: false })
    .limit(50);
  if (points.error) {
    return NextResponse.json({ error: schemaErrorMessage(points.error.message) }, { status: kioskSchemaMissing(points.error.message) ? 503 : 500 });
  }

  return NextResponse.json({
    student: {
      id: loaded.student.id,
      name: loaded.student.name,
      grade: loaded.student.grade,
      branch_id: loaded.student.branch_id,
    },
    qr_token: qr.qrToken,
    point_balance: balance.balance,
    attendance: (logs.data || []).map((row) => ({
      id: text(row.id),
      event_type: text(row.event_type) === 'out' ? 'out' : 'in',
      event_date_jst: text(row.event_date_jst),
      source: text(row.source) === 'manual' ? 'manual' : 'qr',
      scanned_at: text(row.scanned_at),
    })),
    points: (points.data || []).map((row) => ({
      id: text(row.id),
      delta: Number(row.delta || 0),
      category: text(row.category),
      title: text(row.title),
      event_date_jst: text(row.event_date_jst),
      created_at: text(row.created_at),
    })),
  });
}
