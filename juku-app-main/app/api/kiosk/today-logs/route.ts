import { NextResponse } from 'next/server';
import { todayJst } from '@/lib/attendanceLogic';
import { kioskSchemaMissing, requireKioskDevice } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireKioskDevice(request);
  if ('error' in auth) return auth.error;

  const listed = await auth.admin
    .from('student_attendance_logs')
    .select('id,student_id,event_type,source,scanned_at,kiosk_device_id')
    .eq('branch_id', auth.device.branch_id)
    .eq('event_date_jst', todayJst())
    .order('scanned_at', { ascending: false });
  if (listed.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(listed.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : listed.error.message,
    }, { status: kioskSchemaMissing(listed.error.message) ? 503 : 500 });
  }

  const rows = listed.data || [];
  const visible = rows.slice(0, 100);
  const studentIds: string[] = [];
  const deviceIds: string[] = [];
  for (const row of visible) {
    const studentId = text(row.student_id);
    const deviceId = text(row.kiosk_device_id);
    if (studentId && !studentIds.includes(studentId)) studentIds.push(studentId);
    if (deviceId && !deviceIds.includes(deviceId)) deviceIds.push(deviceId);
  }

  const students = studentIds.length
    ? await auth.admin.from('students').select('id,name,grade').in('id', studentIds)
    : { data: [], error: null };
  if (students.error) return NextResponse.json({ error: students.error.message }, { status: 500 });
  const studentMap = new Map((students.data || []).map((row) => [text(row.id), row]));

  const devices = deviceIds.length
    ? await auth.admin.from('kiosk_devices').select('id,device_name').in('id', deviceIds)
    : { data: [], error: null };
  const deviceMap = new Map<string, string>();
  if (!devices.error) {
    for (const row of devices.data || []) deviceMap.set(text(row.id), text(row.device_name));
  }

  const logs = visible.map((row) => ({
    id: text(row.id),
    scannedAt: text(row.scanned_at),
    eventType: text(row.event_type) === 'out' ? 'out' : 'in',
    grade: text(studentMap.get(text(row.student_id))?.grade),
    studentName: text(studentMap.get(text(row.student_id))?.name) || '名前未設定',
    isManual: text(row.source) === 'manual',
    deviceName: deviceMap.get(text(row.kiosk_device_id)) || '',
  }));
  const uniqueIds: string[] = [];
  for (const row of rows) {
    const studentId = text(row.student_id);
    if (studentId && !uniqueIds.includes(studentId)) uniqueIds.push(studentId);
  }

  return NextResponse.json({
    summary: {
      inCount: rows.filter((row) => text(row.event_type) === 'in').length,
      outCount: rows.filter((row) => text(row.event_type) === 'out').length,
      uniqueStudentCount: uniqueIds.length,
    },
    logs,
  });
}
