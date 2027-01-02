import { NextResponse } from 'next/server';
import { recordAttendance, schemaErrorMessage } from '@/lib/attendancePoints';
import { requireKioskDevice } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const auth = await requireKioskDevice(request);
  if ('error' in auth) return auth.error;
  let body: { studentId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const studentId = text(body.studentId);
  if (!studentId) return NextResponse.json({ error: '生徒を選択してください。' }, { status: 400 });

  const recorded = await recordAttendance(auth.admin, {
    studentId,
    branchId: auth.device.branch_id,
    source: 'manual',
    kioskDeviceId: auth.device.id,
    staffId: null,
  });
  if (recorded.status === 'rejected') {
    return NextResponse.json({ error: schemaErrorMessage(recorded.error) }, { status: recorded.httpStatus });
  }
  if (recorded.status === 'duplicate') {
    return NextResponse.json({ status: 'duplicate', student_name: recorded.student.name });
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
