import { NextResponse } from 'next/server';
import Papa from 'papaparse';
import { requireStaff, textValue } from '@/lib/adminVideoAuth';
import { buildGradeOptions, csvResponse, resolveGradeOption, termFromInput, termLabel } from '@/lib/videoCsv';

export const runtime = 'nodejs';

const HEADERS = ['course_code', 'title', 'fiscal_year', 'term', 'branch_id', 'grade', 'sort_order', 'is_active'];

function activeFromInput(value: string): boolean | null {
  const text = value.trim().toLowerCase();
  if (['1', 'true', 'yes', '公開', '○', 'o'].includes(text)) return true;
  if (['0', 'false', 'no', '非公開', ''].includes(text)) return false;
  return null;
}

export async function GET(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  if (auth.role !== 'admin') return NextResponse.json({ error: '講座CSVは管理者だけが扱えます。' }, { status: 403 });
  const listed = await auth.admin.from('video_playlists').select('*').order('fiscal_year', { ascending: false }).order('sort_order', { ascending: true });
  if (listed.error) return NextResponse.json({ error: listed.error.message }, { status: 500 });
  const rows = [HEADERS, ...(listed.data || []).map((item) => [
    textValue(item.course_code),
    textValue(item.title),
    String(item.fiscal_year ?? ''),
    termLabel(textValue(item.term)),
    textValue(item.branch_id),
    textValue(item.grade),
    String(item.sort_order ?? 0),
    item.is_active === false ? '非公開' : '公開',
  ])];
  return csvResponse('video_playlists.csv', rows);
}

export async function POST(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  if (auth.role !== 'admin') return NextResponse.json({ error: '講座CSVは管理者だけが扱えます。' }, { status: 403 });
  let body: { csv?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'CSVを読み取れませんでした。' }, { status: 400 });
  }
  const parsed = Papa.parse<Record<string, string>>(textValue(body.csv).replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
  const students = await auth.admin.from('students').select('grade');
  const playlists = await auth.admin.from('video_playlists').select('grade');
  if (students.error || playlists.error) return NextResponse.json({ error: students.error?.message || playlists.error?.message }, { status: 500 });
  const gradeOptions = buildGradeOptions(
    ((students.data || []) as { grade?: string | null }[]).map((row) => textValue(row.grade)),
    ((playlists.data || []) as { grade?: string | null }[]).map((row) => textValue(row.grade)),
  );
  const errors: string[] = [];
  let created = 0;
  let updated = 0;
  for (let index = 0; index < parsed.data.length; index += 1) {
    const row = parsed.data[index];
    const line = index + 2;
    const courseCode = textValue(row.course_code);
    const title = textValue(row.title);
    const fiscalYear = Number(row.fiscal_year);
    const term = termFromInput(textValue(row.term));
    const branchId = textValue(row.branch_id);
    const grade = resolveGradeOption(textValue(row.grade), gradeOptions);
    const sortOrder = row.sort_order == null || textValue(row.sort_order) === '' ? 0 : Number(row.sort_order);
    const active = activeFromInput(textValue(row.is_active));
    if (!courseCode || !title || !branchId || !grade || !term || !Number.isInteger(fiscalYear) || active == null || !Number.isInteger(sortOrder)) {
      errors.push(`${line}行目: 講座コード、講座名、年度、区分、校舎、学年、表示順、公開状態を確認してください。`);
      continue;
    }
    const payload = { course_code: courseCode, title, fiscal_year: fiscalYear, term, branch_id: branchId, grade, sort_order: sortOrder, is_active: active };
    const existing = await auth.admin.from('video_playlists').select('id').eq('course_code', courseCode).limit(1);
    if (existing.error) {
      errors.push(`${line}行目: ${existing.error.message}`);
      continue;
    }
    const saved = existing.data?.[0]
      ? await auth.admin.from('video_playlists').update(payload).eq('id', existing.data[0].id)
      : await auth.admin.from('video_playlists').insert(payload);
    if (saved.error) {
      errors.push(`${line}行目: ${saved.error.message}`);
      continue;
    }
    if (existing.data?.[0]) updated += 1;
    else created += 1;
  }
  return NextResponse.json({ created, updated, errors });
}
