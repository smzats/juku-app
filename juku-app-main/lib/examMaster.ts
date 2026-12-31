import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/examAuth';
import { isSelectionType, type CategoryFilter, type SelectionFilter } from '@/lib/examTypes';
import {
  MASTER_BOOL_COLUMNS,
  MASTER_DATE_COLUMNS,
  MASTER_FIELD_LABELS,
  MASTER_MIN_GPA_MAX,
  MASTER_MIN_GPA_MIN,
  MASTER_PAGE_SIZE,
  MASTER_RAW_COLUMNS,
  type ExamMasterRow,
  type MasterEditableColumn,
} from '@/lib/examMasterFields';

export {
  MASTER_BOOL_COLUMNS,
  MASTER_DATE_COLUMNS,
  MASTER_FIELD_LABELS,
  MASTER_MIN_GPA_MAX,
  MASTER_MIN_GPA_MIN,
  MASTER_PAGE_SIZE,
  MASTER_RAW_COLUMNS,
  type ExamMasterRow,
  type MasterEditableColumn,
};

export const MASTER_SELECT_COLUMNS = [
  'id,university_id,fiscal_year,faculty,department,selection_type,schedule_name,method_name,capacity',
  'app_start_date,app_start_raw,app_deadline_date,app_deadline_raw,deadline_rule',
  'exam_date_1,exam_date_1_raw,exam_date_2,exam_date_2_raw,result_date,result_date_raw',
  'procedure_1_date,procedure_1_raw,procedure_2_date,procedure_2_raw,schedule_remarks',
  'is_sengan,is_heigan_ok,requires_kyote,min_gpa,gpa_raw,custom_url',
].join(',');

const MASTER_INDEX_COLUMNS = 'id,university_id,fiscal_year,faculty,department,selection_type,schedule_name,method_name';
const CACHE_MS = 5 * 60_000;

type UniversityIndexRow = {
  id: string;
  name: string;
  category: string;
};

type ExamIndexRow = {
  id: string;
  university_id: string;
  fiscal_year: number | null;
  faculty: string | null;
  department: string | null;
  selection_type: string | null;
  schedule_name: string | null;
  method_name: string | null;
};

type MasterIndexCache = {
  at: number;
  universities: UniversityIndexRow[];
  exams: ExamIndexRow[];
};

let masterIndexCache: MasterIndexCache | null = null;

export function invalidateExamMasterCache() {
  masterIndexCache = null;
}

