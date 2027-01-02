import { createHash, randomBytes } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  attendanceReferenceKey,
  csvReferenceKey,
  decideAttendance,
  isIsoDate,
  normalizePointCategory,
  parsePointDelta,
  pointTitleHashSource,
  todayJst,
  type PointCsvCategory,
} from '@/lib/attendanceLogic';
import { kioskSchemaMissing } from '@/lib/kioskAuth';
import { notifyGuardiansOfAttendance } from '@/lib/webPush';

export type AttendanceStudent = {
  id: string;
  name: string;
  grade: string;
  branch_id: string;
  is_pending_delete: boolean;
};

export type AttendanceRecordResult =
  | { status: 'duplicate'; student: AttendanceStudent }
  | { status: 'rejected'; error: string; httpStatus: number }
  | {
      status: 'recorded';
      student: AttendanceStudent;
      eventType: 'in' | 'out';
      awardedPoints: number;
      pointBalance: number;
      scannedAt: string;
    };

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function createQrToken(): string {
  return `ylog_qr_${randomBytes(16).toString('hex')}`;
}

export function hashTitle(title: string): string {
  return createHash('sha256').update(pointTitleHashSource(title)).digest('hex').slice(0, 16);
}

export function schemaErrorMessage(message: string): string {
  return kioskSchemaMissing(message) ? '出退用テーブルが未作成です。SQLを実行してください。' : message;
}

export async function loadAttendanceStudent(
  admin: SupabaseClient,
  studentId: string,
): Promise<{ student: AttendanceStudent } | { error: string; httpStatus: number }> {
  const wanted = text(studentId);
  if (!wanted) return { error: '生徒が指定されていません。', httpStatus: 400 };
  const exact = await admin
    .from('students')
    .select('id,name,grade,branch_id,is_pending_delete')
    .eq('id', wanted)
    .limit(1);
  if (exact.error) return { error: exact.error.message, httpStatus: 500 };
  let row = exact.data?.[0] as Record<string, unknown> | undefined;
  if (!row?.id) {
    const all = await admin.from('students').select('id,name,grade,branch_id,is_pending_delete');
    if (all.error) return { error: all.error.message, httpStatus: 500 };
    row = (all.data || []).find((item) => text(item.id).toLowerCase() === wanted.toLowerCase()) as Record<string, unknown> | undefined;
  }
  if (!row?.id) return { error: '生徒が見つかりません。', httpStatus: 404 };
  return {
    student: {
      id: text(row.id),
      name: text(row.name) || '名前未設定',
      grade: text(row.grade),
      branch_id: text(row.branch_id),
      is_pending_delete: row.is_pending_delete === true,
    },
  };
}

export async function getPointBalance(admin: SupabaseClient, studentId: string): Promise<{ balance: number } | { error: string }> {
  const view = await admin.from('student_point_balances').select('balance').eq('student_id', studentId).limit(1);
  if (!view.error) return { balance: Number(view.data?.[0]?.balance || 0) };
  const ledger = await admin.from('point_ledger').select('delta').eq('student_id', studentId);
  if (ledger.error) return { error: ledger.error.message };
  return { balance: (ledger.data || []).reduce((sum, row) => sum + Number(row.delta || 0), 0) };
}

export async function getOrCreateStudentQrToken(
  admin: SupabaseClient,
  studentId: string,
): Promise<{ qrToken: string } | { error: string }> {
  const existing = await admin.from('student_qr_tokens').select('qr_token').eq('student_id', studentId).limit(1);
  if (existing.error) return { error: existing.error.message };
  const current = text(existing.data?.[0]?.qr_token);
  if (current) return { qrToken: current };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const raced = await admin.from('student_qr_tokens').select('qr_token').eq('student_id', studentId).limit(1);
    if (raced.error) return { error: raced.error.message };
    const racedToken = text(raced.data?.[0]?.qr_token);
    if (racedToken) return { qrToken: racedToken };

    const qrToken = createQrToken();
    const inserted = await admin.from('student_qr_tokens').insert({ student_id: studentId, qr_token: qrToken }).select('qr_token').limit(1);
    if (!inserted.error && text(inserted.data?.[0]?.qr_token)) return { qrToken: text(inserted.data?.[0]?.qr_token) };
    const message = inserted.error?.message || '';
    if (!/duplicate|unique/i.test(message)) return { error: message || 'QRトークンを発行できませんでした。' };
  }
  const again = await admin.from('student_qr_tokens').select('qr_token').eq('student_id', studentId).limit(1);
  const token = text(again.data?.[0]?.qr_token);
  if (token) return { qrToken: token };
  return { error: 'QRトークンを発行できませんでした。' };
}

