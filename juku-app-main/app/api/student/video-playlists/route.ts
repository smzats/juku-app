import { NextResponse } from 'next/server';
import { requireStudent, textValue } from '@/lib/adminVideoAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireStudent(request);
  if ('error' in auth) return auth.error;
  const enrolled = await auth.admin.from('video_playlist_enrollments').select('playlist_id,student_id').eq('student_id', auth.studentId);
  if (enrolled.error) return NextResponse.json({ error: enrolled.error.message }, { status: 500 });
  let enrollmentRows = (enrolled.data || []) as { playlist_id: string; student_id: string }[];
  if (enrollmentRows.length === 0) {
    const allEnrolled = await auth.admin.from('video_playlist_enrollments').select('playlist_id,student_id');
    if (allEnrolled.error) return NextResponse.json({ error: allEnrolled.error.message }, { status: 500 });
    enrollmentRows = ((allEnrolled.data || []) as { playlist_id: string; student_id: string }[])
      .filter((item) => textValue(item.student_id).toLowerCase() === auth.studentId.toLowerCase());
  }
  const ids = enrollmentRows.map((item) => item.playlist_id).filter(Boolean);
  if (ids.length === 0) return NextResponse.json({ playlists: [], enrolledCount: 0 });
  const playlists = await auth.admin.from('video_playlists').select('id,course_code,title,fiscal_year,term,branch_id,grade,sort_order').in('id', ids).eq('is_active', true).order('sort_order');
  if (playlists.error) return NextResponse.json({ error: playlists.error.message }, { status: 500 });
  const playlistRows = (playlists.data || []) as { id: string; course_code: string; title: string; fiscal_year: number; term: string; branch_id: string; grade: string; sort_order: number }[];
  const activeIds = playlistRows.map((item) => item.id);
  const videos = activeIds.length
    ? await auth.admin.from('videos').select('id,playlist_id,vimeo_id,title,thumbnail_url,sort_order').in('playlist_id', activeIds).order('sort_order')
    : { data: [] as { id: string; playlist_id: string; vimeo_id: string; title: string; thumbnail_url: string | null; sort_order: number }[], error: null };
  if (videos.error) return NextResponse.json({ error: videos.error.message }, { status: 500 });
  const videoRows = (videos.data || []) as { id: string; playlist_id: string; vimeo_id: string; title: string; thumbnail_url: string | null; sort_order: number }[];
  const grouped = new Map<string, typeof videoRows>();
  videoRows.forEach((video) => {
    const list = grouped.get(video.playlist_id) || [];
    list.push(video);
    grouped.set(video.playlist_id, list);
  });
  return NextResponse.json({
    enrolledCount: ids.length,
    playlists: playlistRows.map((playlist) => ({ ...playlist, videos: grouped.get(playlist.id) || [] })),
  });
}
