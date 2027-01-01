import { NextResponse } from 'next/server';
import { shouldPromoteLinkedStatus } from '@/lib/lineContactMeta';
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

  let body: { studentId?: unknown; relationType?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const studentId = text(body.studentId);
  const relationType = text(body.relationType) === 'guardian' ? 'guardian' : text(body.relationType) === 'student' ? 'student' : '';
  if (!studentId || !relationType) return NextResponse.json({ error: '生徒IDと区分を確認してください。' }, { status: 400 });

  const teacher = await auth.admin.from('teachers').select('id').eq('id', studentId).limit(1);
  if (teacher.error) return NextResponse.json({ error: teacher.error.message }, { status: 500 });
  if (teacher.data?.[0]?.id) return NextResponse.json({ error: '教師・管理者アカウントは紐付けできません。' }, { status: 403 });

  const student = await auth.admin.from('students').select('id,name,grade,branch_id,is_pending_delete').eq('id', studentId).limit(1);
  if (student.error) return NextResponse.json({ error: student.error.message }, { status: 500 });
  const record = student.data?.[0] as { id?: unknown; branch_id?: unknown; is_pending_delete?: unknown } | undefined;
  if (!record?.id || record.is_pending_delete === true) {
    return NextResponse.json({ error: '該当する生徒が見つかりません。' }, { status: 404 });
  }
  if (auth.role === 'teacher' && text(record.branch_id) !== auth.campus) {
    return NextResponse.json({ error: '自校舎の生徒だけ紐付けできます。' }, { status: 403 });
  }

  const linked = await auth.admin.from('line_student_links').upsert({
    line_contact_id: loaded.contact.id,
    student_id: text(record.id),
    relation_type: relationType,
    verified_at: new Date().toISOString(),
  }, { onConflict: 'line_contact_id,student_id' });
  if (linked.error) return NextResponse.json({ error: linked.error.message }, { status: 500 });

  const contactPatch: Record<string, unknown> = { contact_type: 'linked' };
  if (shouldPromoteLinkedStatus(loaded.contact.status)) contactPatch.status = '塾生';
  await auth.admin.from('line_contacts').update(contactPatch).eq('id', loaded.contact.id);
  return NextResponse.json({ ok: true });
}
