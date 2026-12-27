import { NextResponse } from 'next/server';
import Papa from 'papaparse';
import { requireStaff, textValue } from '@/lib/adminVideoAuth';
import { courseCodeFromHeader, csvResponse, ENROLLMENT_RESERVED_HEADERS, enrollmentHeader, gradesMatch } from '@/lib/videoCsv';

export const runtime = 'nodejs';

type PreviewChange = { studentId: string; courseCode: string };
type PreviewError = { line: number; message: string };
type PlaylistRow = { id: string; course_code: string; title?: string | null; branch_id: string; grade?: string | null; sort_order?: number };
type StudentRow = { id: string; name?: string | null; branch_id: string; grade?: string | null };
type EnrollmentRow = { id?: string; student_id: string; playlist_id: string };

const RESERVED = new Set<string>(ENROLLMENT_RESERVED_HEADERS);

function cellEnrolled(value: unknown): boolean {
  return textValue(value) !== '';
}

function headerCourseColumns(headers: string[]) {
  return headers
    .filter((field) => !RESERVED.has(field))
    .map((header) => ({ header, courseCode: courseCodeFromHeader(header) }))
    .filter((item) => item.courseCode);
}

async function planEnrollment(auth: { admin: { from: (table: string) => any }; role: 'admin' | 'teacher'; branchId: string }, csv: string) {
  const parsed = Papa.parse<Record<string, string>>(csv.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
  const headers = (parsed.meta.fields || []).map((field) => textValue(field).replace(/^\uFEFF/, '')).filter(Boolean);
  const courseColumns = headerCourseColumns(headers);
  const courseCodes = courseColumns.map((item) => item.courseCode);
  const errors: PreviewError[] = [];
  const warnings: PreviewError[] = [];
  if (!headers.includes('student_id')) errors.push({ line: 1, message: 'student_id 列がありません。' });
  if (courseCodes.length === 0) errors.push({ line: 1, message: '講座コードの列がありません。' });
  const seenCodes = new Set<string>();
  courseCodes.forEach((code) => {
    if (seenCodes.has(code)) errors.push({ line: 1, message: `講座コード「${code}」の列が重複しています。` });
    seenCodes.add(code);
  });

  const playlists = courseCodes.length
    ? await auth.admin.from('video_playlists').select('id,course_code,title,branch_id').in('course_code', courseCodes)
    : { data: [] as PlaylistRow[], error: null };
  if (playlists.error) return { error: NextResponse.json({ error: playlists.error.message }, { status: 500 }) };
  const playlistRows = (playlists.data || []) as PlaylistRow[];
  const playlistByCode = new Map<string, PlaylistRow>();
  playlistRows.forEach((item) => playlistByCode.set(item.course_code, item));
  courseCodes.forEach((code) => {
    if (!playlistByCode.get(code)) errors.push({ line: 1, message: `講座コード「${code}」は存在しません。` });
  });

  const studentIds = Array.from(new Set(parsed.data.map((row) => textValue(row.student_id)).filter(Boolean)));
  const students = studentIds.length
    ? await auth.admin.from('students').select('id,branch_id').in('id', studentIds)
    : { data: [] as StudentRow[], error: null };
  if (students.error) return { error: NextResponse.json({ error: students.error.message }, { status: 500 }) };
  const studentById = new Map<string, StudentRow>();
  ((students.data || []) as StudentRow[]).forEach((item) => studentById.set(item.id, item));

  const playlistIds = playlistRows.map((item) => item.id);
  const current = studentIds.length && playlistIds.length
    ? await auth.admin.from('video_playlist_enrollments').select('id,playlist_id,student_id').in('student_id', studentIds).in('playlist_id', playlistIds)
    : { data: [] as EnrollmentRow[], error: null };
  if (current.error) return { error: NextResponse.json({ error: current.error.message }, { status: 500 }) };
  const enrolled = new Set(((current.data || []) as EnrollmentRow[]).map((item) => `${item.student_id}:${item.playlist_id}`));

  const adds: PreviewChange[] = [];
  const removes: PreviewChange[] = [];
  const seen = new Set<string>();
  parsed.data.forEach((row, index) => {
    const line = index + 2;
    const studentId = textValue(row.student_id);
    if (!studentId) return;
    if (seen.has(studentId)) {
      errors.push({ line, message: `生徒ID「${studentId}」が重複しています。` });
      return;
    }
    seen.add(studentId);
    const student = studentById.get(studentId);
    if (!student) {
      errors.push({ line, message: `生徒ID「${studentId}」が見つかりません。` });
      return;
    }
    if (auth.role === 'teacher' && student.branch_id !== auth.branchId) {
      warnings.push({ line, message: `生徒「${studentId}」は自校舎ではないためスキップします。` });
      return;
    }
    courseColumns.forEach((column) => {
      const playlist = playlistByCode.get(column.courseCode);
      if (!playlist) return;
      const key = `${studentId}:${playlist.id}`;
      const wanted = cellEnrolled(row[column.header]);
      const has = enrolled.has(key);
      if (wanted && !has) adds.push({ studentId, courseCode: column.courseCode });
      if (!wanted && has) removes.push({ studentId, courseCode: column.courseCode });
    });
  });
  return { adds, removes, errors, warnings, playlistByCode };
}

export async function GET(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  const url = new URL(request.url);
  const branchId = auth.role === 'teacher' ? auth.branchId : textValue(url.searchParams.get('branch_id'));
  const grade = textValue(url.searchParams.get('grade'));
  const term = textValue(url.searchParams.get('term'));
  const scope = textValue(url.searchParams.get('scope')) === 'grade' ? 'grade' : 'branch';
  if (!branchId || !grade || !term) return NextResponse.json({ error: '校舎、学年、区分を指定してください。' }, { status: 400 });
  if (auth.role === 'teacher' && !auth.branchId) return NextResponse.json({ error: '担当校舎が未設定です。' }, { status: 403 });

  const students = await auth.admin.from('students').select('id,name,branch_id,grade').eq('branch_id', branchId).order('id');
  let playlistQuery = auth.admin.from('video_playlists').select('id,course_code,title,branch_id,grade,sort_order').eq('term', term).order('sort_order');
  if (scope === 'branch') playlistQuery = playlistQuery.eq('branch_id', branchId);
  const playlists = await playlistQuery;
  if (students.error || playlists.error) return NextResponse.json({ error: students.error?.message || playlists.error?.message }, { status: 500 });
  const branchStudents = (students.data || []) as StudentRow[];
  const studentRows = branchStudents.filter((student) => gradesMatch(textValue(student.grade), grade));
  const playlistRows = ((playlists.data || []) as PlaylistRow[]).filter((playlist) => gradesMatch(textValue(playlist.grade), grade));
  if (studentRows.length === 0) {
    const grades = Array.from(new Set(branchStudents.map((student) => textValue(student.grade)).filter(Boolean)));
    const hint = branchStudents.length === 0
      ? `校舎「${branchId}」の生徒は0件です。`
      : `校舎「${branchId}」に学年「${grade}」の生徒は0件です。この校舎の学年表記は ${grades.join('、')} です。`;
    return NextResponse.json({ error: hint }, { status: 404 });
  }
  const playlistIds = playlistRows.map((item) => item.id);
  const studentIds = studentRows.map((item) => item.id);
  const enrolled = playlistIds.length && studentIds.length
    ? await auth.admin.from('video_playlist_enrollments').select('student_id,playlist_id').in('playlist_id', playlistIds).in('student_id', studentIds)
    : { data: [] as EnrollmentRow[], error: null };
  if (enrolled.error) return NextResponse.json({ error: enrolled.error.message }, { status: 500 });
  const marks = new Set(((enrolled.data || []) as EnrollmentRow[]).map((item) => `${item.student_id}:${item.playlist_id}`));
  const headers = ['student_id', 'name', 'branch_id', ...playlistRows.map((item) => enrollmentHeader(item.course_code, textValue(item.title) || item.course_code, scope === 'grade' ? item.branch_id : undefined))];
  const rows = [headers, ...studentRows.map((student) => [
    student.id,
    student.name || '',
    student.branch_id || '',
    ...playlistRows.map((playlist) => (marks.has(`${student.id}:${playlist.id}`) ? '1' : '')),
  ])];
  return csvResponse(scope === 'grade' ? 'video_enrollments_grade.csv' : 'video_enrollments.csv', rows);
}

export async function POST(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  if (auth.role === 'teacher' && !auth.branchId) return NextResponse.json({ error: '担当校舎が未設定です。' }, { status: 403 });
  let body: { csv?: unknown; apply?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'CSVを読み取れませんでした。' }, { status: 400 });
  }
  const planned = await planEnrollment(auth, textValue(body.csv));
  if ('error' in planned && planned.error) return planned.error;
  if (!('adds' in planned)) return NextResponse.json({ error: '差分を計算できませんでした。' }, { status: 500 });
  if (body.apply !== true) {
    return NextResponse.json({ adds: planned.adds, removes: planned.removes, errors: planned.errors, warnings: planned.warnings });
  }
  if (planned.errors.length > 0) return NextResponse.json({ error: 'エラー行があるため反映できません。', errors: planned.errors, warnings: planned.warnings }, { status: 400 });

  for (let index = 0; index < planned.adds.length; index += 1) {
    const change = planned.adds[index];
    const playlist = planned.playlistByCode.get(change.courseCode);
    if (!playlist) continue;
    const inserted = await auth.admin.from('video_playlist_enrollments').insert({ playlist_id: playlist.id, student_id: change.studentId });
    if (inserted.error && inserted.error.code !== '23505') {
      return NextResponse.json({ error: inserted.error.message }, { status: 500 });
    }
  }
  for (let index = 0; index < planned.removes.length; index += 1) {
    const change = planned.removes[index];
    const playlist = planned.playlistByCode.get(change.courseCode);
    if (!playlist) continue;
    const removed = await auth.admin.from('video_playlist_enrollments').delete().eq('playlist_id', playlist.id).eq('student_id', change.studentId);
    if (removed.error) return NextResponse.json({ error: removed.error.message }, { status: 500 });
  }
  return NextResponse.json({ added: planned.adds.length, removed: planned.removes.length, errors: [], warnings: planned.warnings });
}
