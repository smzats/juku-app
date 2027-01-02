import { NextResponse } from 'next/server';
import { requireGuardianSession } from '@/lib/guardianAuth';
import { pushSchemaMissing, validatePushEndpoint } from '@/lib/webPush';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await requireGuardianSession(request);
  if ('error' in auth) return auth.error;

  let body: { endpoint?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const endpoint = validatePushEndpoint(body.endpoint);
  if (!endpoint.ok) return NextResponse.json({ error: endpoint.error }, { status: 400 });

  const updated = await auth.admin
    .from('push_subscriptions')
    .update({ is_active: false })
    .eq('guardian_account_id', auth.session.guardian_account_id)
    .eq('endpoint', endpoint.endpoint);
  if (updated.error) {
    return NextResponse.json({
      error: pushSchemaMissing(updated.error.message) ? '通知用テーブルが未作成です。SQLを実行してください。' : updated.error.message,
    }, { status: pushSchemaMissing(updated.error.message) ? 503 : 500 });
  }
  return NextResponse.json({ ok: true });
}
