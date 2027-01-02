import { createHash, randomBytes } from 'crypto';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { lineService } from '@/lib/lineContacts';

export const KIOSK_COOKIE = 'ylog_kiosk_session';
export const KIOSK_COOKIE_MAX_AGE_SEC = 365 * 24 * 60 * 60;

export type KioskDevice = {
  id: string;
  branch_id: string;
  device_name: string;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function hashKioskToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createKioskToken(): string {
  return `ylog_kiosk_${randomBytes(24).toString('hex')}`;
}

export function kioskSchemaMissing(message: string): boolean {
  return /kiosk_devices|student_qr_tokens|student_attendance_logs|point_ledger|student_point_balances|point_import_batches|schema cache|does not exist/i.test(message);
}

export function kioskUnavailable(): NextResponse {
  return NextResponse.json({ error: '受付端末の接続設定が不足しています。' }, { status: 503 });
}

export function kioskSchemaError(): NextResponse {
  return NextResponse.json({ error: '出退用テーブルが未作成です。SQLを実行してください。' }, { status: 503 });
}

export function readCookie(request: Request, name: string): string {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('=') || '');
  }
  return '';
}

export function kioskCookieHeader(token: string, maxAgeSec: number): string {
  const parts = [
    `${KIOSK_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  return parts.join('; ');
}

export function clearKioskCookieHeader(): string {
  const parts = [
    `${KIOSK_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (process.env.NODE_ENV === 'production') parts.push('Secure');
  return parts.join('; ');
}

export async function requireKioskDevice(
  request: Request,
): Promise<{ admin: SupabaseClient; device: KioskDevice; token: string } | { error: NextResponse }> {
  const ready = lineService();
  if (!ready) return { error: kioskUnavailable() };
  const token = readCookie(request, KIOSK_COOKIE);
  if (!token) return { error: NextResponse.json({ error: '受付端末を登録してください。' }, { status: 401 }) };

  const found = await ready.admin
    .from('kiosk_devices')
    .select('id,branch_id,device_name,is_active,revoked_at')
    .eq('token_hash', hashKioskToken(token))
    .limit(1);
  if (found.error) {
    return { error: kioskSchemaMissing(found.error.message) ? kioskSchemaError() : NextResponse.json({ error: found.error.message }, { status: 500 }) };
  }
  const row = found.data?.[0] as { id?: unknown; branch_id?: unknown; device_name?: unknown; is_active?: unknown; revoked_at?: unknown } | undefined;
  if (!row?.id || row.is_active !== true || row.revoked_at) {
    return { error: NextResponse.json({ error: '受付端末を登録してください。' }, { status: 401 }) };
  }

  await ready.admin.from('kiosk_devices').update({ last_seen_at: new Date().toISOString() }).eq('id', text(row.id));
  return {
    admin: ready.admin,
    token,
    device: {
      id: text(row.id),
      branch_id: text(row.branch_id),
      device_name: text(row.device_name),
    },
  };
}
