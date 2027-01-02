import { NextResponse } from 'next/server';
import { verifyLiffIdToken } from '@/lib/lineMessaging';
import { lineService, unavailable } from '@/lib/lineContacts';
import {
  GUARDIAN_CODE_TTL_MS,
  createSixDigitCode,
  ensureGuardianAccountForLineUser,
  guardianSchemaMissing,
  hashLoginCode,
} from '@/lib/guardianAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const ready = lineService();
  if (!ready) return unavailable();

  let body: { idToken?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const verified = await verifyLiffIdToken(text(body.idToken));
  if ('error' in verified) return NextResponse.json({ error: verified.error }, { status: verified.status });

  const ensured = await ensureGuardianAccountForLineUser(ready.admin, verified.lineUserId);
  if ('error' in ensured) {
    return NextResponse.json({ error: ensured.error }, { status: ensured.status });
  }

  const now = new Date();
  const invalidated = await ready.admin
    .from('guardian_login_codes')
    .update({ invalidated_at: now.toISOString() })
    .eq('guardian_account_id', ensured.account.id)
    .is('used_at', null)
    .is('invalidated_at', null);
  if (invalidated.error) {
    return NextResponse.json({
      error: guardianSchemaMissing(invalidated.error.message) ? '保護者用テーブルが未作成です。SQLを実行してください。' : invalidated.error.message,
    }, { status: guardianSchemaMissing(invalidated.error.message) ? 503 : 500 });
  }

  const code = createSixDigitCode();
  const expiresAt = new Date(now.getTime() + GUARDIAN_CODE_TTL_MS).toISOString();
  const inserted = await ready.admin.from('guardian_login_codes').insert({
    guardian_account_id: ensured.account.id,
    code_hash: hashLoginCode(code),
    expires_at: expiresAt,
    attempts: 0,
  });
  if (inserted.error) {
    return NextResponse.json({
      error: guardianSchemaMissing(inserted.error.message) ? '保護者用テーブルが未作成です。SQLを実行してください。' : inserted.error.message,
    }, { status: guardianSchemaMissing(inserted.error.message) ? 503 : 500 });
  }

  return NextResponse.json({
    guardian_code: ensured.account.guardian_code,
    code,
    expires_at: expiresAt,
    expires_in_sec: Math.floor(GUARDIAN_CODE_TTL_MS / 1000),
  });
}
