import { NextResponse } from 'next/server';
import { isLineStatus } from '@/lib/lineContactMeta';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { isUuid, loadContactForStaff, schemaError } from '@/lib/lineStaffContacts';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

async function updateStatuses(request: Request) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  let body: { ids?: unknown; status?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const status = text(body.status);
  if (!isLineStatus(status)) return NextResponse.json({ error: 'ステータスを確認してください。' }, { status: 400 });
  const ids = Array.isArray(body.ids) ? body.ids.map((item) => text(item)).filter(Boolean) : [];
  const uniqueIds: string[] = [];
  for (const id of ids) {
    if (!isUuid(id) || uniqueIds.includes(id)) continue;
    uniqueIds.push(id);
  }
  if (uniqueIds.length === 0) return NextResponse.json({ error: '対象の友だちを選んでください。' }, { status: 400 });

  for (const id of uniqueIds) {
    const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, id);
    if ('error' in loaded) {
      return NextResponse.json({
        error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
      }, { status: loaded.status });
    }
  }

  const updated = await auth.admin.from('line_contacts').update({ status }).in('id', uniqueIds);
  if (updated.error) {
    return NextResponse.json({
      error: schemaError(updated.error.message) ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : updated.error.message,
    }, { status: schemaError(updated.error.message) ? 503 : 500 });
  }
  return NextResponse.json({ ok: true, updated: uniqueIds.length, status });
}

export async function POST(request: Request) {
  return updateStatuses(request);
}

export async function PATCH(request: Request) {
  return updateStatuses(request);
}
