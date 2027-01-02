import { NextResponse } from 'next/server';
import { todayJst } from '@/lib/attendanceLogic';
import { getPointBalance, loadAttendanceStudent, schemaErrorMessage } from '@/lib/attendancePoints';
import { isIsoDate, normalizePointCategory, parsePointDelta } from '@/lib/attendanceLogic';
import { requireAttendanceStaff, studentInScope } from '@/lib/attendanceStaff';
import { kioskSchemaMissing } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const loaded = await loadAttendanceStudent(auth.admin, text(body.studentId || body.student_id));
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.httpStatus });
  if (loaded.student.is_pending_delete) return NextResponse.json({ error: '退塾予定の生徒には入力できません。' }, { status: 403 });
  if (!studentInScope(loaded.student.branch_id, auth.role === 'teacher' ? auth.campus : null)) {
    return NextResponse.json({ error: '担当校舎以外は操作できません。' }, { status: 403 });
  }

  const delta = parsePointDelta(body.delta);
  if (delta == null) return NextResponse.json({ error: 'ポイント増減は0以外の整数にしてください。' }, { status: 400 });
  const allowed = normalizePointCategory(body.category);
  if (!allowed) return NextResponse.json({ error: '種別が不正です。' }, { status: 400 });
  const title = text(body.title);
  if (!title) return NextResponse.json({ error: 'タイトルを入力してください。' }, { status: 400 });
  const dateJst = text(body.event_date_jst) || todayJst();
  if (!isIsoDate(dateJst)) return NextResponse.json({ error: '対象日は YYYY-MM-DD にしてください。' }, { status: 400 });
  const referenceKey = text(body.reference_key) || null;

  const inserted = await auth.admin.from('point_ledger').insert({
    student_id: loaded.student.id,
    delta,
    category: allowed,
    title,
    event_date_jst: dateJst,
    reference_key: referenceKey,
    created_by: auth.callerId,
    note: text(body.note) || null,
  });
  if (inserted.error) {
    if (inserted.error.code === '23505' || /duplicate|unique/i.test(inserted.error.message)) {
      return NextResponse.json({ error: '同じ重複防止キーがすでに登録されています。' }, { status: 409 });
    }
    return NextResponse.json({
      error: schemaErrorMessage(inserted.error.message),
    }, { status: kioskSchemaMissing(inserted.error.message) ? 503 : 500 });
  }

  const balance = await getPointBalance(auth.admin, loaded.student.id);
  return NextResponse.json({
    ok: true,
    student_id: loaded.student.id,
    point_balance: 'error' in balance ? null : balance.balance,
  });
}
