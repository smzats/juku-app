import { NextResponse } from 'next/server';
import { requireStaff, textValue } from '@/lib/adminVideoAuth';
import { buildGradeOptions, gradesMatch, resolveGradeOption } from '@/lib/videoCsv';

export const runtime = 'nodejs';

const TERMS = new Set(['regular', 'spring', 'summer', 'winter', 'special']);

function playlistPayload(body: Record<string, unknown>, partial: boolean) {
  const courseCode = textValue(body.course_code);
  const title = textValue(body.title);
  const fiscalYear = Number(body.fiscal_year);
  const term = textValue(body.term) || 'regular';
  const branchId = textValue(body.branch_id);
  const grade = textValue(body.grade);
  const sortOrder = body.sort_order == null || body.sort_order === '' ? 0 : Number(body.sort_order);
  const isActive = body.is_active === false || body.is_active === 'false' || body.is_active === 0 || body.is_active === '0'
    ? false
    : body.is_active === true || body.is_active === 'true' || body.is_active === 1 || body.is_active === '1' || !partial
      ? true
      : null;
  if (!partial || body.course_code != null) {
    if (!courseCode) return { error: '講座コードを入力してください。' };
  }
  if (!partial || body.title != null) {
    if (!title) return { error: '講座名を入力してください。' };
  }
  if (!partial || body.fiscal_year != null) {
    if (!Number.isInteger(fiscalYear) || fiscalYear < 2000 || fiscalYear > 2100) return { error: '年度を正しく入力してください。' };
  }
  if (!partial || body.term != null) {
    if (!TERMS.has(term)) return { error: '区分を選択してください。' };
  }
  if (!partial || body.branch_id != null) {
    if (!branchId) return { error: '校舎を選択してください。' };
  }
  if (!partial || body.grade != null) {
    if (!grade) return { error: '学年を入力してください。' };
  }
  if ((!partial || body.sort_order != null) && !Number.isInteger(sortOrder)) return { error: '表示順は整数で入力してください。' };
  if (partial && body.is_active != null && isActive == null) return { error: '公開状態を正しく指定してください。' };
  return {
    row: {
      ...(courseCode ? { course_code: courseCode } : {}),
      ...(title ? { title } : {}),
      ...(Number.isInteger(fiscalYear) ? { fiscal_year: fiscalYear } : {}),
      ...(TERMS.has(term) ? { term } : {}),
      ...(branchId ? { branch_id: branchId } : {}),
      ...(grade ? { grade } : {}),
      ...(!partial || body.sort_order != null ? { sort_order: sortOrder } : {}),
      ...(isActive != null ? { is_active: isActive } : {}),
    },
  };
}

export async function GET(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  const url = new URL(request.url);
  let query = auth.admin.from('video_playlists').select('*').order('fiscal_year', { ascending: false }).order('sort_order', { ascending: true }).order('title', { ascending: true });
  const fiscalYear = textValue(url.searchParams.get('fiscal_year'));
  const term = textValue(url.searchParams.get('term'));
  const branchId = textValue(url.searchParams.get('branch_id'));
  const grade = textValue(url.searchParams.get('grade'));
  const active = textValue(url.searchParams.get('is_active'));
  if (fiscalYear) query = query.eq('fiscal_year', Number(fiscalYear));
  if (term) query = query.eq('term', term);
  if (branchId) query = query.eq('branch_id', branchId);
  if (active === 'true' || active === 'false') query = query.eq('is_active', active === 'true');
  const result = await query;
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
  const playlists = ((result.data || []) as { grade?: string | null }[]).filter((playlist) => !grade || gradesMatch(textValue(playlist.grade), grade));
  return NextResponse.json({ playlists });
}

async function canonicalGrade(admin: { from: (table: string) => any }, grade: string) {
  const students = await admin.from('students').select('grade');
  const playlists = await admin.from('video_playlists').select('grade');
  if (students.error || playlists.error) return { error: students.error?.message || playlists.error?.message || '学年を確認できませんでした。' };
  const options = buildGradeOptions(
    ((students.data || []) as { grade?: string | null }[]).map((row) => textValue(row.grade)),
    ((playlists.data || []) as { grade?: string | null }[]).map((row) => textValue(row.grade)),
  );
  const resolved = resolveGradeOption(grade, options);
  if (!resolved) return { error: '学年は一覧から選択してください。' };
  return { grade: resolved };
}

export async function POST(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  if (textValue(body.intent) === 'bulk_deactivate') {
    const fiscalYear = Number(body.fiscal_year);
    const term = textValue(body.term);
    if (!Number.isInteger(fiscalYear) || !TERMS.has(term)) {
      return NextResponse.json({ error: '一括非公開には年度と区分が必要です。' }, { status: 400 });
    }
    const updated = await auth.admin
      .from('video_playlists')
      .update({ is_active: false })
      .eq('fiscal_year', fiscalYear)
      .eq('term', term)
      .eq('is_active', true)
      .select('id');
    if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });
    return NextResponse.json({ updated: updated.data?.length || 0 });
  }

  const parsed = playlistPayload(body, false);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const grade = await canonicalGrade(auth.admin, textValue(parsed.row.grade));
  if ('error' in grade) return NextResponse.json({ error: grade.error }, { status: 400 });
  parsed.row.grade = grade.grade;
  const inserted = await auth.admin.from('video_playlists').insert(parsed.row).select('*').limit(1);
  if (inserted.error) {
    const duplicate = inserted.error.code === '23505' || /duplicate|unique/i.test(inserted.error.message);
    return NextResponse.json({ error: duplicate ? 'その講座コードはすでに使われています。' : inserted.error.message }, { status: duplicate ? 409 : 500 });
  }
  return NextResponse.json({ playlist: inserted.data?.[0] || null });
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
  const id = textValue(body.id);
  if (!id) return NextResponse.json({ error: '講座が指定されていません。' }, { status: 400 });
  const parsed = playlistPayload(body, true);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (parsed.row.grade) {
    const grade = await canonicalGrade(auth.admin, textValue(parsed.row.grade));
    if ('error' in grade) return NextResponse.json({ error: grade.error }, { status: 400 });
    parsed.row.grade = grade.grade;
  }
  const updated = await auth.admin.from('video_playlists').update(parsed.row).eq('id', id).select('*').limit(1);
  if (updated.error) {
    const duplicate = updated.error.code === '23505' || /duplicate|unique/i.test(updated.error.message);
    return NextResponse.json({ error: duplicate ? 'その講座コードはすでに使われています。' : updated.error.message }, { status: duplicate ? 409 : 500 });
  }
  if (!updated.data?.[0]) return NextResponse.json({ error: '講座が見つかりません。' }, { status: 404 });
  return NextResponse.json({ playlist: updated.data[0] });
}
