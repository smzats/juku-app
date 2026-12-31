import { NextResponse } from 'next/server';
import { requireExamViewer } from '@/lib/examAuth';
import { buildExamPlanCsv, loadStaffCampus } from '@/lib/examPlanCsv';
import { text } from '@/lib/examPlans';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireExamViewer(request);
  if ('error' in auth) return auth.error;
  if (auth.role === 'student') {
    return NextResponse.json({ error: '生徒アカウントでは受験・合否CSVを出力できません。' }, { status: 403 });
  }

  const url = new URL(request.url);
  const requestedCampus = text(url.searchParams.get('campus') || url.searchParams.get('branch_id'));
  const includeEmpty = url.searchParams.get('includeEmpty') === '1';

  let campus = '';
  if (auth.role === 'teacher') {
    const staff = await loadStaffCampus(auth.admin, auth.callerId);
    if (staff.error) return NextResponse.json({ error: staff.error }, { status: 500 });
    if (!staff.campus) {
      return NextResponse.json({ error: '担当校舎が設定されていないため出力できません。' }, { status: 403 });
    }
    campus = staff.campus;
  } else if (requestedCampus && requestedCampus !== 'ALL' && requestedCampus !== '全校舎') {
    campus = requestedCampus;
  }

  const built = await buildExamPlanCsv(auth.admin, campus, includeEmpty);
  if (built.error) return NextResponse.json({ error: built.error }, { status: 500 });

  return new NextResponse(built.csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="ylog_exam_results.csv"; filename*=UTF-8''${encodeURIComponent(built.filename)}`,
      'X-Exam-Csv-Rows': String(built.rowCount),
    },
  });
}
