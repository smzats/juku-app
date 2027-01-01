import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/examAuth';
import { schemaMissing } from '@/lib/lineContacts';
import { canAccessContact, loadStaffContacts, type LineStaffRole } from '@/lib/lineStaffContacts';

export const LINE_MEDIA_BUCKET = 'line-media';
export const LINE_MEDIA_MAX_BYTES = 2 * 1024 * 1024;

export type BroadcastKind = 'all' | 'external' | 'student' | 'guardian' | 'linked';

export type BroadcastFilter = {
  allInScope: boolean;
  kind: BroadcastKind;
  kinds: BroadcastKind[];
  campus: string;
  campuses: string[];
  grade: string;
  grades: string[];
  english: string;
  englishes: string[];
  math: string;
  maths: string[];
  status: string;
  statuses: string[];
};

export type BroadcastTarget = {
  contactId: string;
  lineUserId: string;
};

type ContactRow = {
  id?: unknown;
  line_user_id?: unknown;
};

type StudentClassRow = {
  id?: unknown;
  grade?: unknown;
  branch_id?: unknown;
  english?: unknown;
  math?: unknown;
  is_pending_delete?: unknown;
};

const FIXED_STATUSES = ['外部', '体験', '塾生'];

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function uniqueTexts(values: unknown[]): string[] {
  const result: string[] = [];
  for (const value of values) {
    const item = text(value);
    if (item && !result.includes(item)) result.push(item);
  }
  return result;
}

function readList(raw: Record<string, unknown>, listKey: string, singleKey: string): string[] {
  if (Array.isArray(raw[listKey])) return uniqueTexts(raw[listKey] as unknown[]);
  const single = text(raw[singleKey]);
  return single ? [single] : [];
}

function asKind(value: string): BroadcastKind | '' {
  return value === 'external' || value === 'student' || value === 'guardian' || value === 'linked' ? value : '';
}

export function parseBroadcastFilter(input: unknown, role: LineStaffRole, staffCampus: string): BroadcastFilter {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const kinds = uniqueTexts(readList(raw, 'kinds', 'kind')).map(asKind).filter((item): item is BroadcastKind => Boolean(item));
  const requestedCampuses = uniqueTexts(readList(raw, 'campuses', 'campus')).filter((item) => item !== 'ALL' && item !== '全校舎');
  const campuses = role === 'teacher' ? (staffCampus ? [staffCampus] : []) : requestedCampuses;
  const grades = uniqueTexts(readList(raw, 'grades', 'grade'));
  const englishes = uniqueTexts(readList(raw, 'englishes', 'english'));
  const maths = uniqueTexts(readList(raw, 'maths', 'math'));
  const statuses = uniqueTexts(readList(raw, 'statuses', 'status'));
  return {
    allInScope: raw.allInScope === true,
    kind: kinds[0] || 'all',
    kinds,
    campus: campuses[0] || '',
    campuses,
    grade: grades[0] || '',
    grades,
    english: englishes[0] || '',
    englishes,
    math: maths[0] || '',
    maths,
    status: statuses[0] || '',
    statuses,
  };
}

export function publicMediaUrl(mediaPath: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  if (!base || !mediaPath) return '';
  return `${base}/storage/v1/object/public/${LINE_MEDIA_BUCKET}/${mediaPath.replace(/^\/+/, '')}`;
}

