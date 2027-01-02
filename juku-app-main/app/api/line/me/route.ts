import { NextResponse } from 'next/server';
import { verifyLiffIdToken } from '@/lib/lineMessaging';
import { lineService, listLinkedStudents, schemaMissing, unavailable } from '@/lib/lineContacts';
import { ensureGuardianAccountForLineUser } from '@/lib/guardianAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const ready = lineService();
  if (!ready) return unavailable();
  const header = request.headers.get('authorization') || '';
  const idToken = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  const verified = await verifyLiffIdToken(idToken);
  if ('error' in verified) return NextResponse.json({ error: verified.error }, { status: verified.status });

  const students = await listLinkedStudents(ready.admin, verified.lineUserId);
  if ('error' in students) {
    const status = schemaMissing(students.error) ? 503 : 500;
    return NextResponse.json({ error: status === 503 ? 'LINE連携のテーブルが未作成です。' : students.error }, { status });
  }
  let guardianCode = '';
  if (students.students.some((student) => student.relation_type === 'guardian')) {
    const ensured = await ensureGuardianAccountForLineUser(ready.admin, verified.lineUserId);
    if (!('error' in ensured)) guardianCode = ensured.account.guardian_code;
  }
  return NextResponse.json({
    students: students.students,
    guardian_code: guardianCode || undefined,
  });
}