export async function recordAttendance(
  admin: SupabaseClient,
  input: {
    studentId: string;
    branchId: string;
    source: 'qr' | 'manual';
    kioskDeviceId?: string | null;
    staffId?: string | null;
    notifyGuardians?: boolean;
  },
): Promise<AttendanceRecordResult> {
  const loaded = await loadAttendanceStudent(admin, input.studentId);
  if ('error' in loaded) return { status: 'rejected', error: loaded.error, httpStatus: loaded.httpStatus };
  const student = loaded.student;
  if (student.is_pending_delete) {
    return { status: 'rejected', error: '退塾予定の生徒は打刻できません。', httpStatus: 403 };
  }
  if (text(input.branchId) && student.branch_id !== text(input.branchId)) {
    return { status: 'rejected', error: 'この校舎の生徒ではありません。', httpStatus: 403 };
  }

  const today = todayJst();
  const latest = await admin
    .from('student_attendance_logs')
    .select('event_type,event_date_jst,scanned_at')
    .eq('student_id', student.id)
    .order('scanned_at', { ascending: false })
    .limit(1);
  if (latest.error) return { status: 'rejected', error: latest.error.message, httpStatus: kioskSchemaMissing(latest.error.message) ? 503 : 500 };

  const lastScanAt = text(latest.data?.[0]?.scanned_at) || null;
  const todayLogs = await admin
    .from('student_attendance_logs')
    .select('event_type,scanned_at')
    .eq('student_id', student.id)
    .eq('event_date_jst', today)
    .order('scanned_at', { ascending: false })
    .limit(1);
  if (todayLogs.error) return { status: 'rejected', error: todayLogs.error.message, httpStatus: kioskSchemaMissing(todayLogs.error.message) ? 503 : 500 };
  const todayLatestRaw = text(todayLogs.data?.[0]?.event_type);
  const todayLatestType = todayLatestRaw === 'in' || todayLatestRaw === 'out' ? todayLatestRaw : null;

  const decided = decideAttendance({ lastScanAt, todayLatestType });
  if (decided.status === 'duplicate') return { status: 'duplicate', student };

  const scannedAt = new Date().toISOString();
  const inserted = await admin.from('student_attendance_logs').insert({
    student_id: student.id,
    branch_id: student.branch_id,
    event_type: decided.eventType,
    event_date_jst: today,
    source: input.source,
    kiosk_device_id: input.kioskDeviceId || null,
    staff_id: input.staffId || null,
    scanned_at: scannedAt,
  });
  if (inserted.error) {
    return { status: 'rejected', error: inserted.error.message, httpStatus: kioskSchemaMissing(inserted.error.message) ? 503 : 500 };
  }

  if (input.notifyGuardians !== false) {
    try {
      await notifyGuardiansOfAttendance(admin, {
        studentId: student.id,
        studentName: student.name,
        branchName: student.branch_id,
        eventType: decided.eventType,
        scannedAt,
      });
    } catch {
      // Attendance recording must succeed even if guardian push fails.
    }
  }

  let awardedPoints = 0;
  if (decided.eventType === 'in') {
    const ledger = await admin.from('point_ledger').insert({
      student_id: student.id,
      delta: 2,
      category: 'attendance',
      title: '出席ポイント',
      event_date_jst: today,
      reference_key: attendanceReferenceKey(student.id, today),
      created_by: input.staffId || input.kioskDeviceId || student.id,
    });
    if (!ledger.error) awardedPoints = 2;
    else if (ledger.error.code !== '23505' && !/duplicate|unique/i.test(ledger.error.message)) {
      return { status: 'rejected', error: ledger.error.message, httpStatus: kioskSchemaMissing(ledger.error.message) ? 503 : 500 };
    }
  }

  const balance = await getPointBalance(admin, student.id);
  return {
    status: 'recorded',
    student,
    eventType: decided.eventType,
    awardedPoints,
    pointBalance: 'error' in balance ? 0 : balance.balance,
    scannedAt,
  };
}

export function resolveCsvReferenceKey(
  studentId: string,
  dateJst: string,
  category: PointCsvCategory,
  title: string,
  givenKey: string,
): string {
  const custom = text(givenKey);
  if (custom) return custom;
  return csvReferenceKey(studentId, dateJst, category, title, hashTitle(title));
}

export function validatePointCsvRow(input: {
  studentId: string;
  deltaRaw: unknown;
  categoryRaw: unknown;
  title: string;
  dateJst: string;
}): { ok: true; delta: number; category: PointCsvCategory; title: string; dateJst: string } | { ok: false; error: string } {
  if (!text(input.studentId)) return { ok: false, error: '独自IDが空です。' };
  const delta = parsePointDelta(input.deltaRaw);
  if (delta == null) return { ok: false, error: 'ポイント増減は0以外の整数にしてください。' };
  const category = normalizePointCategory(input.categoryRaw);
  if (!category) return { ok: false, error: '種別が不正です。' };
  const title = text(input.title);
  if (!title) return { ok: false, error: 'タイトルが空です。' };
  const dateJst = text(input.dateJst) || todayJst();
  if (!isIsoDate(dateJst)) return { ok: false, error: '対象日は YYYY-MM-DD にしてください。' };
  return { ok: true, delta, category, title, dateJst };
}
