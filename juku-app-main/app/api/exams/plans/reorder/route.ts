import { NextResponse } from 'next/server';
import { listStudentPlans, readRequestedStudentId, reorderStudentPlans, resolvePlanStudentId } from '@/lib/examPlans';

export const runtime = 'nodejs';

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const access = await resolvePlanStudentId(request, readRequestedStudentId(request, body));
  if ('error' in access) return access.error;

  const reordered = await reorderStudentPlans(access.admin, access.studentId, body.orderedIds);
  if (reordered.error) {
    return NextResponse.json({ error: reordered.error }, { status: reordered.status });
  }

  const listed = await listStudentPlans(access.admin, access.studentId);
  if (listed.error) return NextResponse.json({ error: listed.error }, { status: 500 });
  return NextResponse.json({ plans: listed.plans });
}
