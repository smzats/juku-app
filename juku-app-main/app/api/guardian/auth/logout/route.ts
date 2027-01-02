import { NextResponse } from 'next/server';
import { lineService } from '@/lib/lineContacts';
import {
  GUARDIAN_COOKIE,
  clearGuardianCookieHeader,
  guardianUnavailable,
  hashSessionToken,
  readCookie,
} from '@/lib/guardianAuth';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const ready = lineService();
  if (!ready) return guardianUnavailable();
  const token = readCookie(request, GUARDIAN_COOKIE);
  if (token) {
    await ready.admin
      .from('guardian_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('token_hash', hashSessionToken(token))
      .is('revoked_at', null);
  }
  const response = NextResponse.json({ ok: true });
  response.headers.append('Set-Cookie', clearGuardianCookieHeader());
  return response;
}
