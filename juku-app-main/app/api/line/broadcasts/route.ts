import { NextResponse } from 'next/server';
import { fetchAllRows } from '@/lib/examAuth';
import { lineEnvStatus, sendLineMulticast } from '@/lib/lineMessaging';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import {
  chunkIds,
  parseBroadcastFilter,
  publicMediaUrl,
  resolveBroadcastTargets,
} from '@/lib/lineBroadcasts';
import { schemaMissing } from '@/lib/lineContacts';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

type BroadcastRow = {
  id?: unknown;
  title?: unknown;
  body?: unknown;
  media_path?: unknown;
  target_filter?: unknown;
  recipient_count?: unknown;
  sent_by_teacher_id?: unknown;
  status?: unknown;
  sent_at?: unknown;
  created_at?: unknown;
};

export async function GET(request: Request) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await fetchAllRows<BroadcastRow>(
    auth.admin,
    'line_broadcasts',
    'id,title,body,media_path,target_filter,recipient_count,sent_by_teacher_id,status,sent_at,created_at',
  );
  if (loaded.error) {
    return NextResponse.json({
      error: schemaMissing(loaded.error) ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: schemaMissing(loaded.error) ? 503 : 500 });
  }

  const rows = loaded.rows
    .filter((row) => {
      if (auth.role === 'admin') return true;
      if (text(row.sent_by_teacher_id).toLowerCase() === auth.callerId.toLowerCase()) return true;
      const filter = row.target_filter && typeof row.target_filter === 'object' ? row.target_filter as { campus?: unknown; campuses?: unknown } : {};
      if (text(filter.campus) === auth.campus) return true;
      return Array.isArray(filter.campuses) && filter.campuses.map((item) => text(item)).includes(auth.campus);
    })
    .sort((a, b) => Date.parse(text(b.sent_at) || text(b.created_at) || '0') - Date.parse(text(a.sent_at) || text(a.created_at) || '0'))
    .map((row) => ({
      id: text(row.id),
      title: text(row.title),
      body: text(row.body),
      media_path: text(row.media_path),
      preview_url: publicMediaUrl(text(row.media_path)),
      recipient_count: Number(row.recipient_count || 0) || 0,
      status: text(row.status),
      sent_at: text(row.sent_at),
      created_at: text(row.created_at),
    }));

  return NextResponse.json({
    broadcasts: rows,
    line_ready: lineEnvStatus().accessToken,
  });
}

export async function POST(request: Request) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  if (!lineEnvStatus().accessToken) {
    return NextResponse.json({ error: 'LINEの送信設定が不足しているため、送信していません。' }, { status: 503 });
  }

  let body: { title?: unknown; body?: unknown; mediaPath?: unknown; targetFilter?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const title = text(body.title);
  const message = text(body.body);
  const mediaPath = text(body.mediaPath);
  if (!message && !mediaPath) return NextResponse.json({ error: '本文または画像を指定してください。' }, { status: 400 });
  if (title.length > 80 || message.length > 4000) return NextResponse.json({ error: 'タイトルまたは本文を確認してください。' }, { status: 400 });
  if (mediaPath && !/^[0-9a-f-]{36}\.(jpg|png)$/i.test(mediaPath)) {
    return NextResponse.json({ error: '画像パスを確認してください。' }, { status: 400 });
  }

  const filter = parseBroadcastFilter(body.targetFilter, auth.role, auth.campus);
  const resolved = await resolveBroadcastTargets(auth.admin, auth.role, auth.campus, filter);
  if (resolved.error) {
    return NextResponse.json({
      error: resolved.missingSchema ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : resolved.error,
    }, { status: resolved.missingSchema ? 503 : 500 });
  }
  if (resolved.targets.length === 0) {
    return NextResponse.json({ error: '配信対象が0人のため送信していません。' }, { status: 400 });
  }

  const inserted = await auth.admin.from('line_broadcasts').insert({
    title: title || null,
    body: message || null,
    media_path: mediaPath || null,
    target_filter: filter,
    recipient_count: 0,
    sent_by_teacher_id: auth.callerId,
    status: 'draft',
  }).select('id').limit(1);
  if (inserted.error || !inserted.data?.[0]?.id) {
    return NextResponse.json({
      error: inserted.error && schemaMissing(inserted.error.message) ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : (inserted.error?.message || '配信を保存できませんでした。'),
    }, { status: inserted.error && schemaMissing(inserted.error.message) ? 503 : 500 });
  }
  const broadcastId = text(inserted.data[0].id);

  const messages: Array<Record<string, string>> = [];
  if (message) messages.push({ type: 'text', text: message });
  if (mediaPath) {
    const imageUrl = publicMediaUrl(mediaPath);
    if (!imageUrl.startsWith('https://')) {
      await auth.admin.from('line_broadcasts').update({ status: 'failed' }).eq('id', broadcastId);
      return NextResponse.json({ error: '画像URLを作成できないため、送信していません。' }, { status: 503 });
    }
    messages.push({ type: 'image', originalContentUrl: imageUrl, previewImageUrl: imageUrl });
  }

  const successIds: string[] = [];
  let failCount = 0;
  for (const batch of chunkIds(resolved.targets, 500)) {
    const sent = await sendLineMulticast(batch.map((item) => item.lineUserId), messages);
    if (!sent.ok) {
      failCount += batch.length;
      continue;
    }
    const recipients = batch.map((item) => ({ broadcast_id: broadcastId, line_contact_id: item.contactId }));
    const saved = await auth.admin.from('line_broadcast_recipients').insert(recipients);
    if (saved.error) {
      failCount += batch.length;
      continue;
    }
    successIds.push(...batch.map((item) => item.contactId));
    await auth.admin.from('line_contacts').update({ last_message_at: new Date().toISOString() }).in('id', batch.map((item) => item.contactId));
  }

  const status = failCount > 0 ? 'failed' : 'sent';
  await auth.admin.from('line_broadcasts').update({
    status,
    recipient_count: successIds.length,
    sent_at: new Date().toISOString(),
  }).eq('id', broadcastId);

  return NextResponse.json({
    id: broadcastId,
    status,
    success_count: successIds.length,
    fail_count: failCount,
    recipient_count: successIds.length,
  }, { status: failCount > 0 && successIds.length === 0 ? 502 : 200 });
}
