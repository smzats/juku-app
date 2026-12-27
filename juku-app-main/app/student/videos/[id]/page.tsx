'use client';

import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type PlayVideo = {
  id: string;
  title: string;
  vimeo_id: string;
};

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

function isHandheldClient(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const touchPoints = navigator.maxTouchPoints || 0;
  if (/iPhone|iPod|iPad|Android|Mobile|Tablet|Silk|PlayBook/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && touchPoints > 1) return true;
  return false;
}

function backToList() {
  window.sessionStorage.setItem('juku_student_video_return', 'video_archive');
  window.location.assign('/');
}

export default function StudentVideoPlayPage({ params }: { params: { id: string } }) {
  const [video, setVideo] = useState<PlayVideo | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    setAllowed(isHandheldClient());
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const session = await supabase.auth.getSession();
        const token = session.data.session?.access_token || '';
        if (!token) throw new Error('ログインし直してください。');
        const response = await fetch(`/api/student/videos/${encodeURIComponent(params.id)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : '動画を取得できませんでした。');
        if (!active) return;
        setVideo(payload.video || null);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : '動画を取得できませんでした。');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [params.id]);

  if (!allowed) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-black px-6 text-white">
        <p className="text-center text-sm font-black">生徒用機能はスマートフォンまたはタブレットからアクセスしてください</p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh w-full bg-black text-white">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-sm font-black">{video?.title || '授業動画'}</p>
        <button type="button" onClick={backToList} className="shrink-0 rounded-xl bg-white/10 px-3 py-2 text-xs font-black cursor-pointer">
          閉じる
        </button>
      </div>
      {loading && <p className="px-4 text-xs font-bold text-white/70">読み込み中...</p>}
      {error && <p className="px-4 text-xs font-bold text-red-400">{error}</p>}
      {video && (
        <div style={{ position: 'relative', width: '100%', paddingTop: '56.25%' }}>
          <iframe
            title={video.title}
            src={vimeoEmbedSrc(video.vimeo_id)}
            style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', border: 0 }}
            allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
            allowFullScreen
          />
        </div>
      )}
    </div>
  );
}
