import { NextResponse } from 'next/server';
import { loadAttendanceStudent } from '@/lib/attendancePoints';
import { requireAttendanceStaff, studentInScope } from '@/lib/attendanceStaff';
import { TEACHER_NOTE_MAX, clipNote, isRewardStatus, rewardSchemaMissing, rewardStatusLabel } from '@/lib/rewardLogic';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  const id = text(context.params.id);
  if (!id) return NextResponse.json({ error: '申請が指定されていません。' }, { status: 400 });

  let body: { status?: unknown; teacher_note?: unknown; teacherNote?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const found = await auth.admin
    .from('reward_redemptions')
    .select('id,student_id,status,teacher_note,item_name_snapshot,cost_points_snapshot,target_month,student_note,requested_at')
    .eq('id', id)
    .limit(1);
  if (found.error) {
    return NextResponse.json({
      error: rewardSchemaMissing(found.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : found.error.message,
    }, { status: rewardSchemaMissing(found.error.message) ? 503 : 500 });
  }
  const current = found.data?.[0] as Record<string, unknown> | undefined;
  if (!current?.id) return NextResponse.json({ error: '申請が見つかりません。' }, { status: 404 });

  const loaded = await loadAttendanceStudent(auth.admin, text(current.student_id));
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.httpStatus });
  if (!studentInScope(loaded.student.branch_id, auth.role === 'teacher' ? auth.campus : null)) {
    return NextResponse.json({ error: '担当校舎以外は操作できません。' }, { status: 403 });
  }

  const patch: Record<string, unknown> = {};
  if ('status' in body) {
    if (!isRewardStatus(body.status)) {
      return NextResponse.json({ error: 'ステータスは申請中・発注済・渡し済のみです。' }, { status: 400 });
    }
    patch.status = body.status;
  }
  if ('teacher_note' in body || 'teacherNote' in body) {
    patch.teacher_note = clipNote(body.teacher_note ?? body.teacherNote, TEACHER_NOTE_MAX) || null;
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: '変更内容がありません。' }, { status: 400 });

  const updated = await auth.admin
    .from('reward_redemptions')
    .update(patch)
    .eq('id', id)
    .select('id,student_id,status,teacher_note,item_name_snapshot,cost_points_snapshot,target_month,student_note,requested_at')
    .limit(1);
  if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
  const row = (updated.data?.[0] || current) as Record<string, unknown>;
  return NextResponse.json({
    redemption: {
      id: text(row.id),
      student_id: text(row.student_id),
      student_name: loaded.student.name,
      grade: loaded.student.grade,
      branch_id: loaded.student.branch_id,
      item_name_snapshot: text(row.item_name_snapshot),
      cost_points_snapshot: Number(row.cost_points_snapshot || 0),
      target_month: text(row.target_month),
      status: text(row.status),
      status_label: rewardStatusLabel(row.status),
      student_note: text(row.student_note),
      teacher_note: text(row.teacher_note),
      requested_at: text(row.requested_at),
    },
  });
}
