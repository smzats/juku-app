import { NextResponse } from 'next/server';
import { requireStudent } from '@/lib/adminVideoAuth';
import { getPointBalance, loadAttendanceStudent } from '@/lib/attendancePoints';
import { monthJst } from '@/lib/attendanceLogic';
import {
  STUDENT_NOTE_MAX,
  clipNote,
  mapRewardRpcError,
  rewardSchemaMissing,
  rewardStatusLabel,
} from '@/lib/rewardLogic';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function asRedemption(row: Record<string, unknown>) {
  return {
    id: text(row.id),
    item_name_snapshot: text(row.item_name_snapshot),
    cost_points_snapshot: Number(row.cost_points_snapshot || 0),
    target_month: text(row.target_month),
    status: text(row.status),
    status_label: rewardStatusLabel(row.status),
    student_note: text(row.student_note),
    requested_at: text(row.requested_at),
  };
}

export async function GET(request: Request) {
  const auth = await requireStudent(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadAttendanceStudent(auth.admin, auth.studentId);
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.httpStatus });
  if (loaded.student.is_pending_delete) {
    return NextResponse.json({ error: 'このアカウントでは商品交換できません。' }, { status: 403 });
  }

  const listed = await auth.admin
    .from('reward_redemptions')
    .select('id,item_name_snapshot,cost_points_snapshot,target_month,status,student_note,requested_at')
    .eq('student_id', loaded.student.id)
    .order('requested_at', { ascending: false })
    .limit(100);
  if (listed.error) {
    return NextResponse.json({
      error: rewardSchemaMissing(listed.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : listed.error.message,
    }, { status: rewardSchemaMissing(listed.error.message) ? 503 : 500 });
  }

  return NextResponse.json({
    redemptions: (listed.data || []).map((row) => asRedemption(row as Record<string, unknown>)),
  });
}

export async function POST(request: Request) {
  const auth = await requireStudent(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadAttendanceStudent(auth.admin, auth.studentId);
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.httpStatus });
  if (loaded.student.is_pending_delete) {
    return NextResponse.json({ error: 'このアカウントでは交換申請できません。' }, { status: 403 });
  }

  let body: { itemId?: unknown; studentMemo?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const itemId = text(body.itemId);
  if (!itemId) return NextResponse.json({ error: '商品を選択してください。' }, { status: 400 });
  const studentMemo = clipNote(body.studentMemo, STUDENT_NOTE_MAX);

  const rpc = await auth.admin.rpc('request_reward_redemption', {
    p_student_id: loaded.student.id,
    p_reward_item_id: itemId,
    p_target_month: monthJst(),
    p_student_note: studentMemo || null,
  });
  if (rpc.error) {
    const mapped = mapRewardRpcError(rpc.error.message);
    return NextResponse.json({ error: mapped.error }, { status: mapped.status });
  }

  const created = (Array.isArray(rpc.data) ? rpc.data[0] : rpc.data) as Record<string, unknown> | null;
  const balance = await getPointBalance(auth.admin, loaded.student.id);
  return NextResponse.json({
    redemption: created ? asRedemption(created) : null,
    point_balance: 'error' in balance ? null : balance.balance,
  });
}
