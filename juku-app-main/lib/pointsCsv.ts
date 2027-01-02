import Papa from 'papaparse';
import { POINT_CSV_HEADERS } from '@/lib/attendanceLogic';
import { decodeCsvBytes } from '@/lib/lineMergeCsv';

export type PointCsvRow = {
  rowNumber: number;
  studentId: string;
  name: string;
  branchId: string;
  grade: string;
  deltaRaw: string;
  categoryRaw: string;
  title: string;
  dateJst: string;
  referenceKey: string;
  note: string;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function parsePointCsvBytes(buffer: ArrayBuffer): { encoding: 'utf-8' | 'shift_jis'; rows: PointCsvRow[]; error: string | null } {
  const decoded = decodeCsvBytes(buffer);
  const parsed = Papa.parse<string[]>(decoded.text.replace(/^\uFEFF/, ''), {
    header: false,
    skipEmptyLines: false,
  });
  const table = (parsed.data || []).filter((row) => Array.isArray(row));
  const headerRow = (table[0] || []).map((cell) => text(cell));
  for (const header of POINT_CSV_HEADERS) {
    if (!headerRow.includes(header)) {
      return { encoding: decoded.encoding, rows: [], error: `CSVの見出しに「${header}」がありません。` };
    }
  }
  const index = Object.fromEntries(POINT_CSV_HEADERS.map((header) => [header, headerRow.indexOf(header)])) as Record<(typeof POINT_CSV_HEADERS)[number], number>;
  const rows: PointCsvRow[] = [];
  for (let i = 1; i < table.length; i += 1) {
    const line = table[i] || [];
    const studentId = text(line[index['独自ID']]);
    const deltaRaw = text(line[index['ポイント増減']]);
    const title = text(line[index['タイトル']]);
    if (!studentId && !deltaRaw && !title) continue;
    rows.push({
      rowNumber: i + 1,
      studentId,
      name: text(line[index['氏名']]),
      branchId: text(line[index['校舎']]),
      grade: text(line[index['学年']]),
      deltaRaw,
      categoryRaw: text(line[index['種別']]),
      title,
      dateJst: text(line[index['対象日']]),
      referenceKey: text(line[index['重複防止キー']]),
      note: text(line[index['メモ']]),
    });
  }
  return { encoding: decoded.encoding, rows, error: null };
}
