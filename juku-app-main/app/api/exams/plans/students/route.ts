import { NextResponse } from 'next/server';
import { requireExamViewer } from '@/lib/examAuth';
import { listCampusOptions, loadStaffCampus } from '@/lib/examPlanCsv';
import { listPlanStudentSummaries } from '@/lib/examPlans';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireExamViewer(request);
  if ('error' in auth) return auth.error;
  if (auth.role === 'student') {
    return NextResponse.json({ error: '生徒アカウントでは他の生徒の受験プランを閲覧できません。' }, { status: 403 });
  }

  const listed = await listPlanStudentSummaries(auth.admin);
  if (listed.error) return NextResponse.json({ error: listed.error }, { status: 500 });

  const campuses = await listCampusOptions(auth.admin);
  if (campuses.error) return NextResponse.json({ error: campuses.error }, { status: 500 });

  let viewerCampus = '';
  if (auth.role === 'teacher') {
    const staff = await loadStaffCampus(auth.admin, auth.callerId);
    if (staff.error) return NextResponse.json({ error: staff.error }, { status: 500 });
    viewerCampus = staff.campus;
  }

  return NextResponse.json({
    students: listed.students,
    role: auth.role,
    viewer_campus: viewerCampus,
    campuses: campuses.campuses,
  });
}
