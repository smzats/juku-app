import { NextResponse } from 'next/server';
import { requireGuardianStudent } from '@/lib/guardianAuth';
import { listStudentPlans } from '@/lib/examPlans';

export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: { studentId: string } }) {
  const auth = await requireGuardianStudent(request, context.params.studentId);
  if ('error' in auth) return auth.error;
  const listed = await listStudentPlans(auth.admin, auth.student.id);
  if (listed.error) return NextResponse.json({ error: listed.error }, { status: 500 });
  return NextResponse.json({
    student_id: auth.student.id,
    plans: listed.plans.map((plan) => ({
      ...plan,
      student_memo: '',
      teacher_memo: '',
    })),
  });
}
