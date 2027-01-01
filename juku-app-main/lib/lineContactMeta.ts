export const LINE_STATUS_VALUES = ['塾生', '卒塾・退塾', '講師', '外部'] as const;
export const LINE_KIND_VALUES = ['student', 'guardian', 'other'] as const;
export const LINE_GRADE_FILTERS = ['高１', '高２', '高３', '高卒', '講師'] as const;

export type LineStatusValue = typeof LINE_STATUS_VALUES[number];
export type LineKindValue = typeof LINE_KIND_VALUES[number];

export type LineKindStudent = {
  relation_type: 'student' | 'guardian';
  grade?: string;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function isLineStatus(value: string): value is LineStatusValue {
  return (LINE_STATUS_VALUES as readonly string[]).includes(value);
}

export function isLineKind(value: string): value is LineKindValue {
  return (LINE_KIND_VALUES as readonly string[]).includes(value);
}

export function normalizeLineStatus(raw: unknown, linked: boolean): string {
  const status = text(raw);
  if (isLineStatus(status)) return status;
  if (status === '体験') return '外部';
  if (!status) return linked ? '塾生' : '外部';
  return status;
}

export function contactKind(students: LineKindStudent[]): LineKindValue {
  if (students.some((student) => student.relation_type === 'guardian') && !students.some((student) => student.relation_type === 'student')) {
    return 'guardian';
  }
  if (students.some((student) => student.relation_type === 'student')) return 'student';
  if (students.some((student) => student.relation_type === 'guardian')) return 'guardian';
  return 'other';
}

export function contactKindLabel(kind: LineKindValue): string {
  if (kind === 'guardian') return '保護者';
  if (kind === 'student') return '生徒';
  return 'その他';
}

export function parseLineKind(value: unknown): LineKindValue | 'all' {
  const raw = text(value);
  if (raw === 'student' || raw === '生徒') return 'student';
  if (raw === 'guardian' || raw === '保護者') return 'guardian';
  if (raw === 'other' || raw === 'その他' || raw === 'external' || raw === '外部') return 'other';
  if (raw === 'linked' || raw === '連携済') return 'student';
  return 'all';
}

export function normalizeGrade(value: unknown): string {
  const grade = text(value);
  return grade === '既卒' ? '高卒' : grade;
}

export function matchesGradeFilter(
  filterGrade: string,
  status: string,
  students: Array<{ grade: string }>,
): boolean {
  const wanted = normalizeGrade(filterGrade);
  if (!wanted) return true;
  if (wanted === '講師') return status === '講師';
  return students.some((student) => normalizeGrade(student.grade) === wanted);
}

export function shouldPromoteLinkedStatus(raw: unknown): boolean {
  const status = text(raw);
  return !status || status === '外部' || status === '体験';
}
