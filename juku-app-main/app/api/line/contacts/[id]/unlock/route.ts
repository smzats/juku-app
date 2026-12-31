import { NextResponse } from 'next/server';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { loadContactForStaff } from '@/lib/lineStaffContacts';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, text(params.id));
  if ('error' in loaded) {
    return NextResponse.json({
      error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.status });
  }

  const reset = await auth.admin.from('line_link_attempts').upsert({
    line_user_id: loaded.lineUserId,
    fail_count: 0,
    locked_until: null,
  });
  if (reset.error) return NextResponse.json({ error: reset.error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
