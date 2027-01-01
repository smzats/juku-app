import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/examAuth';
import { listCampusOptions } from '@/lib/examPlanCsv';
import {
  contactKind,
  contactKindLabel,
  matchesGradeFilter,
  normalizeLineStatus,
  parseLineKind,
  type LineKindValue,
} from '@/lib/lineContactMeta';
import { schemaMissing } from '@/lib/lineContacts';

export type LineStaffRole = 'admin' | 'teacher';

export type LineLinkedStudent = {
  student_id: string;
  name: string;
  grade: string;
  branch_id: string;
  relation_type: 'student' | 'guardian';
};

export type LineContactView = {
  id: string;
  display_name: string;
  picture_url: string;
  admin_label: string;
  contact_type: 'external' | 'linked';
  kind: LineKindValue;
  kind_label: string;
  is_blocked: boolean;
  last_message_at: string;
  unread_count: number;
  branch_hint: string;
  status: string;
  students: LineLinkedStudent[];
  isLocked: boolean;
  lockedUntil: string;
  failCount: number;
};

export type LineTimelineItem = {
  id: string;
  kind: 'chat' | 'broadcast';
  direction: 'inbound' | 'outbound' | 'broadcast';
  body: string;
  title: string;
  sender_teacher_id: string;
  created_at: string;
};

type ContactRow = {
  id?: unknown;
  line_user_id?: unknown;
  display_name?: unknown;
  picture_url?: unknown;
  admin_label?: unknown;
  contact_type?: unknown;
  is_blocked?: unknown;
  last_message_at?: unknown;
  unread_count?: unknown;
  branch_hint?: unknown;
  status?: unknown;
};

type LinkRow = {
  line_contact_id?: unknown;
  student_id?: unknown;
  relation_type?: unknown;
};

type StudentRow = {
  id?: unknown;
  name?: unknown;
  grade?: unknown;
  branch_id?: unknown;
  is_pending_delete?: unknown;
};

type AttemptRow = {
  line_user_id?: unknown;
  fail_count?: unknown;
  locked_until?: unknown;
};

