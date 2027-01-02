export const DUPLICATE_SCAN_MS = 3 * 60 * 1000;
export const ATTENDANCE_POINTS = 2;

export const POINT_CSV_HEADERS = [
  '独自ID',
  '氏名',
  '校舎',
  '学年',
  'ポイント増減',
  '種別',
  'タイトル',
  '対象日',
  '重複防止キー',
  'メモ',
] as const;

export const POINT_CSV_CATEGORIES = ['course', 'referral', 'bonus', 'adjustment'] as const;
export type PointCsvCategory = (typeof POINT_CSV_CATEGORIES)[number];

const CATEGORY_ALIASES: Record<string, PointCsvCategory> = {
  course: 'course',
  講習参加: 'course',
  講習: 'course',
  referral: 'referral',
  友人紹介: 'referral',
  紹介: 'referral',
  bonus: 'bonus',
  特典: 'bonus',
  adjustment: 'adjustment',
  手動補正: 'adjustment',
  補正: 'adjustment',
};

export function todayJst(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function monthJst(now = new Date()): string {
  return todayJst(now).slice(0, 7);
}

export function attendanceReferenceKey(studentId: string, dateJst: string): string {
  return `att:${studentId}:${dateJst}`;
}

export function decideAttendance(input: {
  lastScanAt: string | null;
  todayLatestType: 'in' | 'out' | null;
  now?: Date;
}): { status: 'duplicate' } | { status: 'ok'; eventType: 'in' | 'out' } {
  const now = input.now || new Date();
  if (input.lastScanAt) {
    const last = Date.parse(input.lastScanAt);
    if (Number.isFinite(last) && now.getTime() - last < DUPLICATE_SCAN_MS && now.getTime() >= last) {
      return { status: 'duplicate' };
    }
  }
  if (!input.todayLatestType) return { status: 'ok', eventType: 'in' };
  return { status: 'ok', eventType: input.todayLatestType === 'in' ? 'out' : 'in' };
}

export function awardedPointsForEvent(eventType: 'in' | 'out', alreadyAwarded: boolean): number {
  if (eventType !== 'in') return 0;
  return alreadyAwarded ? 0 : ATTENDANCE_POINTS;
}

export function normalizePointCategory(value: unknown): PointCsvCategory | null {
  const key = value == null ? '' : String(value).trim();
  return CATEGORY_ALIASES[key] || CATEGORY_ALIASES[key.toLowerCase()] || null;
}

export function parsePointDelta(value: unknown): number | null {
  const raw = value == null ? '' : String(value).trim().replace(/,/g, '');
  if (!/^[+-]?\d+$/.test(raw)) return null;
  const delta = Number(raw);
  if (!Number.isInteger(delta) || delta === 0) return null;
  return delta;
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function csvReferenceKey(studentId: string, dateJst: string, category: string, title: string, hashHex: string): string {
  return `csv:${studentId}:${dateJst}:${category}:${hashHex}`;
}

export function pointTitleHashSource(title: string): string {
  return title.trim();
}
