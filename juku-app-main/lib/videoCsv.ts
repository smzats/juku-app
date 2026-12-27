export const VIDEO_TERMS = [
  { id: 'regular', label: '通常' },
  { id: 'spring', label: '春期講習' },
  { id: 'summer', label: '夏期講習' },
  { id: 'winter', label: '冬期講習' },
  { id: 'special', label: 'その他' },
] as const;

const TERM_ALIASES: Record<string, string> = {
  regular: 'regular',
  spring: 'spring',
  summer: 'summer',
  winter: 'winter',
  special: 'special',
  通常: 'regular',
  春期: 'spring',
  春期講習: 'spring',
  夏期: 'summer',
  夏期講習: 'summer',
  冬期: 'winter',
  冬期講習: 'winter',
  その他: 'special',
  特別: 'special',
};

export function termLabel(term: string): string {
  return VIDEO_TERMS.find((item) => item.id === term)?.label || term;
}

export function termFromInput(value: string): string {
  return TERM_ALIASES[value.trim()] || '';
}

export function normalizeGrade(value: string): string {
  return value
    .replace(/[\s\u3000]/g, '')
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
    .replace(/高校/g, '高')
    .replace(/中学/g, '中');
}

export function gradesMatch(left: string, right: string): boolean {
  return normalizeGrade(left) === normalizeGrade(right);
}

const GRADE_ORDER = ['中1', '中2', '中3', '高1', '高2', '高3', '既卒'];

export function buildGradeOptions(studentGrades: string[], playlistGrades: string[] = []): string[] {
  const labels = new Map<string, string>();
  const remember = (raw: string, overwrite: boolean) => {
    const label = raw.trim();
    const key = normalizeGrade(label);
    if (!key) return;
    if (overwrite || !labels.has(key)) labels.set(key, label);
  };
  playlistGrades.forEach((grade) => remember(grade, false));
  studentGrades.forEach((grade) => remember(grade, true));
  return Array.from(labels.values()).sort((left, right) => {
    const leftIndex = GRADE_ORDER.indexOf(normalizeGrade(left));
    const rightIndex = GRADE_ORDER.indexOf(normalizeGrade(right));
    const leftRank = leftIndex === -1 ? GRADE_ORDER.length : leftIndex;
    const rightRank = rightIndex === -1 ? GRADE_ORDER.length : rightIndex;
    if (leftRank !== rightRank) return leftRank - rightRank;
    return left.localeCompare(right, 'ja');
  });
}

export function resolveGradeOption(value: string, options: string[]): string {
  return options.find((option) => gradesMatch(option, value)) || '';
}

export const ENROLLMENT_RESERVED_HEADERS = ['student_id', 'name', 'branch_id', 'grade'] as const;

export function courseCodeFromHeader(header: string): string {
  const text = header.trim();
  const fullWidth = text.indexOf('：');
  const halfWidth = text.indexOf(':');
  const indexes = [fullWidth, halfWidth].filter((index) => index > 0);
  if (indexes.length === 0) return text;
  return text.slice(0, Math.min(...indexes)).trim();
}

export function enrollmentHeader(courseCode: string, title: string, branchId?: string): string {
  const label = branchId ? `${title}（${branchId}）` : title;
  return `${courseCode}：${label}`;
}

export function csvEscape(value: unknown): string {
  const text = value == null ? '' : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function csvResponse(filename: string, rows: string[][]): Response {
  const body = `\uFEFF${rows.map((row) => row.map(csvEscape).join(',')).join('\r\n')}`;
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
