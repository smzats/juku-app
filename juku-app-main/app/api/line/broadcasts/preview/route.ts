import { NextResponse } from 'next/server';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { parseBroadcastFilter, resolveBroadcastTargets } from '@/lib/lineBroadcasts';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  let body: { targetFilter?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const filter = parseBroadcastFilter(body.targetFilter, auth.role, auth.campus);
  const resolved = await resolveBroadcastTargets(auth.admin, auth.role, auth.campus, filter);
  if (resolved.error) {
    return NextResponse.json({
      error: resolved.missingSchema ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : resolved.error,
      recipient_count: 0,
      options: resolved.options,
      candidates: resolved.candidates,
    }, { status: resolved.missingSchema ? 503 : 500 });
  }

  return NextResponse.json({
    recipient_count: resolved.targets.length,
    options: resolved.options,
    candidates: resolved.candidates,
    role: auth.role,
    viewer_campus: auth.campus,
  });
}
