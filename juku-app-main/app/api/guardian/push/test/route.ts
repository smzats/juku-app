import { NextResponse } from 'next/server';
import { requireGuardianSession } from '@/lib/guardianAuth';
import { consumeTestCooldown, sendGuardianTestPush, validatePushEndpoint } from '@/lib/webPush';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await requireGuardianSession(request);
  if ('error' in auth) return auth.error;

  let body: { endpoint?: unknown } = {};
  try {
    const raw = await request.text();
    body = raw ? JSON.parse(raw) as { endpoint?: unknown } : {};
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  let endpoint = '';
  if (body.endpoint != null && String(body.endpoint).trim()) {
    const checked = validatePushEndpoint(body.endpoint);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    endpoint = checked.endpoint;
  }

  const cooldown = consumeTestCooldown(auth.session.guardian_account_id);
  if (!cooldown.ok) {
    return NextResponse.json({ error: 'テスト通知は少し時間をおいてから送ってください。' }, { status: 429 });
  }

  const result = await sendGuardianTestPush(auth.admin, auth.session.guardian_account_id, endpoint);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    skipped: result.skipped,
    sent: result.sent,
    failed: result.failed,
    cleaned: result.cleaned,
  });
}
