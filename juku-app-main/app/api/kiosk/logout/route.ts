import { NextResponse } from 'next/server';
import { clearKioskCookieHeader } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

export async function POST() {
  const response = NextResponse.json({ ok: true });
  response.headers.append('Set-Cookie', clearKioskCookieHeader());
  return response;
}
