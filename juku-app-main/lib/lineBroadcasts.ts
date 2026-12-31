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
  campus: string;
  grade: string;
  english: string;
  math: string;
  status: string;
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

export function parseBroadcastFilter(input: unknown, role: LineStaffRole, staffCampus: string): BroadcastFilter {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const kindRaw = text(raw.kind);
  const requestedCampus = text(raw.campus);
  return {
    allInScope: raw.allInScope === true,
    kind: kindRaw === 'external' || kindRaw === 'student' || kindRaw === 'guardian' || kindRaw === 'linked' ? kindRaw : 'all',
    campus: role === 'teacher' ? staffCampus : (requestedCampus && requestedCampus !== 'ALL' && requestedCampus !== '全校舎' ? requestedCampus : ''),
    grade: text(raw.grade),
    english: text(raw.english),
    math: text(raw.math),
    status: text(raw.status),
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
  const optionCampus = role === 'teacher' ? staffCampus : filter.campus;
  const grades: string[] = [];
  const english: string[] = [];
  const math: string[] = [];
  const statuses: string[] = [...FIXED_STATUSES];
  for (const row of students.rows) {
    if (row.is_pending_delete === true) continue;
    if (optionCampus && text(row.branch_id) !== optionCampus) continue;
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
    if (!filter.allInScope) {
      if (filter.kind === 'external' && contact.contact_type !== 'external') continue;
      if (filter.kind === 'linked' && contact.contact_type !== 'linked') continue;
      if (filter.kind === 'student' && !contact.students.some((student) => student.relation_type === 'student')) continue;
      if (filter.kind === 'guardian' && !contact.students.some((student) => student.relation_type === 'guardian')) continue;
      if (filter.status && contact.status !== filter.status) continue;
      if (filter.campus) {
        const campusMatch = contact.students.length > 0
          ? contact.students.some((student) => student.branch_id === filter.campus)
          : contact.branch_hint === filter.campus;
        if (!campusMatch) continue;
      }
      if (filter.grade && !contact.students.some((student) => student.grade === filter.grade)) continue;
      if (filter.english && !contact.students.some((student) => text(classMap.get(student.student_id)?.english) === filter.english)) continue;
      if (filter.math && !contact.students.some((student) => text(classMap.get(student.student_id)?.math) === filter.math)) continue;
    } else if (filter.campus) {
      const campusMatch = contact.students.length > 0
        ? contact.students.some((student) => student.branch_id === filter.campus)
        : contact.branch_hint === filter.campus;
      if (!campusMatch) continue;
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
