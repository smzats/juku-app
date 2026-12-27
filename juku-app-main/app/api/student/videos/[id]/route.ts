import { NextResponse } from 'next/server';
import { requireStudent, textValue } from '@/lib/adminVideoAuth';

export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: { id: string } }) {
  const auth = await requireStudent(request);
  if ('error' in auth) return auth.error;
  const videoId = textValue(context.params.id);
  if (!videoId) return NextResponse.json({ error: '動画が指定されていません。' }, { status: 400 });

  const video = await auth.admin.from('videos').select('id,playlist_id,vimeo_id,title').eq('id', videoId).limit(1);
  if (video.error) return NextResponse.json({ error: video.error.message }, { status: 500 });
  const row = video.data?.[0] as { id: string; playlist_id: string; vimeo_id: string; title: string } | undefined;
  if (!row) return NextResponse.json({ error: '動画が見つかりません。' }, { status: 404 });

  const playlist = await auth.admin.from('video_playlists').select('id,is_active').eq('id', row.playlist_id).limit(1);
  if (playlist.error) return NextResponse.json({ error: playlist.error.message }, { status: 500 });
  if (!playlist.data?.[0] || playlist.data[0].is_active !== true) {
    return NextResponse.json({ error: 'この動画はいま公開されていません。' }, { status: 403 });
  }

  const enrolled = await auth.admin.from('video_playlist_enrollments').select('playlist_id,student_id').eq('playlist_id', row.playlist_id);
  if (enrolled.error) return NextResponse.json({ error: enrolled.error.message }, { status: 500 });
  const allowed = ((enrolled.data || []) as { playlist_id: string; student_id: string }[])
    .some((item) => textValue(item.student_id).toLowerCase() === auth.studentId.toLowerCase());
  if (!allowed) return NextResponse.json({ error: 'この動画を視聴する権限がありません。' }, { status: 403 });

  return NextResponse.json({
    video: {
      id: row.id,
      title: row.title,
      vimeo_id: row.vimeo_id,
    },
  });
}
