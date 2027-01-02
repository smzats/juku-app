import { NextResponse } from 'next/server';
import { lineService } from '@/lib/lineContacts';
import {
  GUARDIAN_CODE_MAX_ATTEMPTS,
  GUARDIAN_SESSION_TTL_MS,
  createSessionToken,
  guardianCookieHeader,
  guardianSchemaMissing,
  guardianUnavailable,
  hashSessionToken,
  verifyLoginCode,
} from '@/lib/guardianAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const ready = lineService();
  if (!ready) return guardianUnavailable();

  let body: { guardianCode?: unknown; code?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const guardianCode = text(body.guardianCode);
  const code = text(body.code);
  if (!guardianCode || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: '保護者IDと6桁コードを確認してください。' }, { status: 400 });
  }

  const account = await ready.admin
    .from('guardian_accounts')
    .select('id,guardian_code')
    .eq('guardian_code', guardianCode)
    .limit(1);
  if (account.error) {
    return NextResponse.json({
      error: guardianSchemaMissing(account.error.message) ? '保護者用テーブルが未作成です。SQLを実行してください。' : account.error.message,
    }, { status: guardianSchemaMissing(account.error.message) ? 503 : 500 });
  }
  const guardian = account.data?.[0] as { id?: unknown } | undefined;
  if (!guardian?.id) return NextResponse.json({ error: '保護者IDまたはコードが違います。' }, { status: 401 });

  const nowIso = new Date().toISOString();
  const codes = await ready.admin
    .from('guardian_login_codes')
    .select('id,code_hash,expires_at,used_at,attempts,invalidated_at')
    .eq('guardian_account_id', text(guardian.id))
    .is('used_at', null)
    .is('invalidated_at', null)
    .gt('expires_at', nowIso)
    .order('created_at', { ascending: false })
    .limit(1);
  if (codes.error) {
    return NextResponse.json({
      error: guardianSchemaMissing(codes.error.message) ? '保護者用テーブルが未作成です。SQLを実行してください。' : codes.error.message,
    }, { status: guardianSchemaMissing(codes.error.message) ? 503 : 500 });
  }
  const current = codes.data?.[0] as {
    id?: unknown;
    code_hash?: unknown;
    expires_at?: unknown;
    attempts?: unknown;
  } | undefined;
  if (!current?.id) {
    return NextResponse.json({ error: '保護者IDまたはコードが違います。' }, { status: 401 });
  }

  const matched = verifyLoginCode(code, text(current.code_hash));
  if (!matched) {
    for (let retry = 0; retry < 5; retry += 1) {
      const latest = await ready.admin
        .from('guardian_login_codes')
        .select('id,attempts,used_at,invalidated_at,expires_at')
        .eq('id', text(current.id))
        .limit(1);
      const row = latest.data?.[0] as { id?: unknown; attempts?: unknown; used_at?: unknown; invalidated_at?: unknown; expires_at?: unknown } | undefined;
      if (!row?.id || row.used_at || row.invalidated_at || Date.parse(text(row.expires_at)) <= Date.now()) break;
      const previous = Number(row.attempts || 0);
      const attempts = previous + 1;
      const patch: Record<string, unknown> = { attempts };
      if (attempts >= GUARDIAN_CODE_MAX_ATTEMPTS) patch.invalidated_at = new Date().toISOString();
      const updated = await ready.admin
        .from('guardian_login_codes')
        .update(patch)
        .eq('id', text(row.id))
        .eq('attempts', previous)
        .is('used_at', null)
        .is('invalidated_at', null)
        .select('id')
        .limit(1);
      if (updated.data?.[0]?.id) break;
    }
    return NextResponse.json({ error: '保護者IDまたはコードが違います。' }, { status: 401 });
  }

  const used = await ready.admin
    .from('guardian_login_codes')
    .update({ used_at: new Date().toISOString() })
    .eq('id', text(current.id))
    .is('used_at', null)
    .is('invalidated_at', null)
    .gt('expires_at', new Date().toISOString())
    .select('id')
    .limit(1);
  if (used.error || !used.data?.[0]?.id) {
    return NextResponse.json({ error: 'このコードは使えません。LINEで再発行してください。' }, { status: 401 });
  }

  const token = createSessionToken();
  const expiresAt = new Date(Date.now() + GUARDIAN_SESSION_TTL_MS).toISOString();
  const session = await ready.admin.from('guardian_sessions').insert({
    guardian_account_id: text(guardian.id),
    token_hash: hashSessionToken(token),
    user_agent: request.headers.get('user-agent') || null,
    expires_at: expiresAt,
    last_seen_at: new Date().toISOString(),
  });
  if (session.error) {
    return NextResponse.json({
      error: guardianSchemaMissing(session.error.message) ? '保護者用テーブルが未作成です。SQLを実行してください。' : session.error.message,
    }, { status: guardianSchemaMissing(session.error.message) ? 503 : 500 });
  }

  const response = NextResponse.json({ ok: true, guardian_code: guardianCode });
  response.headers.append('Set-Cookie', guardianCookieHeader(token, Math.floor(GUARDIAN_SESSION_TTL_MS / 1000)));
  return response;
}
