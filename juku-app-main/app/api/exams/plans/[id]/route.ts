import { NextResponse } from 'next/server';
import {
  listStudentPlans,
  loadOwnedPlan,
  moveStudentPlanPriority,
  parsePlanPatch,
  resequenceStudentPlanPriorities,
  readRequestedStudentId,
  resolvePlanStudentId,
  schemaHint,
  text,
} from '@/lib/examPlans';

export const runtime = 'nodejs';

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const access = await resolvePlanStudentId(request, readRequestedStudentId(request, body));
  if ('error' in access) return access.error;

  const owned = await loadOwnedPlan(access.admin, access.studentId, text(context.params.id));
  if (owned.error || !owned.plan) {
    return NextResponse.json({ error: owned.error || '受験プランが見つかりません。' }, { status: owned.status });
  }

  const parsed = parsePlanPatch(body);
  if (parsed.error) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const nextPriority = typeof parsed.patch.priority === 'number' ? parsed.patch.priority : null;
  const fieldPatch = { ...parsed.patch };
  delete fieldPatch.priority;

  if (Object.keys(fieldPatch).some((key) => key !== 'updated_at') || nextPriority == null) {
    const updated = await access.admin
      .from('student_exam_plans')
      .update(nextPriority == null ? parsed.patch : fieldPatch)
      .eq('id', owned.plan.id)
      .eq('student_id', access.studentId);
    if (updated.error) return NextResponse.json({ error: schemaHint(updated.error.message) }, { status: 500 });
  }

  if (nextPriority != null) {
    const moved = await moveStudentPlanPriority(access.admin, access.studentId, owned.plan.id, nextPriority);
    if (moved.error) return NextResponse.json({ error: moved.error }, { status: moved.status });
  }

  const listed = await listStudentPlans(access.admin, access.studentId);
  if (listed.error) return NextResponse.json({ error: listed.error }, { status: 500 });
  const plan = listed.plans.find((item) => item.id === owned.plan?.id) || null;
  return NextResponse.json({ plan, plans: listed.plans });
}

export async function DELETE(request: Request, context: { params: { id: string } }) {
  const access = await resolvePlanStudentId(request, readRequestedStudentId(request));
  if ('error' in access) return access.error;

  const owned = await loadOwnedPlan(access.admin, access.studentId, text(context.params.id));
  if (owned.error || !owned.plan) {
    return NextResponse.json({ error: owned.error || '受験プランが見つかりません。' }, { status: owned.status });
  }

  const removed = await access.admin
    .from('student_exam_plans')
    .delete()
    .eq('id', owned.plan.id)
    .eq('student_id', access.studentId);
  if (removed.error) return NextResponse.json({ error: schemaHint(removed.error.message) }, { status: 500 });

  const sequenced = await resequenceStudentPlanPriorities(access.admin, access.studentId);
  if (sequenced.error) return NextResponse.json({ error: sequenced.error }, { status: 500 });
  const listed = await listStudentPlans(access.admin, access.studentId);
  if (listed.error) return NextResponse.json({ error: listed.error }, { status: 500 });
  return NextResponse.json({ ok: true, id: owned.plan.id, plans: listed.plans });
}
