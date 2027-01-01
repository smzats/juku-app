import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/examAuth';
import { schemaMissing } from '@/lib/lineContacts';
import { BROADCAST_DELETE_MONTHS, MESSAGE_ARCHIVE_DAYS, cutoffIso, cutoffMonthsIso } from '@/lib/lineRetention';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function csvCell(value: unknown): string {
  let cell = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(cell)) cell = `'${cell}`;
  if (/[",\r\n]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

type MessageRow = {
  id?: unknown;
  line_contact_id?: unknown;
  direction?: unknown;
  body?: unknown;
  media_path?: unknown;
  created_at?: unknown;
  archived_at?: unknown;
};

type BroadcastRow = {
  id?: unknown;
  title?: unknown;
  body?: unknown;
  media_path?: unknown;
  recipient_count?: unknown;
  status?: unknown;
  sent_at?: unknown;
  created_at?: unknown;
  archived_at?: unknown;
};

export type ArchiveRecord = Record<string, string | number>;

export async function buildLineArchive(
  admin: SupabaseClient,
  scope: 'messages' | 'broadcasts' | 'all',
  cutoffOnly: boolean,
): Promise<{ records: ArchiveRecord[]; messageIds: string[]; broadcastIds: string[]; error: string | null; missingSchema: boolean }> {
  const messageCutoff = cutoffIso(MESSAGE_ARCHIVE_DAYS);
  const broadcastCutoff = cutoffMonthsIso(BROADCAST_DELETE_MONTHS);
  const records: ArchiveRecord[] = [];
  const messageIds: string[] = [];
  const broadcastIds: string[] = [];

  const contacts = await fetchAllRows<{ id?: unknown; admin_label?: unknown }>(admin, 'line_contacts', 'id,admin_label');
  if (contacts.error) return { records, messageIds, broadcastIds, error: contacts.error, missingSchema: schemaMissing(contacts.error) };
  const links = await fetchAllRows<{ line_contact_id?: unknown; student_id?: unknown }>(admin, 'line_student_links', 'line_contact_id,student_id');
  if (links.error) return { records, messageIds, broadcastIds, error: links.error, missingSchema: schemaMissing(links.error) };
  const students = await fetchAllRows<{ id?: unknown; name?: unknown }>(admin, 'students', 'id,name');
  if (students.error) return { records, messageIds, broadcastIds, error: students.error, missingSchema: false };

  const labelMap = new Map(contacts.rows.map((row) => [text(row.id), text(row.admin_label)]));
  const nameMap = new Map(students.rows.map((row) => [text(row.id), text(row.name)]));
  const namesByContact = new Map<string, string[]>();
  for (const link of links.rows) {
    const contactId = text(link.line_contact_id);
    const name = nameMap.get(text(link.student_id)) || text(link.student_id);
    const current = namesByContact.get(contactId) || [];
    if (name && !current.includes(name)) current.push(name);
    namesByContact.set(contactId, current);
  }

  if (scope === 'messages' || scope === 'all') {
    const messages = await fetchAllRows<MessageRow>(
      admin,
      'line_messages',
      'id,line_contact_id,direction,body,media_path,created_at,archived_at',
    );
    if (messages.error) return { records, messageIds, broadcastIds, error: messages.error, missingSchema: schemaMissing(messages.error) };
    for (const row of messages.rows) {
      const createdAt = text(row.created_at);
      if (cutoffOnly && (!createdAt || Date.parse(createdAt) >= Date.parse(messageCutoff))) continue;
      const id = text(row.id);
      const contactId = text(row.line_contact_id);
      messageIds.push(id);
      records.push({
        kind: 'message',
        id,
        line_contact_id: contactId,
        admin_label: labelMap.get(contactId) || '',
        student_names: (namesByContact.get(contactId) || []).join(' / '),
        direction: text(row.direction),
        body: text(row.body),
        media_path: text(row.media_path),
        created_at: createdAt,
        archived_at: text(row.archived_at),
      });
    }
  }

  if (scope === 'broadcasts' || scope === 'all') {
    const broadcasts = await fetchAllRows<BroadcastRow>(
      admin,
      'line_broadcasts',
      'id,title,body,media_path,recipient_count,status,sent_at,created_at,archived_at',
    );
    if (broadcasts.error) return { records, messageIds, broadcastIds, error: broadcasts.error, missingSchema: schemaMissing(broadcasts.error) };
    const recipients = await fetchAllRows<{ broadcast_id?: unknown; line_contact_id?: unknown }>(
      admin,
      'line_broadcast_recipients',
      'broadcast_id,line_contact_id',
    );
    if (recipients.error) return { records, messageIds, broadcastIds, error: recipients.error, missingSchema: schemaMissing(recipients.error) };
    const recipientsByBroadcast = new Map<string, string[]>();
    for (const row of recipients.rows) {
      const broadcastId = text(row.broadcast_id);
      const current = recipientsByBroadcast.get(broadcastId) || [];
      current.push(text(row.line_contact_id));
      recipientsByBroadcast.set(broadcastId, current);
    }
    for (const row of broadcasts.rows) {
      const sentAt = text(row.sent_at) || text(row.created_at);
      if (cutoffOnly && (!sentAt || Date.parse(sentAt) >= Date.parse(broadcastCutoff))) continue;
      const id = text(row.id);
      const contactIds = recipientsByBroadcast.get(id) || [];
      broadcastIds.push(id);
      records.push({
        kind: 'broadcast',
        id,
        title: text(row.title),
        body: text(row.body),
        media_path: text(row.media_path),
        status: text(row.status),
        recipient_count: Number(row.recipient_count || contactIds.length) || contactIds.length,
        recipient_contact_ids: contactIds.join(' / '),
        recipient_labels: contactIds.map((contactId) => labelMap.get(contactId) || '').filter(Boolean).join(' / '),
        sent_at: text(row.sent_at),
        created_at: text(row.created_at),
        archived_at: text(row.archived_at),
      });
    }
  }

  return { records, messageIds, broadcastIds, error: null, missingSchema: false };
}

export function archiveBody(format: 'csv' | 'jsonl', records: ArchiveRecord[]): string {
  if (format === 'jsonl') return records.map((record) => JSON.stringify(record)).join('\n');
  const headers = [
    'kind', 'id', 'line_contact_id', 'admin_label', 'student_names', 'direction',
    'title', 'body', 'media_path', 'status', 'recipient_count', 'recipient_contact_ids',
    'recipient_labels', 'created_at', 'sent_at', 'archived_at',
  ];
  const rows = records.map((record) => headers.map((header) => record[header] ?? ''));
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

export async function markArchived(
  admin: SupabaseClient,
  messageIds: string[],
  broadcastIds: string[],
): Promise<{ error: string | null }> {
  const now = new Date().toISOString();
  for (let index = 0; index < messageIds.length; index += 200) {
    const chunk = messageIds.slice(index, index + 200);
    const updated = await admin.from('line_messages').update({ archived_at: now }).in('id', chunk);
    if (updated.error) return { error: updated.error.message };
  }
  for (let index = 0; index < broadcastIds.length; index += 200) {
    const chunk = broadcastIds.slice(index, index + 200);
    const updated = await admin.from('line_broadcasts').update({ archived_at: now }).in('id', chunk);
    if (updated.error) return { error: updated.error.message };
  }
  return { error: null };
}
