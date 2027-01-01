import { NextResponse } from 'next/server';
import { getLineProfile, lineEnvStatus, verifyLineSignature } from '@/lib/lineMessaging';
import { ensureContact, lineService, schemaMissing } from '@/lib/lineContacts';

export const runtime = 'nodejs';

type LineEvent = {
  type?: string;
  source?: { userId?: string };
  message?: { id?: string; type?: string; text?: string };
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const env = lineEnvStatus();
  if (!env.secret) return NextResponse.json({ error: 'LINE Webhookの設定が不足しています。' }, { status: 503 });

  const rawBody = await request.text();
  const signature = request.headers.get('x-line-signature');
  if (!verifyLineSignature(rawBody, signature)) {
    return NextResponse.json({ error: '署名を確認できませんでした。' }, { status: 401 });
  }

  const ready = lineService();
  if (!ready) return NextResponse.json({ error: 'LINE連携の接続設定が不足しています。' }, { status: 503 });

  let payload: { events?: LineEvent[] };
  try {
    payload = JSON.parse(rawBody) as { events?: LineEvent[] };
  } catch {
    return NextResponse.json({ error: 'Webhookを読み取れませんでした。' }, { status: 400 });
  }

  const events = Array.isArray(payload.events) ? payload.events : [];
  for (const event of events) {
    const lineUserId = text(event.source?.userId);
    if (!lineUserId) continue;
    const profile = await getLineProfile(lineUserId);
    const contact = await ensureContact(ready.admin, lineUserId, profile);
    if ('error' in contact) {
      if (schemaMissing(contact.error)) return NextResponse.json({ error: 'LINE連携のテーブルが未作成です。' }, { status: 503 });
      return NextResponse.json({ error: contact.error }, { status: 500 });
    }

    if (event.type === 'follow') {
      const patch: Record<string, unknown> = {
        is_blocked: false,
        followed_at: new Date().toISOString(),
        unfollowed_at: null,
      };
      if (profile?.displayName) patch.display_name = profile.displayName;
      if (profile?.pictureUrl) patch.picture_url = profile.pictureUrl;
      const updated = await ready.admin.from('line_contacts').update(patch).eq('id', contact.id);
      if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
      continue;
    }

    if (event.type === 'unfollow') {
      const updated = await ready.admin.from('line_contacts').update({
        is_blocked: true,
        unfollowed_at: new Date().toISOString(),
      }).eq('id', contact.id);
      if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
      continue;
    }

    if (event.type === 'message') {
      const messageType = event.message?.type === 'text' ? 'text' : event.message?.type === 'image' ? 'image' : 'other';
      const lineMessageId = text(event.message?.id);
      const inserted = await ready.admin.from('line_messages').insert({
        line_contact_id: contact.id,
        direction: 'inbound',
        message_type: messageType,
        body: messageType === 'text' ? text(event.message?.text) : '',
        line_message_id: lineMessageId || null,
      }).select('id').limit(1);
      if (inserted.error) {
        if (/duplicate|unique/i.test(inserted.error.message)) continue;
        return NextResponse.json({ error: inserted.error.message }, { status: 500 });
      }
      const current = await ready.admin.from('line_contacts').select('unread_count').eq('id', contact.id).limit(1);
      const unread = Number(current.data?.[0]?.unread_count || 0) + 1;
      await ready.admin.from('line_contacts').update({
        unread_count: unread,
        last_message_at: new Date().toISOString(),
      }).eq('id', contact.id);
    }
  }

  return NextResponse.json({ ok: true });
}