export type ContactFilters = {
  kind: 'all' | LineKindValue;
  status: string;
  campus: string;
  grade: string;
  includeBlocked: boolean;
  keyword: string;
  unreadOnly: boolean;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function schemaError(message: string): boolean {
  return schemaMissing(message);
}

export function canAccessContact(
  role: LineStaffRole,
  campus: string,
  contact: { branch_hint: string },
  students: LineLinkedStudent[],
): boolean {
  if (role === 'admin') return true;
  if (!campus) return false;
  if (students.length > 0) return students.some((student) => student.branch_id === campus);
  return contact.branch_hint === campus;
}

function matchesCampusFilter(campus: string, contact: LineContactView): boolean {
  if (!campus) return true;
  if (contact.students.length > 0) return contact.students.some((student) => student.branch_id === campus);
  return contact.branch_hint === campus;
}

export async function loadStaffContacts(
  admin: SupabaseClient,
  role: LineStaffRole,
  staffCampus: string,
): Promise<{ contacts: LineContactView[]; campuses: string[]; error: string | null; missingSchema: boolean }> {
  const contacts = await fetchAllRows<ContactRow>(
    admin,
    'line_contacts',
    'id,line_user_id,display_name,picture_url,admin_label,contact_type,is_blocked,last_message_at,unread_count,branch_hint,status',
  );
  if (contacts.error) return { contacts: [], campuses: [], error: contacts.error, missingSchema: schemaError(contacts.error) };

  const links = await fetchAllRows<LinkRow>(admin, 'line_student_links', 'line_contact_id,student_id,relation_type');
  if (links.error) return { contacts: [], campuses: [], error: links.error, missingSchema: schemaError(links.error) };

  const students = await fetchAllRows<StudentRow>(admin, 'students', 'id,name,grade,branch_id,is_pending_delete');
  if (students.error) return { contacts: [], campuses: [], error: students.error, missingSchema: false };

  const attempts = await fetchAllRows<AttemptRow>(admin, 'line_link_attempts', 'line_user_id,fail_count,locked_until');
  if (attempts.error) return { contacts: [], campuses: [], error: attempts.error, missingSchema: schemaError(attempts.error) };

  const campuses = await listCampusOptions(admin);
  if (campuses.error) return { contacts: [], campuses: [], error: campuses.error, missingSchema: false };

  const studentMap = new Map(students.rows.map((row) => [text(row.id), row]));
  const linksByContact = new Map<string, LinkRow[]>();
  for (const link of links.rows) {
    const contactId = text(link.line_contact_id);
    const current = linksByContact.get(contactId) || [];
    current.push(link);
    linksByContact.set(contactId, current);
  }
  const attemptMap = new Map(attempts.rows.map((row) => [text(row.line_user_id), row]));

  const views: LineContactView[] = [];
  for (const row of contacts.rows) {
    const id = text(row.id);
    const lineUserId = text(row.line_user_id);
    const linked: LineLinkedStudent[] = [];
    for (const link of linksByContact.get(id) || []) {
      const student = studentMap.get(text(link.student_id));
      if (!student?.id || student.is_pending_delete === true) continue;
      linked.push({
        student_id: text(student.id),
        name: text(student.name) || '名前未設定',
        grade: text(student.grade),
        branch_id: text(student.branch_id),
        relation_type: text(link.relation_type) === 'guardian' ? 'guardian' : 'student',
      });
    }
    const kind = contactKind(linked);
    const view: LineContactView = {
      id,
      display_name: text(row.display_name),
      picture_url: text(row.picture_url),
      admin_label: text(row.admin_label),
      contact_type: linked.length > 0 ? 'linked' : 'external',
      kind,
      kind_label: contactKindLabel(kind),
      is_blocked: row.is_blocked === true,
      last_message_at: text(row.last_message_at),
      unread_count: Number(row.unread_count || 0) || 0,
      branch_hint: text(row.branch_hint),
      status: normalizeLineStatus(row.status, linked.length > 0),
      students: linked,
      isLocked: false,
      lockedUntil: '',
      failCount: 0,
    };
    const attempt = attemptMap.get(lineUserId);
    const lockedUntil = text(attempt?.locked_until);
    view.failCount = Number(attempt?.fail_count || 0) || 0;
    view.lockedUntil = lockedUntil;
    view.isLocked = Boolean(lockedUntil && Date.parse(lockedUntil) > Date.now());
    if (!canAccessContact(role, staffCampus, view, linked)) continue;
    views.push(view);
  }

  views.sort((a, b) => Date.parse(b.last_message_at || '0') - Date.parse(a.last_message_at || '0'));
  return { contacts: views, campuses: campuses.campuses, error: null, missingSchema: false };
}

export function filterContacts(contacts: LineContactView[], filters: ContactFilters): LineContactView[] {
  const keyword = filters.keyword.toLowerCase();
  return contacts.filter((contact) => {
    if (!filters.includeBlocked && contact.is_blocked) return false;
    if (filters.kind !== 'all' && contact.kind !== filters.kind) return false;
    if (filters.status && contact.status !== filters.status) return false;
    if (filters.unreadOnly && contact.unread_count <= 0) return false;
    if (filters.grade && !matchesGradeFilter(filters.grade, contact.status, contact.students)) return false;
    if (!matchesCampusFilter(filters.campus, contact)) return false;
    if (!keyword) return true;
    const haystack = [
      contact.display_name,
      contact.status,
      contact.kind_label,
      ...contact.students.flatMap((student) => [student.student_id, student.name]),
    ].join(' ').toLowerCase();
    return haystack.includes(keyword);
  });
}

export async function loadContactForStaff(
  admin: SupabaseClient,
  role: LineStaffRole,
  staffCampus: string,
  contactId: string,
): Promise<{ contact: LineContactView; lineUserId: string } | { error: string; status: number }> {
  if (!isUuid(contactId)) return { error: '友だち情報が見つかりません。', status: 404 };
  const loaded = await loadStaffContacts(admin, 'admin', '');
  if (loaded.error) return { error: loaded.error, status: loaded.missingSchema ? 503 : 500 };
  const contact = loaded.contacts.find((item) => item.id === contactId);
  if (!contact) return { error: '友だち情報が見つかりません。', status: 404 };
  if (!canAccessContact(role, staffCampus, contact, contact.students)) {
    return { error: 'この友だちを操作する権限がありません。', status: 403 };
  }
  const raw = await admin.from('line_contacts').select('line_user_id').eq('id', contactId).limit(1);
  if (raw.error) return { error: raw.error.message, status: schemaError(raw.error.message) ? 503 : 500 };
  const lineUserId = text(raw.data?.[0]?.line_user_id);
  if (!lineUserId) return { error: '友だち情報が見つかりません。', status: 404 };
  return { contact, lineUserId };
}

export async function loadTimeline(
  admin: SupabaseClient,
  contactId: string,
): Promise<{ items: LineTimelineItem[]; error: string | null; missingSchema: boolean }> {
  const messages = await admin
    .from('line_messages')
    .select('id,direction,sender_teacher_id,message_type,body,created_at')
    .eq('line_contact_id', contactId)
    .order('created_at', { ascending: true });
  if (messages.error) return { items: [], error: messages.error.message, missingSchema: schemaError(messages.error.message) };

  const recipients = await admin
    .from('line_broadcast_recipients')
    .select('broadcast_id')
    .eq('line_contact_id', contactId);
  if (recipients.error) return { items: [], error: recipients.error.message, missingSchema: schemaError(recipients.error.message) };

  const items: LineTimelineItem[] = ((messages.data || []) as Array<Record<string, unknown>>).map((row) => ({
    id: `chat-${text(row.id)}`,
    kind: 'chat',
    direction: text(row.direction) === 'outbound' ? 'outbound' : 'inbound',
    body: text(row.body) || (text(row.message_type) === 'image' ? '画像' : ''),
    title: '',
    sender_teacher_id: text(row.sender_teacher_id),
    created_at: text(row.created_at),
  }));

  const broadcastIds = (recipients.data || []).map((row) => text((row as { broadcast_id?: unknown }).broadcast_id)).filter(Boolean);
  if (broadcastIds.length > 0) {
    const broadcasts = await admin
      .from('line_broadcasts')
      .select('id,title,body,media_path,status,sent_at,created_at')
      .in('id', broadcastIds);
    if (broadcasts.error) return { items: [], error: broadcasts.error.message, missingSchema: schemaError(broadcasts.error.message) };
    for (const row of (broadcasts.data || []) as Array<Record<string, unknown>>) {
      if (text(row.status) && text(row.status) !== 'sent') continue;
      items.push({
        id: `broadcast-${text(row.id)}`,
        kind: 'broadcast',
        direction: 'broadcast',
        body: text(row.body) || (text(row.media_path) ? '画像' : ''),
        title: text(row.title) || '一斉配信',
        sender_teacher_id: '',
        created_at: text(row.sent_at) || text(row.created_at),
      });
    }
  }

  items.sort((a, b) => Date.parse(a.created_at || '0') - Date.parse(b.created_at || '0'));
  return { items, error: null, missingSchema: false };
}

function csvCell(value: unknown): string {
  let cell = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(cell)) cell = `'${cell}`;
  if (/[",\r\n]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

export function buildContactsCsv(contacts: LineContactView[]): string {
  const headers = ['display_name', 'admin_label', 'contact_type', 'students', 'branch', 'grade', 'status', 'unread_count', 'is_blocked', 'is_locked'];
  const rows = contacts.map((contact) => [
    contact.display_name,
    contact.admin_label,
    contact.kind_label,
    contact.students.map((student) => `${student.name}(${student.student_id}/${student.relation_type === 'guardian' ? '保護者' : '生徒'})`).join(' / '),
    contact.students.map((student) => student.branch_id).filter(Boolean).join(' / ') || contact.branch_hint,
    contact.students.map((student) => student.grade).filter(Boolean).join(' / '),
    contact.status,
    String(contact.unread_count),
    contact.is_blocked ? 'ブロック' : '',
    contact.isLocked ? 'ロック中' : '',
  ]);
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

export function parseContactFilters(url: URL, role: LineStaffRole, staffCampus: string): ContactFilters {
  const requestedCampus = text(url.searchParams.get('campus') || url.searchParams.get('branch_id'));
  const campus = role === 'teacher'
    ? staffCampus
    : (requestedCampus && requestedCampus !== 'ALL' && requestedCampus !== '全校舎' ? requestedCampus : '');
  return {
    kind: parseLineKind(url.searchParams.get('kind')),
    status: text(url.searchParams.get('status')),
    campus,
    grade: text(url.searchParams.get('grade')),
    includeBlocked: url.searchParams.get('includeBlocked') === '1',
    keyword: text(url.searchParams.get('q') || url.searchParams.get('keyword')),
    unreadOnly: url.searchParams.get('unread') === '1',
  };
}
