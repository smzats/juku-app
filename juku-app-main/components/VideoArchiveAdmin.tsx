'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type Playlist = {
  id: string;
  course_code: string;
  title: string;
  fiscal_year: number;
  term: string;
  branch_id: string;
  grade: string;
  sort_order: number;
  is_active: boolean;
};

type VideoRow = {
  id: string;
  playlist_id: string;
  vimeo_id: string;
  vimeo_url: string;
  title: string;
  thumbnail_url: string | null;
  sort_order: number;
  memo: string | null;
};

type DraftVideo = {
  input: string;
  vimeo_id: string;
  vimeo_url: string;
  title: string;
  thumbnail_url: string;
  error: string;
};

const TERMS = [
  { id: 'regular', label: '通常' },
  { id: 'spring', label: '春期' },
  { id: 'summer', label: '夏期' },
  { id: 'winter', label: '冬期' },
  { id: 'special', label: '特別' },
];

const BRANCHES = ['本川越校', '所沢校', 'ＥＸ校'];
const GRADES = ['中1', '中2', '中3', '高1', '高2', '高3'];

const emptyForm = {
  course_code: '',
  title: '',
  fiscal_year: String(new Date().getFullYear()),
  term: 'regular',
  branch_id: '本川越校',
  grade: '高1',
  sort_order: '0',
  is_active: true,
};

function termLabel(term: string): string {
  return TERMS.find((item) => item.id === term)?.label || term;
}

function VideoThumb({ src }: { src: string | null | undefined }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="w-28 h-16 rounded-xl bg-slate-200 flex items-center justify-center text-[10px] font-black text-slate-500">
        画像なし
      </div>
    );
  }
  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-28 h-16 object-cover rounded-xl bg-slate-200"
    />
  );
}