export async function resolveBroadcastTargets(
  admin: SupabaseClient,
  role: LineStaffRole,
  staffCampus: string,
  filter: BroadcastFilter,
): Promise<{
  targets: BroadcastTarget[];
  options: { campuses: string[]; grades: string[]; english: string[]; math: string[]; statuses: string[] };
  error: string | null;
  missingSchema: boolean;
}> {
  const students = await fetchAllRows<StudentClassRow>(admin, 'students', 'id,grade,branch_id,english,math,is_pending_delete');
  if (students.error) {
    return {
      targets: [],
      options: { campuses: [], grades: [], english: [], math: [], statuses: [...FIXED_STATUSES] },
      error: students.error,
      missingSchema: false,
    };
  }
  const classMap = new Map(students.rows.map((row) => [text(row.id), row]));
  const optionCampuses = role === 'teacher' ? (staffCampus ? [staffCampus] : []) : filter.campuses;
  const grades: string[] = [];
  const english: string[] = [];
  const math: string[] = [];
  const statuses: string[] = [...FIXED_STATUSES];
  for (const row of students.rows) {
    if (row.is_pending_delete === true) continue;
    if (optionCampuses.length > 0 && !optionCampuses.includes(text(row.branch_id))) continue;
    const grade = text(row.grade);
    const englishClass = text(row.english);
    const mathClass = text(row.math);
    if (grade && !grades.includes(grade)) grades.push(grade);
    if (englishClass && !english.includes(englishClass)) english.push(englishClass);
    if (mathClass && !math.includes(mathClass)) math.push(mathClass);
  }

  const loaded = await loadStaffContacts(admin, role, staffCampus);
  if (loaded.error) {
    return {
      targets: [],
      options: { campuses: [], grades, english, math, statuses },
      error: loaded.error,
      missingSchema: loaded.missingSchema,
    };
  }

  const rawContacts = await fetchAllRows<ContactRow>(admin, 'line_contacts', 'id,line_user_id');
  if (rawContacts.error) {
    return {
      targets: [],
      options: { campuses: loaded.campuses, grades, english, math, statuses },
      error: rawContacts.error,
      missingSchema: schemaMissing(rawContacts.error),
    };
  }
  const lineUserMap = new Map(rawContacts.rows.map((row) => [text(row.id), text(row.line_user_id)]));

  const seenUsers = new Set<string>();
  const targets: BroadcastTarget[] = [];

  for (const contact of loaded.contacts) {
    if (contact.status && !statuses.includes(contact.status)) statuses.push(contact.status);

    if (contact.is_blocked) continue;
    if (!canAccessContact(role, staffCampus, contact, contact.students)) continue;
    if (filter.campuses.length > 0) {
      const campusMatch = contact.students.length > 0
        ? contact.students.some((student) => filter.campuses.includes(student.branch_id))
        : filter.campuses.includes(contact.branch_hint);
      if (!campusMatch) continue;
    }
    if (!filter.allInScope) {
      if (filter.kinds.length > 0) {
        const kindMatch = filter.kinds.some((kind) => {
          if (kind === 'external') return contact.contact_type === 'external';
          if (kind === 'linked') return contact.contact_type === 'linked';
          if (kind === 'student') return contact.students.some((student) => student.relation_type === 'student');
          if (kind === 'guardian') return contact.students.some((student) => student.relation_type === 'guardian');
          return false;
        });
        if (!kindMatch) continue;
      }
      if (filter.statuses.length > 0 && !filter.statuses.includes(contact.status)) continue;
      if (filter.grades.length > 0 && !contact.students.some((student) => filter.grades.includes(student.grade))) continue;
      if (filter.englishes.length > 0 && !contact.students.some((student) => filter.englishes.includes(text(classMap.get(student.student_id)?.english)))) continue;
      if (filter.maths.length > 0 && !contact.students.some((student) => filter.maths.includes(text(classMap.get(student.student_id)?.math)))) continue;
    }

    const lineUserId = lineUserMap.get(contact.id) || '';
    if (!lineUserId || seenUsers.has(lineUserId)) continue;
    seenUsers.add(lineUserId);
    targets.push({ contactId: contact.id, lineUserId });
  }

  return {
    targets,
    options: {
      campuses: loaded.campuses,
      grades,
      english,
      math,
      statuses,
    },
    error: null,
    missingSchema: false,
  };
}

export function chunkIds<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
  return chunks;
}
