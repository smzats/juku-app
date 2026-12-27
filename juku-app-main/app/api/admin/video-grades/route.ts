import { NextResponse } from 'next/server';
import { requireStaff, textValue } from '@/lib/adminVideoAuth';
import { buildGradeOptions } from '@/lib/videoCsv';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;
  const students = await auth.admin.from('students').select('grade');
  const playlists = await auth.admin.from('video_playlists').select('grade');
  if (students.error || playlists.error) {
    return NextResponse.json({ error: students.error?.message || playlists.error?.message }, { status: 500 });
  }
  const studentGrades = ((students.data || []) as { grade?: string | null }[]).map((row) => textValue(row.grade));
  const playlistGrades = ((playlists.data || []) as { grade?: string | null }[]).map((row) => textValue(row.grade));
  return NextResponse.json({ grades: buildGradeOptions(studentGrades, playlistGrades) });
}
