import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { cronAuthorized, runLineCleanup } from '@/lib/lineCleanup';
import { requireLineAdmin } from '@/lib/lineStaffAuth';

export const runtime = 'nodejs';

async function resolveCleanupAdmin(request: Request) {
  if (cronAuthorized(request)) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (!url || !serviceKey) return { error: NextResponse.json({ error: 'LINE連絡の接続設定が不足しています。' }, { status: 503 }) };
    return {
      admin: createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      }),
    };
  }
  const auth = await requireLineAdmin(request);
  if ('error' in auth) return auth;
  return { admin: auth.admin };
}

async function executeCleanup(request: Request, dryRun: boolean) {
  const auth = await resolveCleanupAdmin(request);
  if ('error' in auth) return auth.error;
  const result = await runLineCleanup(auth.admin, dryRun);
  if (result.error || !result.result) {
    return NextResponse.json({
      error: result.missingSchema ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : (result.error || '整理できませんでした。'),
    }, { status: result.missingSchema ? 503 : 500 });
  }
  return NextResponse.json(result.result);
}

export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: '定期実行の認証に失敗しました。' }, { status: 401 });
  }
  const url = new URL(request.url);
  const dryRun = url.searchParams.get('dryRun') !== 'false';
  return executeCleanup(request, dryRun);
}

export async function POST(request: Request) {
  let body: { dryRun?: unknown } = {};
  try {
    const raw = await request.text();
    if (raw) body = JSON.parse(raw) as { dryRun?: unknown };
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  return executeCleanup(request, body.dryRun !== false);
}
