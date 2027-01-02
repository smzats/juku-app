import { NextResponse } from 'next/server';
import { requireGuardianSession } from '@/lib/guardianAuth';
import { isWebPushConfigured, listActiveGuardianSubscriptions, pushSchemaMissing, vapidPublicKey } from '@/lib/webPush';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireGuardianSession(request);
  if ('error' in auth) return auth.error;

  const endpoint = text(new URL(request.url).searchParams.get('endpoint'));
  const listed = await listActiveGuardianSubscriptions(auth.admin, auth.session.guardian_account_id);
  if (listed.error) {
    return NextResponse.json({
      error: pushSchemaMissing(listed.error) ? '通知用テーブルが未作成です。SQLを実行してください。' : listed.error,
    }, { status: pushSchemaMissing(listed.error) ? 503 : 500 });
  }

  return NextResponse.json({
    configured: isWebPushConfigured(),
    publicKey: vapidPublicKey(),
    isThisDeviceSubscribed: Boolean(endpoint && listed.rows.some((row) => row.endpoint === endpoint)),
    activeDeviceCount: listed.rows.length,
  });
}
