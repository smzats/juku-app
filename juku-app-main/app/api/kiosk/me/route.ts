import { NextResponse } from 'next/server';
import { requireKioskDevice } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireKioskDevice(request);
  if ('error' in auth) return auth.error;
  return NextResponse.json({ device: auth.device });
}
