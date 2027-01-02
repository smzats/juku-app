import { NextResponse } from 'next/server';
import { loadAttendanceStudent, recordAttendance, schemaErrorMessage } from '@/lib/attendancePoints';
import { requireAttendanceStaff, studentInScope } from '@/lib/attendanceStaff';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  let body: { studentId?: unknown; notifyGuardians?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const studentId = text(body.studentId);
  if (!studentId) return NextResponse.json({ error: '生徒を選択してください。' }, { status: 400 });

  const loaded = await loadAttendanceStudent(auth.admin, studentId);
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.httpStatus });
  if (!studentInScope(loaded.student.branch_id, auth.role === 'teacher' ? auth.campus : null)) {
    return NextResponse.json({ error: '担当校舎以外は操作できません。' }, { status: 403 });
  }

  const recorded = await recordAttendance(auth.admin, {
    studentId: loaded.student.id,
    branchId: loaded.student.branch_id,
    source: 'manual',
    kioskDeviceId: null,
    staffId: auth.callerId,
    notifyGuardians: body.notifyGuardians !== false,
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
