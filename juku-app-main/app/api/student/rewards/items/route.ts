import { NextResponse } from 'next/server';
import { requireStudent } from '@/lib/adminVideoAuth';
import { getPointBalance, loadAttendanceStudent } from '@/lib/attendancePoints';
import { rewardExtrasMissing, rewardSchemaMissing } from '@/lib/rewardLogic';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireStudent(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadAttendanceStudent(auth.admin, auth.studentId);
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.httpStatus });
  if (loaded.student.is_pending_delete) {
    return NextResponse.json({ error: 'このアカウントでは商品交換できません。' }, { status: 403 });
  }

  let items = await auth.admin
    .from('reward_items')
    .select('id,name,description,cost_points,display_order,is_open,stock_note,item_code,image_url')
    .eq('is_open', true)
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });
  if (items.error && rewardExtrasMissing(items.error.message)) {
    items = await auth.admin
      .from('reward_items')
      .select('id,name,description,cost_points,display_order,is_open,stock_note')
      .eq('is_open', true)
      .order('display_order', { ascending: true })
      .order('name', { ascending: true });
  }
  if (items.error) {
    return NextResponse.json({
      error: rewardSchemaMissing(items.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : items.error.message,
    }, { status: rewardSchemaMissing(items.error.message) ? 503 : 500 });
  }

  const balance = await getPointBalance(auth.admin, loaded.student.id);
  if ('error' in balance) {
    return NextResponse.json({
      error: rewardSchemaMissing(balance.error) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : balance.error,
    }, { status: rewardSchemaMissing(balance.error) ? 503 : 500 });
  }

  return NextResponse.json({
    point_balance: balance.balance,
    items: (items.data || []).map((row) => ({
      id: text(row.id),
      name: text(row.name),
      description: text(row.description),
      cost_points: Number(row.cost_points || 0),
      display_order: Number(row.display_order || 0),
      stock_note: text(row.stock_note),
      item_code: text(row.item_code),
      image_url: text(row.image_url),
    })),
  });
}
