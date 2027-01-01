import { NextResponse } from 'next/server';
import { LINE_MEDIA_BUCKET } from '@/lib/lineBroadcasts';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { loadContactForStaff, schemaError } from '@/lib/lineStaffContacts';

export const runtime = 'nodejs';

const STATUS_VALUES = new Set(['', '外部', '体験', '塾生']);

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, text(params.id));
  if ('error' in loaded) {
    return NextResponse.json({
      error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.status });
  }

  let body: { admin_label?: unknown; branch_hint?: unknown; status?: unknown; unread_count?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if (body.admin_label !== undefined) {
    const label = text(body.admin_label);
    if (label.length > 80) return NextResponse.json({ error: '管理メモは80文字以内にしてください。' }, { status: 400 });
    patch.admin_label = label || null;
  }
  if (body.status !== undefined) {
    const status = text(body.status);
    if (!STATUS_VALUES.has(status)) return NextResponse.json({ error: 'ステータスを確認してください。' }, { status: 400 });
    patch.status = status || null;
  }
  if (body.unread_count !== undefined) {
    if (Number(body.unread_count) !== 0) return NextResponse.json({ error: '未読数は0にだけ戻せます。' }, { status: 400 });
    patch.unread_count = 0;
  }
  if (body.branch_hint !== undefined) {
    if (loaded.contact.contact_type === 'linked') {
      return NextResponse.json({ error: '連携済の友だちは校舎分類を変更できません。' }, { status: 400 });
    }
    const hint = text(body.branch_hint);
    if (auth.role === 'teacher') {
      if (!loaded.contact.branch_hint) {
        return NextResponse.json({ error: '未分類の友だちは管理者のみ分類できます。' }, { status: 403 });
      }
      if (hint !== auth.campus) {
        return NextResponse.json({ error: '教師は自校舎以外へ分類できません。' }, { status: 403 });
      }
    }
    patch.branch_hint = hint || null;
  }

  if (Object.keys(patch).length === 0) return NextResponse.json({ error: '更新する項目がありません。' }, { status: 400 });
  const updated = await auth.admin.from('line_contacts').update(patch).eq('id', loaded.contact.id);
  if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, text(params.id));
  if ('error' in loaded) {
    return NextResponse.json({
      error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.status });
  }

  const messages = await auth.admin.from('line_messages').select('media_path').eq('line_contact_id', loaded.contact.id);
  if (messages.error) {
    return NextResponse.json({
      error: schemaError(messages.error.message) ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : messages.error.message,
    }, { status: schemaError(messages.error.message) ? 503 : 500 });
  }
  const mediaPaths: string[] = [];
  for (const row of messages.data || []) {
    const mediaPath = text((row as { media_path?: unknown }).media_path);
    if (mediaPath && !mediaPaths.includes(mediaPath)) mediaPaths.push(mediaPath);
  }

  const removed = await auth.admin.from('line_contacts').delete().eq('id', loaded.contact.id);
  if (removed.error) {
    return NextResponse.json({
      error: schemaError(removed.error.message) ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : removed.error.message,
    }, { status: schemaError(removed.error.message) ? 503 : 500 });
  }

  await auth.admin.from('line_link_attempts').delete().eq('line_user_id', loaded.lineUserId);

  for (const mediaPath of mediaPaths) {
    const remainingMessages = await auth.admin.from('line_messages').select('id').eq('media_path', mediaPath).limit(1);
    const remainingBroadcasts = await auth.admin.from('line_broadcasts').select('id').eq('media_path', mediaPath).limit(1);
    if (remainingMessages.error || remainingBroadcasts.error) continue;
    if (remainingMessages.data?.[0] || remainingBroadcasts.data?.[0]) continue;
    await auth.admin.storage.from(LINE_MEDIA_BUCKET).remove([mediaPath]);
  }

  return NextResponse.json({ ok: true });
}