export function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function includesJa(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function compareJa(a: string, b: string): number {
  return a.localeCompare(b, 'ja');
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function normalizeDate(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  return raw.slice(0, 10);
}

function categoryMatches(category: string, filter: CategoryFilter): boolean {
  if (filter === 'すべて') return true;
  if (filter === '国公立') return category === '国立' || category === '公立';
  return category === '私立';
}

function parseCategory(value: string): CategoryFilter {
  return value === '国公立' || value === '私立' ? value : 'すべて';
}

function parseSelection(value: string): SelectionFilter {
  return isSelectionType(value) ? value : 'すべて';
}

function parsePage(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.floor(parsed);
}

function parseFiscalYear(value: string | null): number | null {
  if (value == null || value.trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.floor(parsed);
}

async function loadMasterIndex(admin: SupabaseClient): Promise<MasterIndexCache | { error: string }> {
  if (masterIndexCache && Date.now() - masterIndexCache.at < CACHE_MS) return masterIndexCache;

  const universities = await fetchAllRows<UniversityIndexRow>(admin, 'universities', 'id,name,category');
  if (universities.error) return { error: universities.error };

  const exams = await fetchAllRows<ExamIndexRow>(admin, 'universities_exams', MASTER_INDEX_COLUMNS);
  if (exams.error) return { error: exams.error };

  masterIndexCache = {
    at: Date.now(),
    universities: universities.rows,
    exams: exams.rows,
  };
  return masterIndexCache;
}

function normalizeMasterRow(
  row: Record<string, unknown>,
  university: UniversityIndexRow | undefined,
): ExamMasterRow {
  return {
    id: text(row.id),
    university_id: text(row.university_id),
    university_name: text(university?.name),
    university_category: text(university?.category),
    fiscal_year: row.fiscal_year == null || row.fiscal_year === '' ? null : Number(row.fiscal_year),
    faculty: text(row.faculty),
    department: text(row.department),
    selection_type: text(row.selection_type),
    schedule_name: text(row.schedule_name),
    method_name: text(row.method_name),
    capacity: text(row.capacity),
    custom_url: text(row.custom_url) || null,
    is_sengan: typeof row.is_sengan === 'boolean' ? row.is_sengan : null,
    is_heigan_ok: typeof row.is_heigan_ok === 'boolean' ? row.is_heigan_ok : null,
    requires_kyote: typeof row.requires_kyote === 'boolean' ? row.requires_kyote : null,
    min_gpa: row.min_gpa == null || row.min_gpa === '' ? null : Number(row.min_gpa),
    gpa_raw: text(row.gpa_raw),
    app_start_date: normalizeDate(row.app_start_date),
    app_start_raw: text(row.app_start_raw),
    app_deadline_date: normalizeDate(row.app_deadline_date),
    app_deadline_raw: text(row.app_deadline_raw),
    deadline_rule: text(row.deadline_rule),
    exam_date_1: normalizeDate(row.exam_date_1),
    exam_date_1_raw: text(row.exam_date_1_raw),
    exam_date_2: normalizeDate(row.exam_date_2),
    exam_date_2_raw: text(row.exam_date_2_raw),
    result_date: normalizeDate(row.result_date),
    result_date_raw: text(row.result_date_raw),
    procedure_1_date: normalizeDate(row.procedure_1_date),
    procedure_1_raw: text(row.procedure_1_raw),
    procedure_2_date: normalizeDate(row.procedure_2_date),
    procedure_2_raw: text(row.procedure_2_raw),
    schedule_remarks: text(row.schedule_remarks),
  };
}

export async function listExamMasterRows(
  admin: SupabaseClient,
  searchParams: URLSearchParams,
): Promise<{ rows: ExamMasterRow[]; total: number; page: number; pageSize: number; fiscalYears: number[] } | { error: string }> {
  const index = await loadMasterIndex(admin);
  if ('error' in index) return index;

  const q = text(searchParams.get('q'));
  const category = parseCategory(text(searchParams.get('category')) || 'すべて');
  const selectionType = parseSelection(text(searchParams.get('selection_type')) || 'すべて');
  const fiscalYear = parseFiscalYear(searchParams.get('fiscal_year'));
  const page = parsePage(searchParams.get('page'));
  const universityById = new Map(index.universities.map((item) => [text(item.id), item]));
  const fiscalYears = [...new Set(index.exams.map((exam) => Number(exam.fiscal_year)).filter((year) => Number.isFinite(year)))].sort((a, b) => a - b);

  const filtered = index.exams
    .map((exam) => {
      const university = universityById.get(text(exam.university_id));
      return {
        exam,
        universityName: text(university?.name),
        universityCategory: text(university?.category),
      };
    })
    .filter(({ exam, universityName, universityCategory }) => {
      if (!categoryMatches(universityCategory, category)) return false;
      if (selectionType !== 'すべて' && text(exam.selection_type) !== selectionType) return false;
      if (fiscalYear != null && Number(exam.fiscal_year) !== fiscalYear) return false;
      if (!q) return true;
      return includesJa(universityName, q) || includesJa(text(exam.faculty), q) || includesJa(text(exam.department), q);
    })
    .sort((a, b) => {
      const name = compareJa(a.universityName, b.universityName);
      if (name !== 0) return name;
      const faculty = compareJa(text(a.exam.faculty), text(b.exam.faculty));
      if (faculty !== 0) return faculty;
      const department = compareJa(text(a.exam.department), text(b.exam.department));
      if (department !== 0) return department;
      const selection = compareJa(text(a.exam.selection_type), text(b.exam.selection_type));
      if (selection !== 0) return selection;
      const method = compareJa(text(a.exam.method_name), text(b.exam.method_name));
      if (method !== 0) return method;
      return compareJa(text(a.exam.id), text(b.exam.id));
    });

  const start = (page - 1) * MASTER_PAGE_SIZE;
  const pageItems = filtered.slice(start, start + MASTER_PAGE_SIZE);
  const ids = pageItems.map((item) => text(item.exam.id)).filter(Boolean);
  if (ids.length === 0) {
    return { rows: [], total: filtered.length, page, pageSize: MASTER_PAGE_SIZE, fiscalYears };
  }

  const fetched = await admin.from('universities_exams').select(MASTER_SELECT_COLUMNS).in('id', ids);
  if (fetched.error) return { error: fetched.error.message };
  const byId = new Map(
    (((fetched.data || []) as unknown) as Record<string, unknown>[]).map((row) => [text(row.id), row]),
  );
  const rows = ids
    .map((id) => {
      const row = byId.get(id);
      if (!row) return null;
      return normalizeMasterRow(row, universityById.get(text(row.university_id)));
    })
    .filter((row): row is ExamMasterRow => Boolean(row));

  return { rows, total: filtered.length, page, pageSize: MASTER_PAGE_SIZE, fiscalYears };
}

export async function loadExamMasterRow(
  admin: SupabaseClient,
  id: string,
): Promise<{ row: ExamMasterRow } | { error: string; status: number }> {
  const fetched = await admin.from('universities_exams').select(MASTER_SELECT_COLUMNS).eq('id', id).limit(1);
  if (fetched.error) return { error: fetched.error.message, status: 500 };
  const raw = ((fetched.data || [])[0] || null) as Record<string, unknown> | null;
  if (!raw) return { error: '入試データが見つかりません。', status: 404 };

  const university = await admin.from('universities').select('id,name,category').eq('id', text(raw.university_id)).limit(1);
  if (university.error) return { error: university.error.message, status: 500 };
  const universityRow = ((university.data || [])[0] || undefined) as UniversityIndexRow | undefined;
  return { row: normalizeMasterRow(raw, universityRow) };
}

function parseBoolean(value: unknown): boolean | null | undefined {
  if (value === null || value === '') return null;
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return undefined;
}

export function parseMasterPatch(body: Record<string, unknown>): { patch: Record<string, unknown> } | { error: string } {
  const patch: Record<string, unknown> = {};

  for (const column of MASTER_DATE_COLUMNS) {
    if (!(column in body)) continue;
    const raw = body[column];
    if (raw == null || text(raw) === '') {
      patch[column] = null;
      continue;
    }
    const value = text(raw);
    if (!isRealIsoDate(value)) return { error: `${MASTER_FIELD_LABELS[column]}は実在する日付（YYYY-MM-DD）で入力してください。` };
    patch[column] = value;
  }

  for (const column of MASTER_RAW_COLUMNS) {
    if (!(column in body)) continue;
    const raw = body[column];
    patch[column] = raw == null ? '' : String(raw);
  }

  if ('capacity' in body) {
    patch.capacity = body.capacity == null ? '' : String(body.capacity);
  }
  if ('gpa_raw' in body) {
    patch.gpa_raw = body.gpa_raw == null ? '' : String(body.gpa_raw);
  }
  if ('custom_url' in body) {
    const value = text(body.custom_url);
    if (!value) {
      patch.custom_url = null;
    } else if (!/^https?:\/\//i.test(value)) {
      return { error: '個別URLは http:// または https:// で始めてください。' };
    } else {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return { error: '個別URLは http:// または https:// で始めてください。' };
        }
      } catch {
        return { error: '個別URLの形式が正しくありません。' };
      }
      patch.custom_url = value;
    }
  }

  for (const column of MASTER_BOOL_COLUMNS) {
    if (!(column in body)) continue;
    const parsed = parseBoolean(body[column]);
    if (parsed === undefined) return { error: `${MASTER_FIELD_LABELS[column]}は真偽値で指定してください。` };
    patch[column] = parsed;
  }

  if ('min_gpa' in body) {
    const raw = body.min_gpa;
    if (raw == null || text(raw) === '') {
      patch.min_gpa = null;
    } else {
      const value = Number(raw);
      if (!Number.isFinite(value) || value < MASTER_MIN_GPA_MIN || value > MASTER_MIN_GPA_MAX) {
        return { error: `評定平均下限は ${MASTER_MIN_GPA_MIN} から ${MASTER_MIN_GPA_MAX} の数値で入力してください。` };
      }
      patch.min_gpa = value;
    }
  }

  if (Object.keys(patch).length === 0) return { error: '更新できる項目がありません。' };
  return { patch };
}

export function masterRowToEditable(row: ExamMasterRow): Record<MasterEditableColumn, string | boolean | number | null> {
  return {
    app_start_date: row.app_start_date,
    app_deadline_date: row.app_deadline_date,
    exam_date_1: row.exam_date_1,
    exam_date_2: row.exam_date_2,
    result_date: row.result_date,
    procedure_1_date: row.procedure_1_date,
    procedure_2_date: row.procedure_2_date,
    app_start_raw: row.app_start_raw,
    app_deadline_raw: row.app_deadline_raw,
    deadline_rule: row.deadline_rule,
    exam_date_1_raw: row.exam_date_1_raw,
    exam_date_2_raw: row.exam_date_2_raw,
    result_date_raw: row.result_date_raw,
    procedure_1_raw: row.procedure_1_raw,
    procedure_2_raw: row.procedure_2_raw,
    schedule_remarks: row.schedule_remarks,
    capacity: row.capacity,
    custom_url: row.custom_url,
    is_sengan: row.is_sengan,
    is_heigan_ok: row.is_heigan_ok,
    requires_kyote: row.requires_kyote,
    min_gpa: row.min_gpa,
    gpa_raw: row.gpa_raw,
  };
}
