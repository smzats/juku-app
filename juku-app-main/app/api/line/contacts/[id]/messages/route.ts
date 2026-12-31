import { NextResponse } from 'next/server';
import { lineEnvStatus, sendLinePushMessage } from '@/lib/lineMessaging';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { loadContactForStaff, loadTimeline } from '@/lib/lineStaffContacts';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, text(params.id));
  if ('error' in loaded) {
    return NextResponse.json({
      error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.status });
  }

  const timeline = await loadTimeline(auth.admin, loaded.contact.id);
  if (timeline.error) {
    return NextResponse.json({
      error: timeline.missingSchema ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : timeline.error,
    }, { status: timeline.missingSchema ? 503 : 500 });
  }

  const url = new URL(request.url);
  if (url.searchParams.get('markRead') === '1' && loaded.contact.unread_count > 0) {
    await auth.admin.from('line_contacts').update({ unread_count: 0 }).eq('id', loaded.contact.id);
  }

  return NextResponse.json({
    contact: { ...loaded.contact, unread_count: url.searchParams.get('markRead') === '1' ? 0 : loaded.contact.unread_count },
    items: timeline.items,
    line_ready: lineEnvStatus().accessToken,
  });
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, text(params.id));
  if ('error' in loaded) {
    return NextResponse.json({
      error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.status });
  }

  if (!lineEnvStatus().accessToken) {
    return NextResponse.json({ error: 'LINEの送信設定が不足しているため、送信していません。' }, { status: 503 });
  }
  if (loaded.contact.is_blocked) {
    return NextResponse.json({ error: 'ブロック中の友だちには送信できません。' }, { status: 409 });
  }

  let body: { text?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const message = text(body.text);
  if (!message || message.length > 4000) {
    return NextResponse.json({ error: '送信する本文を確認してください。' }, { status: 400 });
  }

  const pushed = await sendLinePushMessage(loaded.lineUserId, message);
  if (!pushed.ok) {
    return NextResponse.json({ error: pushed.error || 'LINEへの送信に失敗したため、送信済みにはしていません。' }, { status: 502 });
  }

  const inserted = await auth.admin.from('line_messages').insert({
    line_contact_id: loaded.contact.id,
    direction: 'outbound',
    sender_teacher_id: auth.callerId,
    message_type: 'text',
    body: message,
  });
  if (inserted.error) {
    return NextResponse.json({ error: 'LINEへは送信しましたが、履歴の保存に失敗しました。' }, { status: 500 });
  }
  await auth.admin.from('line_contacts').update({ last_message_at: new Date().toISOString() }).eq('id', loaded.contact.id);
  return NextResponse.json({ ok: true });
}
