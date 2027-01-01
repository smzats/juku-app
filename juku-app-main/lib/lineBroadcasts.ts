import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/examAuth';
import {
  LINE_GRADE_FILTERS,
  LINE_STATUS_VALUES,
  isLineKind,
  matchesGradeFilter,
  parseLineKind,
  type LineKindValue,
} from '@/lib/lineContactMeta';
import { schemaMissing } from '@/lib/lineContacts';
import { canAccessContact, loadStaffContacts, type LineContactView, type LineStaffRole } from '@/lib/lineStaffContacts';

export const LINE_MEDIA_BUCKET = 'line-media';
export const LINE_MEDIA_MAX_BYTES = 2 * 1024 * 1024;

export type BroadcastKind = 'all' | LineKindValue | 'external' | 'linked';

export type BroadcastFilter = {
  allInScope: boolean;
  individual: boolean;
  contactIds: string[];
  kind: BroadcastKind;
  kinds: LineKindValue[];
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

export type BroadcastCandidate = {
  id: string;
  display_name: string;
  kind: LineKindValue;
  kind_label: string;
  status: string;
  is_blocked: boolean;
  branch: string;
  grade: string;
  students: Array<{ student_id: string; name: string; grade: string; branch_id: string }>;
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

const FIXED_STATUSES = [...LINE_STATUS_VALUES];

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

function asKind(value: string): LineKindValue | '' {
  const kind = parseLineKind(value);
  return kind === 'all' ? '' : kind;
}

export function parseBroadcastFilter(input: unknown, role: LineStaffRole, staffCampus: string): BroadcastFilter {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const kinds = uniqueTexts(readList(raw, 'kinds', 'kind')).map(asKind).filter((item): item is LineKindValue => Boolean(item) && isLineKind(item));
  const requestedCampuses = uniqueTexts(readList(raw, 'campuses', 'campus')).filter((item) => item !== 'ALL' && item !== '全校舎');
  const campuses = role === 'teacher' ? (staffCampus ? [staffCampus] : []) : requestedCampuses;
  const grades = uniqueTexts(readList(raw, 'grades', 'grade'));
  const englishes = uniqueTexts(readList(raw, 'englishes', 'english'));
  const maths = uniqueTexts(readList(raw, 'maths', 'math'));
  const statuses = uniqueTexts(readList(raw, 'statuses', 'status'));
  const contactIds = uniqueTexts(Array.isArray(raw.contactIds) ? raw.contactIds : []);
  return {
    allInScope: raw.allInScope === true,
    individual: raw.individual === true,
    contactIds,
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

function toCandidate(contact: LineContactView): BroadcastCandidate {
  return {
    id: contact.id,
    display_name: contact.display_name,
    kind: contact.kind,
    kind_label: contact.kind_label,
    status: contact.status,
    is_blocked: contact.is_blocked,
    branch: contact.students.map((student) => student.branch_id).filter(Boolean).join(' / ') || contact.branch_hint,
    grade: contact.students.map((student) => student.grade).filter(Boolean).join(' / '),
    students: contact.students.map((student) => ({
      student_id: student.student_id,
      name: student.name,
      grade: student.grade,
      branch_id: student.branch_id,
    })),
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
  candidates: BroadcastCandidate[];
  error: string | null;
  missingSchema: boolean;
}> {
  const students = await fetchAllRows<StudentClassRow>(admin, 'students', 'id,grade,branch_id,english,math,is_pending_delete');
  if (students.error) {
    return {
      targets: [],
      options: { campuses: [], grades: [...LINE_GRADE_FILTERS], english: [], math: [], statuses: [...FIXED_STATUSES] },
      candidates: [],
      error: students.error,
      missingSchema: false,
    };
  }
  const grades: string[] = [...LINE_GRADE_FILTERS];
  const english: string[] = [];
  const math: string[] = [];
  const statuses: string[] = [...FIXED_STATUSES];

  const loaded = await loadStaffContacts(admin, role, staffCampus);
  if (loaded.error) {
    return {
      targets: [],
      options: { campuses: [], grades, english, math, statuses },
      candidates: [],
      error: loaded.error,
      missingSchema: loaded.missingSchema,
    };
  }

  const rawContacts = await fetchAllRows<ContactRow>(admin, 'line_contacts', 'id,line_user_id');
  if (rawContacts.error) {
    return {
      targets: [],
      options: { campuses: loaded.campuses, grades, english, math, statuses },
      candidates: [],
      error: rawContacts.error,
      missingSchema: schemaMissing(rawContacts.error),
    };
  }
  const lineUserMap = new Map(rawContacts.rows.map((row) => [text(row.id), text(row.line_user_id)]));

  const seenUsers = new Set<string>();
  const targets: BroadcastTarget[] = [];
  const candidates: BroadcastCandidate[] = [];

  for (const contact of loaded.contacts) {
    if (contact.status && !statuses.includes(contact.status)) statuses.push(contact.status);
    if (!canAccessContact(role, staffCampus, contact, contact.students)) continue;
    candidates.push(toCandidate(contact));

    if (contact.is_blocked) continue;
    if (filter.individual) {
      if (!filter.contactIds.includes(contact.id)) continue;
    } else {
      if (filter.campuses.length > 0) {
        const campusMatch = contact.students.length > 0
          ? contact.students.some((student) => filter.campuses.includes(student.branch_id))
          : filter.campuses.includes(contact.branch_hint);
        if (!campusMatch) continue;
      }
      if (!filter.allInScope) {
        if (filter.kinds.length > 0 && !filter.kinds.includes(contact.kind)) continue;
        if (filter.grades.length > 0 && !filter.grades.some((grade) => matchesGradeFilter(grade, contact.status, contact.students))) continue;
      }
    }

    const lineUserId = lineUserMap.get(contact.id) || '';
    if (!lineUserId || seenUsers.has(lineUserId)) continue;
    seenUsers.add(lineUserId);
    targets.push({ contactId: contact.id, lineUserId });
  }

  return {
    targets,
    candidates,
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
