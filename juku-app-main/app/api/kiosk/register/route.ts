import { NextResponse } from 'next/server';
import { lineService } from '@/lib/lineContacts';
import {
  KIOSK_COOKIE_MAX_AGE_SEC,
  hashKioskToken,
  kioskCookieHeader,
  kioskSchemaMissing,
  kioskUnavailable,
} from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const ready = lineService();
  if (!ready) return kioskUnavailable();
  let body: { token?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const token = text(body.token);
  if (!token) return NextResponse.json({ error: '受付端末トークンを入力してください。' }, { status: 400 });

  const found = await ready.admin
    .from('kiosk_devices')
    .select('id,branch_id,device_name,is_active,revoked_at')
    .eq('token_hash', hashKioskToken(token))
    .limit(1);
  if (found.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(found.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : found.error.message,
    }, { status: kioskSchemaMissing(found.error.message) ? 503 : 500 });
  }
  const row = found.data?.[0] as { id?: unknown; branch_id?: unknown; device_name?: unknown; is_active?: unknown; revoked_at?: unknown } | undefined;
  if (!row?.id || row.is_active !== true || row.revoked_at) {
    return NextResponse.json({ error: '受付端末トークンが違います。' }, { status: 401 });
  }

  await ready.admin.from('kiosk_devices').update({ last_seen_at: new Date().toISOString() }).eq('id', text(row.id));
  const response = NextResponse.json({
    ok: true,
    device: {
      id: text(row.id),
      branch_id: text(row.branch_id),
      device_name: text(row.device_name),
    },
  });
  response.headers.append('Set-Cookie', kioskCookieHeader(token, KIOSK_COOKIE_MAX_AGE_SEC));
  return response;
}
