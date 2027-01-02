import { NextResponse } from 'next/server';
import { requireAttendanceStaff } from '@/lib/attendanceStaff';
import { rewardSchemaMissing } from '@/lib/rewardLogic';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  if (auth.role !== 'admin') {
    return NextResponse.json({ error: '商品マスタの変更は管理者のみできます。' }, { status: 403 });
  }
  const id = text(context.params.id);
  if (!id) return NextResponse.json({ error: '商品が指定されていません。' }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if ('name' in body) {
    const name = text(body.name);
    if (!name) return NextResponse.json({ error: '商品名を入力してください。' }, { status: 400 });
    patch.name = name;
  }
  if ('description' in body) patch.description = text(body.description) || null;
  if ('cost_points' in body) {
    const cost = Number(body.cost_points);
    if (!Number.isInteger(cost) || cost <= 0) return NextResponse.json({ error: '必要ポイントは正の整数にしてください。' }, { status: 400 });
    patch.cost_points = cost;
  }
  if ('display_order' in body) {
    const order = Number(body.display_order);
    if (!Number.isInteger(order)) return NextResponse.json({ error: '表示順は整数にしてください。' }, { status: 400 });
    patch.display_order = order;
  }
  if ('is_open' in body) patch.is_open = body.is_open === true;
  if ('stock_note' in body) patch.stock_note = text(body.stock_note) || null;
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: '変更内容がありません。' }, { status: 400 });

  const updated = await auth.admin
    .from('reward_items')
    .update(patch)
    .eq('id', id)
    .select('id,name,description,cost_points,display_order,is_open,stock_note')
    .limit(1);
  if (updated.error) {
    return NextResponse.json({
      error: rewardSchemaMissing(updated.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : updated.error.message,
    }, { status: rewardSchemaMissing(updated.error.message) ? 503 : 500 });
  }
  if (!updated.data?.[0]?.id) return NextResponse.json({ error: '商品が見つかりません。' }, { status: 404 });
  const row = updated.data[0] as Record<string, unknown>;
  return NextResponse.json({
    item: {
      id: text(row.id),
      name: text(row.name),
      description: text(row.description),
      cost_points: Number(row.cost_points || 0),
      display_order: Number(row.display_order || 0),
      is_open: row.is_open === true,
      stock_note: text(row.stock_note),
    },
  });
}
