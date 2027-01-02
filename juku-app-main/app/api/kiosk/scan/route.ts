import { NextResponse } from 'next/server';
import { recordAttendance, schemaErrorMessage } from '@/lib/attendancePoints';
import { kioskSchemaMissing, requireKioskDevice } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const auth = await requireKioskDevice(request);
  if ('error' in auth) return auth.error;

  let body: { qrToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const qrToken = text(body.qrToken);
  if (!qrToken) return NextResponse.json({ error: 'QRを読み取れませんでした。' }, { status: 400 });

  const found = await auth.admin.from('student_qr_tokens').select('student_id,qr_token').eq('qr_token', qrToken).limit(1);
  if (found.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(found.error.message) ? '固定QR用テーブルが未作成です。SQLを実行してください。' : found.error.message,
    }, { status: kioskSchemaMissing(found.error.message) ? 503 : 500 });
  }
  const studentId = text(found.data?.[0]?.student_id);
  if (!studentId) return NextResponse.json({ error: 'このQRは使えません。' }, { status: 404 });

  const recorded = await recordAttendance(auth.admin, {
    studentId,
    branchId: auth.device.branch_id,
    source: 'qr',
    kioskDeviceId: auth.device.id,
    staffId: null,
  });
  if (recorded.status === 'rejected') {
    return NextResponse.json({ error: schemaErrorMessage(recorded.error) }, { status: recorded.httpStatus });
  }
  if (recorded.status === 'duplicate') {
    return NextResponse.json({
      status: 'duplicate',
      student_name: recorded.student.name,
    });
  }
  return NextResponse.json({
    status: 'recorded',
    student_name: recorded.student.name,
    event_type: recorded.eventType,
    awarded_points: recorded.awardedPoints,
    point_balance: recorded.pointBalance,
    scanned_at: recorded.scannedAt,
  });
}