export default function VideoArchiveAdmin({ getAccessToken }: { getAccessToken: () => Promise<string> }) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fiscalYear, setFiscalYear] = useState('');
  const [term, setTerm] = useState('');
  const [branchId, setBranchId] = useState('');
  const [grade, setGrade] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [bulkYear, setBulkYear] = useState(String(new Date().getFullYear()));
  const [bulkTerm, setBulkTerm] = useState('regular');
  const [openPlaylist, setOpenPlaylist] = useState<Playlist | null>(null);
  const [videos, setVideos] = useState<VideoRow[]>([]);
  const [videoError, setVideoError] = useState('');
  const [urlText, setUrlText] = useState('');
  const [drafts, setDrafts] = useState<DraftVideo[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const tokenGetter = useRef(getAccessToken);
  tokenGetter.current = getAccessToken;

  const request = useCallback(async (path: string, init?: RequestInit) => {
    const token = await tokenGetter.current();
    if (!token) throw new Error('ログインし直してから操作してください。');
    const response = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : '通信に失敗しました。');
    return payload;
  }, [getAccessToken]);

  const loadPlaylists = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (fiscalYear) params.set('fiscal_year', fiscalYear);
      if (term) params.set('term', term);
      if (branchId) params.set('branch_id', branchId);
      if (grade) params.set('grade', grade);
      if (activeFilter) params.set('is_active', activeFilter);
      const payload = await request(`/api/admin/video-playlists?${params.toString()}`);
      setPlaylists(Array.isArray(payload.playlists) ? payload.playlists : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '講座一覧を取得できませんでした。');
    } finally {
      setLoading(false);
    }
  }, [activeFilter, branchId, fiscalYear, grade, request, term]);

  useEffect(() => {
    void loadPlaylists();
  }, [loadPlaylists]);

  const loadVideos = useCallback(async (playlistId: string) => {
    setVideoError('');
    try {
      const payload = await request(`/api/admin/videos?playlist_id=${encodeURIComponent(playlistId)}`);
      setVideos(Array.isArray(payload.videos) ? payload.videos : []);
    } catch (loadError) {
      setVideoError(loadError instanceof Error ? loadError.message : '動画一覧を取得できませんでした。');
    }
  }, [request]);

  const yearOptions = useMemo(() => {
    const years = new Set(playlists.map((item) => String(item.fiscal_year)));
    years.add(String(new Date().getFullYear()));
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [playlists]);

  const savePlaylist = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const body = {
        id: editingId,
        course_code: form.course_code,
        title: form.title,
        fiscal_year: Number(form.fiscal_year),
        term: form.term,
        branch_id: form.branch_id,
        grade: form.grade,
        sort_order: Number(form.sort_order) || 0,
        is_active: form.is_active,
      };
      await request('/api/admin/video-playlists', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      setNotice(editingId ? '講座を更新しました。' : '講座を登録しました。');
      setEditingId(null);
      setForm(emptyForm);
      await loadPlaylists();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '講座を保存できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (playlist: Playlist) => {
    setEditingId(playlist.id);
    setForm({
      course_code: playlist.course_code,
      title: playlist.title,
      fiscal_year: String(playlist.fiscal_year),
      term: playlist.term,
      branch_id: playlist.branch_id,
      grade: playlist.grade,
      sort_order: String(playlist.sort_order ?? 0),
      is_active: playlist.is_active,
    });
  };

  const unpublish = async (playlist: Playlist) => {
    if (!window.confirm(`「${playlist.title}」を非公開にしますか？`)) return;
    setBusy(true);
    setError('');
    try {
      await request('/api/admin/video-playlists', {
        method: 'PATCH',
        body: JSON.stringify({ ...playlist, is_active: false }),
      });
      setNotice('講座を非公開にしました。');
      await loadPlaylists();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '非公開にできませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const bulkUnpublish = async () => {
    if (!window.confirm(`${bulkYear}年度・${termLabel(bulkTerm)}の公開中講座をまとめて非公開にしますか？`)) return;
    setBusy(true);
    setError('');
    try {
      const payload = await request('/api/admin/video-playlists', {
        method: 'POST',
        body: JSON.stringify({ intent: 'bulk_deactivate', fiscal_year: Number(bulkYear), term: bulkTerm }),
      });
      setNotice(`${payload.updated || 0}件の講座を非公開にしました。`);
      await loadPlaylists();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '一括非公開にできませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const openVideos = async (playlist: Playlist) => {
    setOpenPlaylist(playlist);
    setDrafts([]);
    setUrlText('');
    await loadVideos(playlist.id);
  };

  const fetchMeta = async () => {
    setBusy(true);
    setVideoError('');
    try {
      const payload = await request('/api/admin/vimeo-meta', {
        method: 'POST',
        body: JSON.stringify({ url: urlText }),
      });
      setDrafts(Array.isArray(payload.items) ? payload.items : []);
    } catch (fetchError) {
      setVideoError(fetchError instanceof Error ? fetchError.message : 'Vimeo情報を取得できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const registerDrafts = async () => {
    if (!openPlaylist) return;
    setBusy(true);
    setVideoError('');
    try {
      const payload = await request('/api/admin/videos', {
        method: 'POST',
        body: JSON.stringify({
          playlist_id: openPlaylist.id,
          items: drafts.map((item) => ({
            input: item.input,
            vimeo_id: item.vimeo_id,
            vimeo_url: item.vimeo_url,
            title: item.title,
            thumbnail_url: item.thumbnail_url,
          })),
        }),
      });
      const skipped = Array.isArray(payload.skipped) ? payload.skipped : [];
      setNotice(skipped.length ? `動画を登録しました。未登録: ${skipped.join('、')}` : '動画を登録しました。');
      setDrafts([]);
      setUrlText('');
      await loadVideos(openPlaylist.id);
    } catch (saveError) {
      setVideoError(saveError instanceof Error ? saveError.message : '動画を登録できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const moveVideo = (id: string, direction: -1 | 1) => {
    setVideos((prev) => {
      const index = prev.findIndex((item) => item.id === id);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= prev.length) return prev;
      const next = [...prev];
      const [row] = next.splice(index, 1);
      next.splice(nextIndex, 0, row);
      return next;
    });
  };

  const dropVideo = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    setVideos((prev) => {
      const from = prev.findIndex((item) => item.id === dragId);
      const to = prev.findIndex((item) => item.id === targetId);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return next;
    });
    setDragId(null);
  };

  const saveOrder = async () => {
    if (!openPlaylist) return;
    setBusy(true);
    setVideoError('');
    try {
      await request('/api/admin/videos', {
        method: 'PATCH',
        body: JSON.stringify({ intent: 'reorder', playlist_id: openPlaylist.id, ordered_ids: videos.map((item) => item.id) }),
      });
      setNotice('並び順を保存しました。');
      await loadVideos(openPlaylist.id);
    } catch (saveError) {
      setVideoError(saveError instanceof Error ? saveError.message : '並び順を保存できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const saveVideo = async (video: VideoRow) => {
    setBusy(true);
    setVideoError('');
    try {
      await request('/api/admin/videos', {
        method: 'PATCH',
        body: JSON.stringify({ id: video.id, title: video.title, memo: video.memo || '' }),
      });
      setNotice('動画を更新しました。');
    } catch (saveError) {
      setVideoError(saveError instanceof Error ? saveError.message : '動画を更新できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const deleteVideo = async (video: VideoRow) => {
    if (!openPlaylist || !window.confirm(`「${video.title}」を削除しますか？`)) return;
    setBusy(true);
    setVideoError('');
    try {
      await request(`/api/admin/videos?id=${encodeURIComponent(video.id)}`, { method: 'DELETE' });
      await loadVideos(openPlaylist.id);
    } catch (saveError) {
      setVideoError(saveError instanceof Error ? saveError.message : '動画を削除できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  if (openPlaylist) {
    return (
      <div className="space-y-4">
        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <button type="button" onClick={() => setOpenPlaylist(null)} className="text-xs font-black text-sky-700 cursor-pointer">← 講座一覧へ戻る</button>
              <h3 className="text-base font-extrabold text-slate-900 mt-2">{openPlaylist.course_code}　{openPlaylist.title}</h3>
              <p className="text-xs font-bold text-slate-400 mt-1">{openPlaylist.fiscal_year}年度 / {termLabel(openPlaylist.term)} / {openPlaylist.branch_id} / {openPlaylist.grade}</p>
            </div>
            <button type="button" disabled={busy || videos.length === 0} onClick={() => { void saveOrder(); }} className="px-4 py-2.5 bg-sky-600 text-white text-xs font-extrabold rounded-2xl cursor-pointer disabled:opacity-50">並び順を保存</button>
          </div>
          {videoError && <p className="text-xs font-bold text-red-600">{videoError}</p>}
          {notice && <p className="text-xs font-bold text-emerald-700">{notice}</p>}
          <div className="space-y-2">
            {videos.length === 0 ? <p className="text-xs font-bold text-slate-400">まだ動画がありません。</p> : videos.map((video, index) => (
              <div
                key={video.id}
                draggable
                onDragStart={() => setDragId(video.id)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => dropVideo(video.id)}
                className="grid grid-cols-1 lg:grid-cols-[auto_7rem_1fr_1fr_auto] gap-3 items-center rounded-2xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="text-xs font-black text-slate-500 w-8">{index + 1}</div>
                <VideoThumb src={video.thumbnail_url} />
                <input value={video.title} onChange={(event) => setVideos((prev) => prev.map((item) => item.id === video.id ? { ...item, title: event.target.value } : item))} className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
                <input value={video.memo || ''} placeholder="講師・単元メモ" onChange={(event) => setVideos((prev) => prev.map((item) => item.id === video.id ? { ...item, memo: event.target.value } : item))} className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => moveVideo(video.id, -1)} className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-black cursor-pointer">↑</button>
                  <button type="button" onClick={() => moveVideo(video.id, 1)} className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-xs font-black cursor-pointer">↓</button>
                  <button type="button" onClick={() => { void saveVideo(video); }} className="px-2 py-1 rounded-lg bg-sky-600 text-white text-xs font-black cursor-pointer">保存</button>
                  <button type="button" onClick={() => { void deleteVideo(video); }} className="px-2 py-1 rounded-lg bg-red-50 text-red-700 text-xs font-black cursor-pointer">削除</button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">Vimeo動画を追加</h3>
          <p className="text-xs font-bold text-slate-400">URLを1行に1件ずつ貼り付けます。取得に失敗した行は、タイトルを手入力して登録できます。</p>
          <textarea value={urlText} onChange={(event) => setUrlText(event.target.value)} rows={5} placeholder={'https://vimeo.com/123456789\nhttps://vimeo.com/987654321'} className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs font-bold" />
          <button type="button" disabled={busy} onClick={() => { void fetchMeta(); }} className="px-4 py-2.5 bg-slate-800 text-white text-xs font-extrabold rounded-2xl cursor-pointer disabled:opacity-50">タイトルとサムネイルを取得</button>
          {drafts.length > 0 && (
            <div className="space-y-2">
              {drafts.map((draft, index) => (
                <div key={`${draft.input}-${index}`} className="rounded-2xl border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center gap-3">
                    <VideoThumb src={draft.thumbnail_url} />
                    <div className="text-[11px] font-bold text-slate-500 break-all">{draft.vimeo_id || draft.input}</div>
                  </div>
                  {draft.error && <p className="text-xs font-bold text-red-600">{draft.error}</p>}
                  <input value={draft.title} onChange={(event) => setDrafts((prev) => prev.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))} placeholder="タイトル" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
                </div>
              ))}
              <button type="button" disabled={busy} onClick={() => { void registerDrafts(); }} className="px-4 py-2.5 bg-emerald-600 text-white text-xs font-extrabold rounded-2xl cursor-pointer disabled:opacity-50">この順番で登録</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-4">
        <h3 className="text-base font-extrabold text-slate-900">講座の絞り込み</h3>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <input value={fiscalYear} onChange={(event) => setFiscalYear(event.target.value)} placeholder="年度" list="video-years" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
          <datalist id="video-years">{yearOptions.map((year) => <option key={year} value={year} />)}</datalist>
          <select value={term} onChange={(event) => setTerm(event.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold">
            <option value="">区分すべて</option>
            {TERMS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold">
            <option value="">校舎すべて</option>
            {BRANCHES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <input value={grade} onChange={(event) => setGrade(event.target.value)} placeholder="学年" list="video-grades" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
          <datalist id="video-grades">{GRADES.map((item) => <option key={item} value={item} />)}</datalist>
          <select value={activeFilter} onChange={(event) => setActiveFilter(event.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold">
            <option value="">公開状態すべて</option>
            <option value="true">公開</option>
            <option value="false">非公開</option>
          </select>
        </div>
      </div>

      <form onSubmit={(event) => { void savePlaylist(event); }} className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
        <h3 className="text-base font-extrabold text-slate-900">{editingId ? '講座を編集' : '講座を登録'}</h3>
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-3">
          <input required value={form.course_code} onChange={(event) => setForm({ ...form, course_code: event.target.value })} placeholder="講座コード" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
          <input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="講座名" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold lg:col-span-2" />
          <input required value={form.fiscal_year} onChange={(event) => setForm({ ...form, fiscal_year: event.target.value })} placeholder="年度" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
          <select value={form.term} onChange={(event) => setForm({ ...form, term: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold">
            {TERMS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
          <select value={form.branch_id} onChange={(event) => setForm({ ...form, branch_id: event.target.value })} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold">
            {BRANCHES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <input required value={form.grade} onChange={(event) => setForm({ ...form, grade: event.target.value })} placeholder="学年" list="video-grades" className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold" />
          <label className="flex items-center gap-2 text-xs font-black text-slate-600">
            <input type="checkbox" checked={form.is_active} onChange={(event) => setForm({ ...form, is_active: event.target.checked })} />
            公開する
          </label>
        </div>
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className="px-4 py-2.5 bg-sky-600 text-white text-xs font-extrabold rounded-2xl cursor-pointer disabled:opacity-50">{editingId ? '更新する' : '登録する'}</button>
          {editingId && <button type="button" onClick={() => { setEditingId(null); setForm(emptyForm); }} className="px-4 py-2.5 bg-slate-100 text-slate-700 text-xs font-extrabold rounded-2xl cursor-pointer">編集をやめる</button>}
        </div>
      </form>

      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
        <h3 className="text-base font-extrabold text-slate-900">年度と区分で一括非公開</h3>
        <div className="flex flex-wrap gap-3">
          <input value={bulkYear} onChange={(event) => setBulkYear(event.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold w-28" />
          <select value={bulkTerm} onChange={(event) => setBulkTerm(event.target.value)} className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold">
            {TERMS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
          <button type="button" disabled={busy} onClick={() => { void bulkUnpublish(); }} className="px-4 py-2.5 bg-amber-600 text-white text-xs font-extrabold rounded-2xl cursor-pointer disabled:opacity-50">一括非公開</button>
        </div>
      </div>

      <div className="bg-white p-6 rounded-3xl border border-slate-200/80 shadow-sm space-y-3">
        <h3 className="text-base font-extrabold text-slate-900">講座一覧 ({playlists.length}件)</h3>
        {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        {notice && <p className="text-xs font-bold text-emerald-700">{notice}</p>}
        {loading ? <p className="text-xs font-bold text-slate-400">読み込み中...</p> : playlists.length === 0 ? <p className="text-xs font-bold text-slate-400">条件に合う講座はありません。</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-100">
                  <th className="p-2 font-black">講座コード</th>
                  <th className="p-2 font-black">講座名</th>
                  <th className="p-2 font-black">年度</th>
                  <th className="p-2 font-black">区分</th>
                  <th className="p-2 font-black">校舎</th>
                  <th className="p-2 font-black">学年</th>
                  <th className="p-2 font-black">公開</th>
                  <th className="p-2 font-black">操作</th>
                </tr>
              </thead>
              <tbody>
                {playlists.map((playlist) => (
                  <tr key={playlist.id} className="border-b border-slate-50">
                    <td className="p-2 font-bold">{playlist.course_code}</td>
                    <td className="p-2">
                      <button type="button" onClick={() => { void openVideos(playlist); }} className="font-black text-sky-700 cursor-pointer text-left">{playlist.title}</button>
                    </td>
                    <td className="p-2 font-bold">{playlist.fiscal_year}</td>
                    <td className="p-2 font-bold">{termLabel(playlist.term)}</td>
                    <td className="p-2 font-bold">{playlist.branch_id}</td>
                    <td className="p-2 font-bold">{playlist.grade}</td>
                    <td className="p-2 font-bold">{playlist.is_active ? '公開' : '非公開'}</td>
                    <td className="p-2">
                      <div className="flex gap-1">
                        <button type="button" onClick={() => startEdit(playlist)} className="px-2 py-1 rounded-lg bg-slate-100 text-xs font-black cursor-pointer">編集</button>
                        {playlist.is_active && <button type="button" onClick={() => { void unpublish(playlist); }} className="px-2 py-1 rounded-lg bg-amber-50 text-amber-800 text-xs font-black cursor-pointer">非公開</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
