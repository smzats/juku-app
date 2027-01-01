import { timingSafeEqual } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/examAuth';
import { LINE_MEDIA_BUCKET } from '@/lib/lineBroadcasts';
import { schemaMissing } from '@/lib/lineContacts';
import { BROADCAST_DELETE_MONTHS, MESSAGE_ARCHIVE_DAYS, MESSAGE_DELETE_UNARCHIVED_DAYS, cutoffIso, cutoffMonthsIso } from '@/lib/lineRetention';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

type MessageRow = { id?: unknown; media_path?: unknown; created_at?: unknown; archived_at?: unknown };
type BroadcastRow = { id?: unknown; media_path?: unknown; sent_at?: unknown; created_at?: unknown };

export function cronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET || '';
  if (!secret) return false;
  const header = request.headers.get('authorization') || '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  const incoming = Buffer.from(token);
  const expected = Buffer.from(secret);
  if (incoming.length === 0 || incoming.length !== expected.length) return false;
  return timingSafeEqual(incoming, expected);
}

function olderThan(value: string, cutoff: string): boolean {
  const time = Date.parse(value);
  return Number.isFinite(time) && time < Date.parse(cutoff);
}

export async function previewLineCleanup(admin: SupabaseClient): Promise<{
  preview: {
    now: string;
    message_archive_cutoff: string;
    message_delete_archived_cutoff: string;
    message_delete_unarchived_cutoff: string;
    broadcast_delete_cutoff: string;
    archive_recommended_messages: number;
    delete_message_count: number;
    delete_broadcast_count: number;
    delete_image_count: number;
  } | null;
  error: string | null;
  missingSchema: boolean;
}> {
  const now = new Date().toISOString();
  const archiveCutoff = cutoffIso(MESSAGE_ARCHIVE_DAYS);
  const unarchivedCutoff = cutoffIso(MESSAGE_DELETE_UNARCHIVED_DAYS);
  const broadcastCutoff = cutoffMonthsIso(BROADCAST_DELETE_MONTHS);
  const messages = await fetchAllRows<MessageRow>(admin, 'line_messages', 'id,media_path,created_at,archived_at');
  if (messages.error) {
    return { preview: null, error: messages.error, missingSchema: schemaMissing(messages.error) };
  }
  const broadcasts = await fetchAllRows<BroadcastRow>(admin, 'line_broadcasts', 'id,media_path,sent_at,created_at');
  if (broadcasts.error) {
    return { preview: null, error: broadcasts.error, missingSchema: schemaMissing(broadcasts.error) };
  }

  const deleteMessageIds = new Set<string>();
  const deleteBroadcastIds = new Set<string>();
  let archiveRecommended = 0;
  for (const row of messages.rows) {
    const createdAt = text(row.created_at);
    const archived = Boolean(text(row.archived_at));
    if (!archived && olderThan(createdAt, archiveCutoff)) archiveRecommended += 1;
    const shouldDelete = archived ? olderThan(createdAt, archiveCutoff) : olderThan(createdAt, unarchivedCutoff);
    if (shouldDelete) deleteMessageIds.add(text(row.id));
  }
  for (const row of broadcasts.rows) {
    const sentAt = text(row.sent_at) || text(row.created_at);
    if (olderThan(sentAt, broadcastCutoff)) deleteBroadcastIds.add(text(row.id));
  }

  const candidatePaths = new Set<string>();
  const remainingPaths = new Set<string>();
  for (const row of messages.rows) {
    const path = text(row.media_path);
    if (!path) continue;
    if (deleteMessageIds.has(text(row.id))) candidatePaths.add(path);
    else remainingPaths.add(path);
  }
  for (const row of broadcasts.rows) {
    const path = text(row.media_path);
    if (!path) continue;
    if (deleteBroadcastIds.has(text(row.id))) candidatePaths.add(path);
    else remainingPaths.add(path);
  }
  let deleteImageCount = 0;
  for (const path of candidatePaths) {
    if (!remainingPaths.has(path)) deleteImageCount += 1;
  }

  return {
    preview: {
      now,
      message_archive_cutoff: archiveCutoff,
      message_delete_archived_cutoff: archiveCutoff,
      message_delete_unarchived_cutoff: unarchivedCutoff,
      broadcast_delete_cutoff: broadcastCutoff,
      archive_recommended_messages: archiveRecommended,
      delete_message_count: deleteMessageIds.size,
      delete_broadcast_count: deleteBroadcastIds.size,
      delete_image_count: deleteImageCount,
    },
    error: null,
    missingSchema: false,
  };
}

