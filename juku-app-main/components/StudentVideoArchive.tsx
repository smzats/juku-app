'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { termLabel, VIDEO_TERMS } from '@/lib/videoCsv';

type StudentVideo = {
  id: string;
  vimeo_id: string;
  title: string;
  thumbnail_url: string | null;
  sort_order: number;
};

type StudentPlaylist = {
  id: string;
  course_code: string;
  title: string;
  fiscal_year: number;
  term: string;
  branch_id: string;
  videos: StudentVideo[];
};

const PAGE_SIZE = 8;

function vimeoEmbedSrc(vimeoId: string): string {
  const raw = String(vimeoId || '').trim();
  const fromUrl = raw.match(/vimeo\.com\/(?:video\/)?(\d{6,})(?:\/([A-Za-z0-9]+))?/i);
  const hashQuery = raw.match(/[?&]h=([A-Za-z0-9]+)/i);
  const idAndHash = raw.match(/^(\d{6,})(?:\/([A-Za-z0-9]+))?/);
  const id = fromUrl?.[1] || idAndHash?.[1] || (raw.match(/\d{6,}/) || [''])[0];
  const hash = hashQuery?.[1] || fromUrl?.[2] || idAndHash?.[2] || '';
  const base = `https://player.vimeo.com/video/${encodeURIComponent(id)}`;
  return hash ? `${base}?h=${encodeURIComponent(hash)}` : base;
}

function VimeoFrame({ video, onClose }: { video: StudentVideo; onClose: () => void }) {
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    frameRef.current?.scrollIntoView({ block: 'nearest' });
  }, [video.id]);

  return (
    <section className="space-y-2 w-full">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 flex-1 truncate text-sm font-black text-slate-900">{video.title}</p>
        <button type="button" onClick={onClose} className="shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white cursor-pointer">
          閉じる
        </button>
      </div>
      <div
        ref={frameRef}
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '16 / 9',
          backgroundColor: '#000',
          borderRadius: '12px',
          overflow: 'hidden',
        }}
      >
        <iframe
          key={video.id}
          title={video.title}
          src={vimeoEmbedSrc(video.vimeo_id)}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            border: 0,
          }}
          allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
        />
      </div>
    </section>
  );
}

function VideoThumb({ video, onPlay }: { video: StudentVideo; onPlay: () => void }) {
  const [failed, setFailed] = useState(!video.thumbnail_url);
  return (
    <button type="button" onClick={onPlay} className="snap-start shrink-0 w-[72%] max-w-[260px] text-left cursor-pointer">
      <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-700 shadow-sm">
        {!failed && video.thumbnail_url ? (
          <img
            src={video.thumbnail_url}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
            onError={() => setFailed(true)}
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-600 to-slate-800" />
        )}
        <div className="absolute inset-x-0 top-0 p-2.5 bg-gradient-to-b from-black/75 via-black/35 to-transparent">
          <p className="text-white text-[12px] font-black leading-snug line-clamp-2 drop-shadow">{video.title}</p>
        </div>
      </div>
    </button>
  );
}

export default function StudentVideoArchive({ getAccessToken }: { getAccessToken: () => Promise<string> }) {
  const [playlists, setPlaylists] = useState<StudentPlaylist[]>([]);
  const [enrolledCount, setEnrolledCount] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [term, setTerm] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [playing, setPlaying] = useState<StudentVideo | null>(null);
  const tokenGetter = useRef(getAccessToken);
  tokenGetter.current = getAccessToken;

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await tokenGetter.current();
        const response = await fetch('/api/student/video-playlists', { headers: { Authorization: `Bearer ${token}` } });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : '授業動画を取得できませんでした。');
        if (!active) return;
        setPlaylists(Array.isArray(payload.playlists) ? payload.playlists : []);
        setEnrolledCount(Number(payload.enrolledCount) || 0);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : '授業動画を取得できませんでした。');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return playlists
      .filter((playlist) => !term || playlist.term === term)
      .map((playlist) => {
        if (!keyword) return playlist;
        const courseHit = `${playlist.title} ${playlist.course_code} ${playlist.branch_id}`.toLowerCase().includes(keyword);
        const videos = courseHit
          ? playlist.videos
          : playlist.videos.filter((video) => video.title.toLowerCase().includes(keyword));
        return { ...playlist, videos };
      })
      .filter((playlist) => {
        if (!keyword) return true;
        return `${playlist.title} ${playlist.course_code} ${playlist.branch_id}`.toLowerCase().includes(keyword) || playlist.videos.length > 0;
      });
  }, [playlists, query, term]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, term]);

  if (loading) return <p className="text-xs font-bold text-slate-400">読み込み中...</p>;
  if (error) return <p className="text-xs font-bold text-red-600">{error}</p>;

  const visible = filtered.slice(0, visibleCount);
  const emptyMessage = playlists.length === 0
    ? (enrolledCount > 0 ? '受講中の講座はありますが、いま公開されている講座はありません。' : '受講できる授業動画はまだありません。')
    : '条件に合う講座はありません。';

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="講座名・動画名で検索"
          className="w-full bg-white border border-slate-200 rounded-2xl px-3 py-2.5 text-sm font-bold"
        />
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button type="button" onClick={() => setTerm('')} className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black cursor-pointer ${term === '' ? 'bg-sky-600 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>すべて</button>
          {VIDEO_TERMS.map((item) => (
            <button key={item.id} type="button" onClick={() => setTerm(item.id)} className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-black cursor-pointer ${term === item.id ? 'bg-sky-600 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>{item.label}</button>
          ))}
        </div>
      </div>

      {playing && <VimeoFrame video={playing} onClose={() => setPlaying(null)} />}

      {filtered.length === 0 ? <p className="text-xs font-bold text-slate-400">{emptyMessage}</p> : visible.map((playlist) => (
        <section key={playlist.id} className="space-y-2">
          <div>
            <h3 className="text-[17px] font-black text-slate-900 leading-snug">{playlist.title}</h3>
            <p className="text-[11px] font-bold text-slate-400 mt-0.5">{playlist.branch_id} · {termLabel(playlist.term)}</p>
          </div>
          {playlist.videos.length === 0 ? (
            <p className="text-xs font-bold text-slate-400">この講座の動画はまだありません。</p>
          ) : (
            <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory pb-1">
              {playlist.videos.map((video) => (
                <VideoThumb key={video.id} video={video} onPlay={() => setPlaying(video)} />
              ))}
            </div>
          )}
        </section>
      ))}

      {filtered.length > visibleCount && (
        <button type="button" onClick={() => setVisibleCount((count) => count + PAGE_SIZE)} className="w-full py-3 rounded-2xl bg-white border border-slate-200 text-sm font-black text-slate-700 cursor-pointer">
          もっと見る（残り {filtered.length - visibleCount} 講座）
        </button>
      )}
    </div>
  );
}
