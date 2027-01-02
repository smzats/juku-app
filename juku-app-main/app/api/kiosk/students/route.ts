import { NextResponse } from 'next/server';
import { requireKioskDevice } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireKioskDevice(request);
  if ('error' in auth) return auth.error;
  const query = text(new URL(request.url).searchParams.get('q')).toLowerCase();

  const listed = await auth.admin
    .from('students')
    .select('id,name,grade,branch_id,is_pending_delete')
    .eq('branch_id', auth.device.branch_id);
  if (listed.error) return NextResponse.json({ error: listed.error.message }, { status: 500 });

  const students = (listed.data || [])
    .filter((row) => row.is_pending_delete !== true)
    .map((row) => ({
      id: text(row.id),
      name: text(row.name) || '名前未設定',
      grade: text(row.grade),
    }))
    .filter((row) => row.id && (!query || row.id.toLowerCase().includes(query) || row.name.toLowerCase().includes(query)))
    .slice(0, 20);

  return NextResponse.json({ students });
}
