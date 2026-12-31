import { NextResponse } from 'next/server';
import { verifyLiffIdToken } from '@/lib/lineMessaging';
import { lineService, listLinkedStudents, schemaMissing, unavailable } from '@/lib/lineContacts';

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
  return NextResponse.json({ students: students.students });
}
