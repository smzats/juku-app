import { NextResponse } from 'next/server';
import { listGuardianStudents, requireGuardianSession } from '@/lib/guardianAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireGuardianSession(request);
  if ('error' in auth) return auth.error;
  const listed = await listGuardianStudents(auth.admin, auth.session.line_contact_id);
  if ('error' in listed) return NextResponse.json({ error: listed.error }, { status: 500 });
  return NextResponse.json({
    guardian_code: auth.session.guardian_code,
    students: listed.students,
  });
}
