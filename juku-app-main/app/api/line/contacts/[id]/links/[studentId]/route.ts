import { NextResponse } from 'next/server';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { loadContactForStaff } from '@/lib/lineStaffContacts';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function DELETE(request: Request, { params }: { params: { id: string; studentId: string } }) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, text(params.id));
  if ('error' in loaded) {
    return NextResponse.json({
      error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.status });
  }

  const studentId = text(params.studentId);
  const current = loaded.contact.students.find((student) => student.student_id === studentId);
  if (!current) return NextResponse.json({ error: 'この生徒との紐付けはありません。' }, { status: 404 });
  if (auth.role === 'teacher' && current.branch_id !== auth.campus) {
    return NextResponse.json({ error: '自校舎の生徒だけ解除できます。' }, { status: 403 });
  }

  const removed = await auth.admin
    .from('line_student_links')
    .delete()
    .eq('line_contact_id', loaded.contact.id)
    .eq('student_id', studentId);
  if (removed.error) return NextResponse.json({ error: removed.error.message }, { status: 500 });

  const remaining = await auth.admin.from('line_student_links').select('id').eq('line_contact_id', loaded.contact.id).limit(1);
  if (remaining.error) return NextResponse.json({ error: remaining.error.message }, { status: 500 });
  if (!remaining.data?.[0]) {
    await auth.admin.from('line_contacts').update({ contact_type: 'external' }).eq('id', loaded.contact.id);
  }
  return NextResponse.json({ ok: true });
}
