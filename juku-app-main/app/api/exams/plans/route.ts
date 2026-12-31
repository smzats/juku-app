import { NextResponse } from 'next/server';
import { requireExamViewer } from '@/lib/examAuth';
import { insertStudentPlan, listStudentPlans, resolvePlanStudentId, text } from '@/lib/examPlans';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const requestedStudentId = text(url.searchParams.get('student_id'));
  const auth = await requireExamViewer(request);
  if ('error' in auth) return auth.error;

  if (auth.role !== 'student' && !requestedStudentId) {
    return NextResponse.json({ student_id: null, plans: [], exam_ids: [], role: auth.role });
  }

  const access = await resolvePlanStudentId(request, requestedStudentId);
  if ('error' in access) return access.error;

  const listed = await listStudentPlans(access.admin, access.studentId);
  if (listed.error) return NextResponse.json({ error: listed.error }, { status: 500 });
  return NextResponse.json({
    student_id: access.studentId,
    plans: listed.plans,
    exam_ids: listed.plans.map((plan) => plan.exam_id),
    role: access.role,
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const access = await resolvePlanStudentId(request, text(body.student_id));
  if ('error' in access) return access.error;

  const inserted = await insertStudentPlan(access.admin, access.studentId, text(body.exam_id));
  if (inserted.error || !inserted.plan) {
    return NextResponse.json({ error: inserted.error || '受験プランを追加できませんでした。' }, { status: inserted.status });
  }
  return NextResponse.json({ plan: inserted.plan });
}
