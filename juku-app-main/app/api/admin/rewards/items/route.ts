import { NextResponse } from 'next/server';
import { requireAttendanceStaff } from '@/lib/attendanceStaff';
import {
  duplicateItemCodeError,
  normalizeImageUrl,
  normalizeItemCode,
  rewardExtrasMissing,
  rewardSchemaMissing,
} from '@/lib/rewardLogic';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function asItem(row: Record<string, unknown>) {
  return {
    id: text(row.id),
    name: text(row.name),
    description: text(row.description),
    cost_points: Number(row.cost_points || 0),
    display_order: Number(row.display_order || 0),
    is_open: row.is_open === true,
    stock_note: text(row.stock_note),
    item_code: text(row.item_code),
    image_url: text(row.image_url),
  };
}

const ITEM_SELECT = 'id,name,description,cost_points,display_order,is_open,stock_note,item_code,image_url';
const ITEM_SELECT_BASE = 'id,name,description,cost_points,display_order,is_open,stock_note';

export async function GET(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  let listed = await auth.admin
    .from('reward_items')
    .select(ITEM_SELECT)
    .order('display_order', { ascending: true })
    .order('name', { ascending: true });
  if (listed.error && rewardExtrasMissing(listed.error.message)) {
    listed = await auth.admin
      .from('reward_items')
      .select(ITEM_SELECT_BASE)
      .order('display_order', { ascending: true })
      .order('name', { ascending: true });
  }
  if (listed.error) {
    return NextResponse.json({
      error: rewardSchemaMissing(listed.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : listed.error.message,
    }, { status: rewardSchemaMissing(listed.error.message) ? 503 : 500 });
  }
  return NextResponse.json({
    items: (listed.data || []).map((row) => asItem(row as Record<string, unknown>)),
    can_edit: auth.role === 'admin',
  });
}

export async function POST(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  if (auth.role !== 'admin') {
    return NextResponse.json({ error: '商品マスタの変更は管理者のみできます。' }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const name = text(body.name);
  const cost = Number(body.cost_points);
  if (!name) return NextResponse.json({ error: '商品名を入力してください。' }, { status: 400 });
  if (!Number.isInteger(cost) || cost <= 0) return NextResponse.json({ error: '必要ポイントは正の整数にしてください。' }, { status: 400 });
  const image = normalizeImageUrl(body.image_url);
  if (!image.ok) return NextResponse.json({ error: image.error }, { status: 400 });
  const itemCode = 'item_code' in body ? normalizeItemCode(body.item_code) : null;
  if (itemCode && itemCode.length > 32) return NextResponse.json({ error: '商品コードは32文字以内にしてください。' }, { status: 400 });

  const payload: Record<string, unknown> = {
    name,
    description: text(body.description) || null,
    cost_points: cost,
    display_order: Number.isInteger(Number(body.display_order)) ? Number(body.display_order) : 0,
    is_open: body.is_open !== false,
    stock_note: text(body.stock_note) || null,
    item_code: itemCode,
    image_url: image.url,
  };

  let inserted = await auth.admin.from('reward_items').insert(payload).select(ITEM_SELECT).limit(1);
  if (inserted.error && rewardExtrasMissing(inserted.error.message)) {
    return NextResponse.json({ error: '商品コード・写真用の列が未作成です。attendance_reward_extras.sql を確認して実行してください。' }, { status: 503 });
  }
  if (inserted.error) {
    if (duplicateItemCodeError(inserted.error.message, inserted.error.code)) {
      return NextResponse.json({ error: '同じ商品コードがすでに使われています。' }, { status: 409 });
    }
    return NextResponse.json({
      error: rewardSchemaMissing(inserted.error.message) ? '商品交換用テーブルが未作成です。SQLを実行してください。' : inserted.error.message,
    }, { status: rewardSchemaMissing(inserted.error.message) ? 503 : 500 });
  }
  return NextResponse.json({ item: asItem((inserted.data?.[0] || {}) as Record<string, unknown>) });
}
