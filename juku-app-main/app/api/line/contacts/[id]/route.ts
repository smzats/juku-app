import { NextResponse } from 'next/server';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { loadContactForStaff } from '@/lib/lineStaffContacts';

export const runtime = 'nodejs';

const STATUS_VALUES = new Set(['', '外部', '体験', '塾生']);

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadContactForStaff(auth.admin, auth.role, auth.campus, text(params.id));
  if ('error' in loaded) {
    return NextResponse.json({
      error: loaded.status === 503 ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.status });
  }

  let body: { admin_label?: unknown; branch_hint?: unknown; status?: unknown; unread_count?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if (body.admin_label !== undefined) {
    const label = text(body.admin_label);
    if (label.length > 80) return NextResponse.json({ error: '管理メモは80文字以内にしてください。' }, { status: 400 });
    patch.admin_label = label || null;
  }
  if (body.status !== undefined) {
    const status = text(body.status);
    if (!STATUS_VALUES.has(status)) return NextResponse.json({ error: 'ステータスを確認してください。' }, { status: 400 });
    patch.status = status || null;
  }
  if (body.unread_count !== undefined) {
    if (Number(body.unread_count) !== 0) return NextResponse.json({ error: '未読数は0にだけ戻せます。' }, { status: 400 });
    patch.unread_count = 0;
  }
  if (body.branch_hint !== undefined) {
    if (loaded.contact.contact_type === 'linked') {
      return NextResponse.json({ error: '連携済の友だちは校舎分類を変更できません。' }, { status: 400 });
    }
    const hint = text(body.branch_hint);
    if (auth.role === 'teacher') {
      if (!loaded.contact.branch_hint) {
        return NextResponse.json({ error: '未分類の友だちは管理者のみ分類できます。' }, { status: 403 });
      }
      if (hint !== auth.campus) {
        return NextResponse.json({ error: '教師は自校舎以外へ分類できません。' }, { status: 403 });
      }
    }
    patch.branch_hint = hint || null;
  }

  if (Object.keys(patch).length === 0) return NextResponse.json({ error: '更新する項目がありません。' }, { status: 400 });
  const updated = await auth.admin.from('line_contacts').update(patch).eq('id', loaded.contact.id);
  if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
