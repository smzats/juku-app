import type { SupabaseClient } from '@supabase/supabase-js';
import { monthJst } from '@/lib/attendanceLogic';
import { studentInScope } from '@/lib/attendanceStaff';
import { isRewardStatus, isTargetMonth, rewardExtrasMissing, rewardSchemaMissing, rewardStatusLabel } from '@/lib/rewardLogic';

export type RewardRedemptionRow = {
  id: string;
  student_id: string;
  student_name: string;
  grade: string;
  branch_id: string;
  item_name_snapshot: string;
  item_code_snapshot: string;
  cost_points_snapshot: number;
  target_month: string;
  status: string;
  status_label: string;
  student_note: string;
  teacher_note: string;
  requested_at: string;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function listRewardRedemptions(
  admin: SupabaseClient,
  input: {
    month: string;
    status: string;
    campus: string | null;
    query: string;
  },
): Promise<{ month: string; rows: RewardRedemptionRow[]; error: string | null; statusCode: number }> {
  const month = isTargetMonth(input.month) ? input.month : monthJst();
  const baseSelect = 'id,student_id,reward_item_id,item_name_snapshot,cost_points_snapshot,target_month,status,student_note,teacher_note,requested_at';
  let query = admin
    .from('reward_redemptions')
    .select(`${baseSelect},item_code_snapshot`)
    .eq('target_month', month)
    .order('requested_at', { ascending: false })
    .limit(500);
  if (isRewardStatus(input.status)) query = query.eq('status', input.status);
  let listed = await query;
  if (listed.error && rewardExtrasMissing(listed.error.message)) {
    let fallback = admin
      .from('reward_redemptions')
      .select(baseSelect)
      .eq('target_month', month)
      .order('requested_at', { ascending: false })
      .limit(500);
    if (isRewardStatus(input.status)) fallback = fallback.eq('status', input.status);
    listed = await fallback;
  }
  if (listed.error) {
    return {
      month,
      rows: [],
      error: rewardSchemaMissing(listed.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : listed.error.message,
      statusCode: rewardSchemaMissing(listed.error.message) ? 503 : 500,
    };
  }

  const studentIds: string[] = [];
  for (const row of listed.data || []) {
    const id = text(row.student_id);
    if (id && !studentIds.includes(id)) studentIds.push(id);
  }
  const students = studentIds.length
    ? await admin.from('students').select('id,name,grade,branch_id').in('id', studentIds)
    : { data: [], error: null };
  if (students.error) return { month, rows: [], error: students.error.message, statusCode: 500 };
  const studentMap = new Map((students.data || []).map((row) => [text(row.id), row]));

  const itemIds: string[] = [];
  for (const row of listed.data || []) {
    const id = text(row.reward_item_id);
    if (id && !itemIds.includes(id)) itemIds.push(id);
  }
  const items = itemIds.length
    ? await admin.from('reward_items').select('id,item_code').in('id', itemIds)
    : { data: [], error: null };
  const itemCodeMap = new Map<string, string>();
  if (!items.error) {
    for (const row of items.data || []) itemCodeMap.set(text(row.id), text(row.item_code));
  }
  const needle = input.query.toLowerCase();

  const rows = (listed.data || []).flatMap((row) => {
    const student = studentMap.get(text(row.student_id));
    const branchId = text(student?.branch_id);
    if (!studentInScope(branchId, input.campus)) return [];
    const mapped: RewardRedemptionRow = {
      id: text(row.id),
      student_id: text(row.student_id),
      student_name: text(student?.name) || text(row.student_id),
      grade: text(student?.grade),
      branch_id: branchId,
      item_name_snapshot: text(row.item_name_snapshot),
      item_code_snapshot: text(row.item_code_snapshot) || itemCodeMap.get(text(row.reward_item_id)) || '',
      cost_points_snapshot: Number(row.cost_points_snapshot || 0),
      target_month: text(row.target_month),
      status: text(row.status),
      status_label: rewardStatusLabel(row.status),
      student_note: text(row.student_note),
      teacher_note: text(row.teacher_note),
      requested_at: text(row.requested_at),
    };
    if (needle && !mapped.student_id.toLowerCase().includes(needle) && !mapped.student_name.toLowerCase().includes(needle)) {
      return [];
    }
    return [mapped];
  });

  return { month, rows, error: null, statusCode: 200 };
}

export function summarizeRedemptions(rows: RewardRedemptionRow[]) {
  return {
    count: rows.length,
    total_points: rows.reduce((sum, row) => sum + row.cost_points_snapshot, 0),
    requested: rows.filter((row) => row.status === 'requested').length,
    ordered: rows.filter((row) => row.status === 'ordered').length,
    delivered: rows.filter((row) => row.status === 'delivered').length,
  };
}
