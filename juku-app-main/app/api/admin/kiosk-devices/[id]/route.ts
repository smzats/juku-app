import { NextResponse } from 'next/server';
import { requireAttendanceStaff, studentInScope } from '@/lib/attendanceStaff';
import { kioskSchemaMissing } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  const id = text(context.params.id);
  if (!id) return NextResponse.json({ error: '端末が指定されていません。' }, { status: 400 });

  let body: { isActive?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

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

  const isActive = body.isActive === true;
  const updated = await auth.admin.from('kiosk_devices').update({
    is_active: isActive,
    revoked_at: isActive ? null : new Date().toISOString(),
  }).eq('id', id).select('id,branch_id,device_name,is_active,revoked_at,last_seen_at,created_at').limit(1);
  if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
  const next = updated.data?.[0];
  if (!next?.id) return NextResponse.json({ error: '端末の状態を更新できませんでした。' }, { status: 500 });
  return NextResponse.json({
    device: {
      id: text(next.id),
      branch_id: text(next.branch_id),
      device_name: text(next.device_name),
      is_active: next.is_active === true && !next.revoked_at,
      revoked_at: text(next.revoked_at) || null,
      last_seen_at: text(next.last_seen_at) || null,
      created_at: text(next.created_at),
    },
  });
}