export async function runLineCleanup(admin: SupabaseClient, dryRun: boolean): Promise<{
  result: {
    dry_run: boolean;
    deleted_messages: number;
    deleted_broadcasts: number;
    deleted_images: number;
    image_errors: string[];
  } | null;
  error: string | null;
  missingSchema: boolean;
}> {
  const preview = await previewLineCleanup(admin);
  if (preview.error || !preview.preview) {
    return { result: null, error: preview.error, missingSchema: preview.missingSchema };
  }
  if (dryRun) {
    return {
      result: {
        dry_run: true,
        deleted_messages: preview.preview.delete_message_count,
        deleted_broadcasts: preview.preview.delete_broadcast_count,
        deleted_images: preview.preview.delete_image_count,
        image_errors: [],
      },
      error: null,
      missingSchema: false,
    };
  }

  const archiveCutoff = preview.preview.message_delete_archived_cutoff;
  const unarchivedCutoff = preview.preview.message_delete_unarchived_cutoff;
  const broadcastCutoff = preview.preview.broadcast_delete_cutoff;
  const messages = await fetchAllRows<MessageRow>(admin, 'line_messages', 'id,media_path,created_at,archived_at');
  if (messages.error) return { result: null, error: messages.error, missingSchema: schemaMissing(messages.error) };
  const broadcasts = await fetchAllRows<BroadcastRow>(admin, 'line_broadcasts', 'id,media_path,sent_at,created_at');
  if (broadcasts.error) return { result: null, error: broadcasts.error, missingSchema: schemaMissing(broadcasts.error) };

  const deleteMessageIds: string[] = [];
  const deleteBroadcastIds: string[] = [];
  const candidatePaths = new Set<string>();
  for (const row of messages.rows) {
    const createdAt = text(row.created_at);
    const archived = Boolean(text(row.archived_at));
    const shouldDelete = archived ? olderThan(createdAt, archiveCutoff) : olderThan(createdAt, unarchivedCutoff);
    if (!shouldDelete) continue;
    deleteMessageIds.push(text(row.id));
    if (text(row.media_path)) candidatePaths.add(text(row.media_path));
  }
  for (const row of broadcasts.rows) {
    const sentAt = text(row.sent_at) || text(row.created_at);
    if (!olderThan(sentAt, broadcastCutoff)) continue;
    deleteBroadcastIds.push(text(row.id));
    if (text(row.media_path)) candidatePaths.add(text(row.media_path));
  }

  for (let index = 0; index < deleteMessageIds.length; index += 200) {
    const chunk = deleteMessageIds.slice(index, index + 200).filter(Boolean);
    if (chunk.length === 0) continue;
    const removed = await admin.from('line_messages').delete().in('id', chunk);
    if (removed.error) return { result: null, error: removed.error.message, missingSchema: schemaMissing(removed.error.message) };
  }
  for (let index = 0; index < deleteBroadcastIds.length; index += 200) {
    const chunk = deleteBroadcastIds.slice(index, index + 200).filter(Boolean);
    if (chunk.length === 0) continue;
    const removed = await admin.from('line_broadcasts').delete().in('id', chunk);
    if (removed.error) return { result: null, error: removed.error.message, missingSchema: schemaMissing(removed.error.message) };
  }

  const remainingMessages = await fetchAllRows<{ media_path?: unknown }>(admin, 'line_messages', 'media_path');
  const remainingBroadcasts = await fetchAllRows<{ media_path?: unknown }>(admin, 'line_broadcasts', 'media_path');
  if (remainingMessages.error || remainingBroadcasts.error) {
    return {
      result: {
        dry_run: false,
        deleted_messages: deleteMessageIds.length,
        deleted_broadcasts: deleteBroadcastIds.length,
        deleted_images: 0,
        image_errors: [remainingMessages.error || remainingBroadcasts.error || '残っている画像参照を確認できなかったため、Storage は削除していません。'],
      },
      error: null,
      missingSchema: false,
    };
  }
  const remaining = new Set<string>();
  for (const row of remainingMessages.rows) if (text(row.media_path)) remaining.add(text(row.media_path));
  for (const row of remainingBroadcasts.rows) if (text(row.media_path)) remaining.add(text(row.media_path));

  let deletedImages = 0;
  const imageErrors: string[] = [];
  for (const path of candidatePaths) {
    if (remaining.has(path)) continue;
    const removed = await admin.storage.from(LINE_MEDIA_BUCKET).remove([path]);
    if (removed.error) imageErrors.push(`${path}: ${removed.error.message}`);
    else deletedImages += 1;
  }

  return {
    result: {
      dry_run: false,
      deleted_messages: deleteMessageIds.length,
      deleted_broadcasts: deleteBroadcastIds.length,
      deleted_images: deletedImages,
      image_errors: imageErrors,
    },
    error: null,
    missingSchema: false,
  };
}
