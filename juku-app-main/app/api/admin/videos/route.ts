import { NextResponse } from 'next/server';
import { requireStaff, textValue } from '@/lib/adminVideoAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  const playlistId = textValue(new URL(request.url).searchParams.get('playlist_id'));
  if (!playlistId) return NextResponse.json({ error: '講座が指定されていません。' }, { status: 400 });
  const result = await auth.admin
    .from('videos')
    .select('*')
    .eq('playlist_id', playlistId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
  return NextResponse.json({ videos: result.data || [] });
}

export async function POST(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  let body: { playlist_id?: unknown; items?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const playlistId = textValue(body.playlist_id);
  const items = Array.isArray(body.items) ? body.items : [];
  if (!playlistId || items.length === 0) return NextResponse.json({ error: '登録する動画がありません。' }, { status: 400 });

  const existing = await auth.admin.from('videos').select('vimeo_id,sort_order').eq('playlist_id', playlistId);
  if (existing.error) return NextResponse.json({ error: existing.error.message }, { status: 500 });
  const known = new Set((existing.data || []).map((row) => textValue(row.vimeo_id)));
  let nextOrder = (existing.data || []).reduce((max, row) => Math.max(max, Number(row.sort_order) || 0), 0);
  const rows = [];
  const skipped: string[] = [];
  for (const item of items) {
    const record = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    const vimeoId = textValue(record.vimeo_id);
    const title = textValue(record.title);
    const vimeoUrl = textValue(record.vimeo_url) || (vimeoId ? `https://vimeo.com/${vimeoId}` : '');
    if (!vimeoId || !title) {
      skipped.push(vimeoId || textValue(record.input) || '不明な動画');
      continue;
    }
    if (known.has(vimeoId)) {
      skipped.push(`${vimeoId}（登録済み）`);
      continue;
    }
    known.add(vimeoId);
    nextOrder += 1;
    rows.push({
      playlist_id: playlistId,
      vimeo_id: vimeoId,
      vimeo_url: vimeoUrl,
      title,
      thumbnail_url: textValue(record.thumbnail_url) || null,
      sort_order: nextOrder,
      memo: textValue(record.memo) || null,
    });
  }
  if (rows.length === 0) {
    return NextResponse.json({ error: `登録できる動画がありません。${skipped.join('、')}` }, { status: 400 });
  }
  const inserted = await auth.admin.from('videos').insert(rows).select('*');
  if (inserted.error) return NextResponse.json({ error: inserted.error.message }, { status: 500 });
  return NextResponse.json({ videos: inserted.data || [], skipped });
}

export async function PATCH(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  if (textValue(body.intent) === 'reorder') {
    const playlistId = textValue(body.playlist_id);
    const orderedIds = Array.isArray(body.ordered_ids) ? body.ordered_ids.map((id) => textValue(id)).filter(Boolean) : [];
    if (!playlistId || orderedIds.length === 0) return NextResponse.json({ error: '並び順が指定されていません。' }, { status: 400 });
    for (let index = 0; index < orderedIds.length; index += 1) {
      const updated = await auth.admin.from('videos').update({ sort_order: index + 1 }).eq('id', orderedIds[index]).eq('playlist_id', playlistId);
      if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  const id = textValue(body.id);
  const title = textValue(body.title);
  if (!id) return NextResponse.json({ error: '動画が指定されていません。' }, { status: 400 });
  if (!title) return NextResponse.json({ error: 'タイトルを入力してください。' }, { status: 400 });
  const updated = await auth.admin.from('videos').update({
    title,
    memo: textValue(body.memo) || null,
  }).eq('id', id).select('*').limit(1);
  if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
  if (!updated.data?.[0]) return NextResponse.json({ error: '動画が見つかりません。' }, { status: 404 });
  return NextResponse.json({ video: updated.data[0] });
}

export async function DELETE(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  const id = textValue(new URL(request.url).searchParams.get('id'));
  if (!id) return NextResponse.json({ error: '動画が指定されていません。' }, { status: 400 });
  const removed = await auth.admin.from('videos').delete().eq('id', id);
  if (removed.error) return NextResponse.json({ error: removed.error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
