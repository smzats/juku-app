import { NextResponse } from 'next/server';
import { requireGuardianSession } from '@/lib/guardianAuth';
import { pushSchemaMissing, validatePushEndpoint, validatePushKeys } from '@/lib/webPush';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await requireGuardianSession(request);
  if ('error' in auth) return auth.error;

  let body: { endpoint?: unknown; keys?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const endpoint = validatePushEndpoint(body.endpoint);
  if (!endpoint.ok) return NextResponse.json({ error: endpoint.error }, { status: 400 });
  const keys = validatePushKeys(body.keys);
  if (!keys.ok) return NextResponse.json({ error: keys.error }, { status: 400 });

  const userAgent = (request.headers.get('user-agent') || '').slice(0, 500) || null;
  const existing = await auth.admin
    .from('push_subscriptions')
    .select('id')
    .eq('endpoint', endpoint.endpoint)
    .limit(1);
  if (existing.error) {
    return NextResponse.json({
      error: pushSchemaMissing(existing.error.message) ? '通知用テーブルが未作成です。SQLを実行してください。' : existing.error.message,
    }, { status: pushSchemaMissing(existing.error.message) ? 503 : 500 });
  }

  if (existing.data?.[0]?.id) {
    const updated = await auth.admin
      .from('push_subscriptions')
      .update({
        guardian_account_id: auth.session.guardian_account_id,
        p256dh: keys.p256dh,
        auth: keys.auth,
        user_agent: userAgent,
        is_active: true,
      })
      .eq('endpoint', endpoint.endpoint);
    if (updated.error) {
      return NextResponse.json({
        error: pushSchemaMissing(updated.error.message) ? '通知用テーブルが未作成です。SQLを実行してください。' : updated.error.message,
      }, { status: pushSchemaMissing(updated.error.message) ? 503 : 500 });
    }
  } else {
    const inserted = await auth.admin.from('push_subscriptions').insert({
      guardian_account_id: auth.session.guardian_account_id,
      endpoint: endpoint.endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      user_agent: userAgent,
      is_active: true,
    });
    if (inserted.error) {
      return NextResponse.json({
        error: pushSchemaMissing(inserted.error.message) ? '通知用テーブルが未作成です。SQLを実行してください。' : inserted.error.message,
      }, { status: pushSchemaMissing(inserted.error.message) ? 503 : 500 });
    }
  }

  return NextResponse.json({ ok: true });
}
