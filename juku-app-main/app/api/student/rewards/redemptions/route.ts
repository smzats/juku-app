import { NextResponse } from 'next/server';
import { requireStudent } from '@/lib/adminVideoAuth';
import { getPointBalance, loadAttendanceStudent } from '@/lib/attendancePoints';
import { monthJst } from '@/lib/attendanceLogic';
import {
  STUDENT_NOTE_MAX,
  clipNote,
  mapRewardRpcError,
  rewardExtrasMissing,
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
    item_code_snapshot: text(row.item_code_snapshot),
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

  let listed = await auth.admin
    .from('reward_redemptions')
    .select('id,reward_item_id,item_name_snapshot,item_code_snapshot,cost_points_snapshot,target_month,status,student_note,requested_at')
    .eq('student_id', loaded.student.id)
    .order('requested_at', { ascending: false })
    .limit(100);
  if (listed.error && rewardExtrasMissing(listed.error.message)) {
    listed = await auth.admin
      .from('reward_redemptions')
      .select('id,reward_item_id,item_name_snapshot,cost_points_snapshot,target_month,status,student_note,requested_at')
      .eq('student_id', loaded.student.id)
      .order('requested_at', { ascending: false })
      .limit(100);
  }
  if (listed.error) {
    return NextResponse.json({
      error: rewardSchemaMissing(listed.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : listed.error.message,
    }, { status: rewardSchemaMissing(listed.error.message) ? 503 : 500 });
  }

  const itemIds: string[] = [];
  for (const row of listed.data || []) {
    const id = text(row.reward_item_id);
    if (id && !itemIds.includes(id)) itemIds.push(id);
  }
  const items = itemIds.length
    ? await auth.admin.from('reward_items').select('id,item_code').in('id', itemIds)
    : { data: [], error: null };
  const itemCodeMap = new Map<string, string>();
  if (!items.error) {
    for (const row of items.data || []) itemCodeMap.set(text(row.id), text(row.item_code));
  }

  return NextResponse.json({
    redemptions: (listed.data || []).map((row) => {
      const mapped = asRedemption(row as Record<string, unknown>);
      if (!mapped.item_code_snapshot) mapped.item_code_snapshot = itemCodeMap.get(text(row.reward_item_id)) || '';
      return mapped;
    }),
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
  if (created?.id) {
    const item = await auth.admin.from('reward_items').select('item_code').eq('id', itemId).limit(1);
    const itemCode = text(item.data?.[0]?.item_code);
    if (itemCode) {
      const snapped = await auth.admin
        .from('reward_redemptions')
        .update({ item_code_snapshot: itemCode })
        .eq('id', text(created.id))
        .eq('student_id', loaded.student.id);
      if (!snapped.error) created.item_code_snapshot = itemCode;
    }
  }
  const balance = await getPointBalance(auth.admin, loaded.student.id);
  return NextResponse.json({
    redemption: created ? asRedemption(created) : null,
    point_balance: 'error' in balance ? null : balance.balance,
  });
}
