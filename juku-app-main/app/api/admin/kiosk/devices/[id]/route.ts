import { NextResponse } from 'next/server';
import { requireAttendanceStaff, studentInScope } from '@/lib/attendanceStaff';
import { kioskSchemaMissing } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function DELETE(request: Request, context: { params: { id: string } }) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  const id = text(context.params.id);
  if (!id) return NextResponse.json({ error: '端末が指定されていません。' }, { status: 400 });

  const found = await auth.admin.from('kiosk_devices').select('id,branch_id,is_active,revoked_at').eq('id', id).limit(1);
  if (found.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(found.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : found.error.message,
    }, { status: kioskSchemaMissing(found.error.message) ? 503 : 500 });
  }
  const row = found.data?.[0];
  if (!row?.id) return NextResponse.json({ error: '端末が見つかりません。' }, { status: 404 });
  if (!studentInScope(text(row.branch_id), auth.role === 'teacher' ? auth.campus : null)) {
    return NextResponse.json({ error: '担当校舎以外は操作できません。' }, { status: 403 });
  }
  if (row.is_active === true && !row.revoked_at) {
    return NextResponse.json({ error: '先に失効させてください。' }, { status: 409 });
  }

  const removed = await auth.admin.from('kiosk_devices').delete().eq('id', id);
  if (removed.error) {
    return NextResponse.json({ error: removed.error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
