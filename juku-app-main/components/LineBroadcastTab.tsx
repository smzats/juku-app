'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';

type BroadcastFilter = {
  allInScope: boolean;
  kind: 'all' | 'external' | 'student' | 'guardian' | 'linked';
  campus: string;
  grade: string;
  english: string;
  math: string;
  status: string;
};

type FilterOptions = {
  campuses: string[];
  grades: string[];
  english: string[];
  math: string[];
  statuses: string[];
};

type BroadcastHistory = {
  id: string;
  title: string;
  body: string;
  media_path: string;
  preview_url: string;
  recipient_count: number;
  status: string;
  sent_at: string;
  created_at: string;
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

async function staffJson<T>(path: string, init?: RequestInit): Promise<T> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) throw new Error('ログインし直してください。');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init?.body && !(init.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '一斉配信を処理できませんでした。');
  return payload as T;
}

async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width > 1280 ? 1280 / bitmap.width : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('画像を圧縮できませんでした。');
  context.drawImage(bitmap, 0, 0, width, height);
  let quality = 0.86;
  let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  while (blob && blob.size > 1024 * 1024 && quality > 0.5) {
    quality -= 0.1;
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  }
  if (!blob) throw new Error('画像を圧縮できませんでした。');
  if (blob.size > 2 * 1024 * 1024) throw new Error('圧縮後も画像サイズが大きすぎます。');
  return blob;
}

export default function LineBroadcastTab({
  role,
  viewerCampus,
}: {
  role: string;
  viewerCampus: string;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [mediaPath, setMediaPath] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [filter, setFilter] = useState<BroadcastFilter>({
    allInScope: true,
    kind: 'all',
    campus: role === 'teacher' ? viewerCampus : 'ALL',
    grade: '',
    english: '',
    math: '',
    status: '',
  });
  const [options, setOptions] = useState<FilterOptions>({ campuses: [], grades: [], english: [], math: [], statuses: [] });
  const [count, setCount] = useState(0);
  const [history, setHistory] = useState<BroadcastHistory[]>([]);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const targetFilter = useMemo(() => ({
    ...filter,
    campus: role === 'teacher' ? viewerCampus : filter.campus,
  }), [filter, role, viewerCampus]);

  const loadPreview = useCallback(async () => {
    try {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token || '';
      if (!token) throw new Error('ログインし直してください。');
      const response = await fetch('/api/line/broadcasts/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetFilter }),
      });
      const payload = await response.json().catch(() => ({}));
      if (payload.options) setOptions(payload.options);
      setCount(Number(payload.recipient_count || 0) || 0);
      if (!response.ok) {
        setBanner(typeof payload.error === 'string' ? payload.error : '対象人数を取得できませんでした。');
        return;
      }
      setBanner('');
    } catch (previewError) {
      setCount(0);
      setBanner(previewError instanceof Error ? previewError.message : '対象人数を取得できませんでした。');
    }
  }, [targetFilter]);

  const loadHistory = useCallback(async () => {
    try {
      const payload = await staffJson<{ broadcasts: BroadcastHistory[]; line_ready: boolean }>('/api/line/broadcasts');
      setHistory(Array.isArray(payload.broadcasts) ? payload.broadcasts : []);
      if (payload.line_ready === false) setBanner('LINEの送信設定が未完了です。履歴の閲覧はできますが、送信はできません。');
    } catch (historyError) {
      setHistory([]);
      setBanner(historyError instanceof Error ? historyError.message : '配信履歴を取得できませんでした。');
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (role === 'teacher' && viewerCampus) {
      setFilter((current) => (current.campus === viewerCampus ? current : { ...current, campus: viewerCampus }));
    }
  }, [role, viewerCampus]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadPreview(); }, 400);
    return () => window.clearTimeout(timer);
  }, [loadPreview]);

  const onPickImage = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const compressed = await compressImage(file);
      const form = new FormData();
      form.set('file', new File([compressed], 'line.jpg', { type: 'image/jpeg' }));
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token || '';
      const response = await fetch('/api/line/broadcasts/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '画像を保存できませんでした。');
      setMediaPath(text(payload.mediaPath));
      setPreviewUrl(text(payload.previewUrl));
    } catch (imageError) {
      setError(imageError instanceof Error ? imageError.message : '画像を保存できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const filterSelectClass = filter.allInScope
    ? 'rounded-2xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-400 cursor-not-allowed'
    : 'rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700';

  const historyStatus = (item: BroadcastHistory) => {
    if (item.status === 'failed' && item.recipient_count > 0) return `一部失敗（${item.recipient_count}人送信済）`;
    if (item.status === 'failed') return '送信失敗';
    if (item.status === 'sent') return '送信済';
    return item.status || '下書き';
  };

  const sendBroadcast = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = await staffJson<{ success_count: number; fail_count: number; status: string }>(
        '/api/line/broadcasts',
        { method: 'POST', body: JSON.stringify({ title, body, mediaPath, targetFilter }) },
      );
      setConfirmOpen(false);
      setTitle('');
      setBody('');
      setMediaPath('');
      setPreviewUrl('');
      await loadHistory();
      if (payload.fail_count > 0) {
        setError(`一部送信に失敗しました。成功 ${payload.success_count} 人 / 失敗 ${payload.fail_count} 人`);
      }
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : '送信できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {banner && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">{banner}</p>}
      {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <label className="block text-xs font-bold text-slate-600">
            管理用タイトル（配信内容には含まれません）
            <input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
          </label>
          <label className="block text-xs font-bold text-slate-600">
            本文
            <textarea value={body} onChange={(event) => setBody(event.target.value)} className="mt-1 h-32 w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input type="file" accept="image/jpeg,image/png" onChange={(event) => { void onPickImage(event.target.files?.[0]); }} className="text-xs font-bold" />
            {previewUrl && (
              <button type="button" onClick={() => { setMediaPath(''); setPreviewUrl(''); }} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600">画像を削除</button>
            )}
          </div>
        </section>

        <section className="rounded-3xl border border-slate-200 bg-slate-100 p-4">
          <p className="mb-3 text-xs font-black text-slate-500">スマホ風プレビュー</p>
          <div className="mx-auto max-w-xs space-y-2 rounded-[2rem] border border-slate-300 bg-white p-4">
            {body && <div className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white whitespace-pre-wrap">{body}</div>}
            {previewUrl && <img src={previewUrl} alt="" className="w-full rounded-2xl object-cover" />}
            {!body && !previewUrl && <p className="text-xs font-bold text-slate-400">本文または画像を入力すると表示されます。</p>}
          </div>
        </section>
      </div>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
          <input type="checkbox" checked={filter.allInScope} onChange={(event) => setFilter((current) => ({ ...current, allInScope: event.target.checked }))} />
          全員に配信（選択校舎内・ブロック除く）
        </label>
        {filter.allInScope && (
          <p className="text-[11px] font-bold text-slate-500">※チェックを外すと区分・学年・クラス等で絞り込めます</p>
        )}
        <div className="flex flex-wrap gap-2">
          <select disabled={filter.allInScope} value={filter.kind} onChange={(event) => setFilter((current) => ({ ...current, kind: event.target.value as BroadcastFilter['kind'] }))} className={filterSelectClass}>
            <option value="all">区分すべて</option>
            <option value="external">外部</option>
            <option value="student">生徒</option>
            <option value="guardian">保護者</option>
            <option value="linked">連携済のみ</option>
          </select>
          {role === 'admin' ? (
            <select value={filter.campus} onChange={(event) => setFilter((current) => ({ ...current, campus: event.target.value }))} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
              <option value="ALL">全校舎</option>
              {options.campuses.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          ) : (
            <span className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">{viewerCampus || '自校舎'}</span>
          )}
          <select disabled={filter.allInScope} value={filter.grade} onChange={(event) => setFilter((current) => ({ ...current, grade: event.target.value }))} className={filterSelectClass}>
            <option value="">全学年</option>
            {options.grades.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select disabled={filter.allInScope} value={filter.english} onChange={(event) => setFilter((current) => ({ ...current, english: event.target.value }))} className={filterSelectClass}>
            <option value="">英語クラスすべて</option>
            {options.english.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select disabled={filter.allInScope} value={filter.math} onChange={(event) => setFilter((current) => ({ ...current, math: event.target.value }))} className={filterSelectClass}>
            <option value="">数学クラスすべて</option>
            {options.math.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select disabled={filter.allInScope} value={filter.status} onChange={(event) => setFilter((current) => ({ ...current, status: event.target.value }))} className={filterSelectClass}>
            <option value="">ステータスすべて</option>
            {options.statuses.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        {!filter.allInScope && options.grades.length === 0 && (
          <p className="text-[11px] font-bold text-slate-500">学年の候補はまだありません。管轄内の生徒データが入ると選べます。</p>
        )}
        {!filter.allInScope && options.english.length === 0 && (
          <p className="text-[11px] font-bold text-slate-500">英語クラスの候補はまだありません。</p>
        )}
        {!filter.allInScope && options.math.length === 0 && (
          <p className="text-[11px] font-bold text-slate-500">数学クラスの候補はまだありません。</p>
        )}
        <p className="text-sm font-black text-slate-800">配信対象：{count}人（重複排除・ブロック除く）</p>
        <button
          type="button"
          disabled={busy || count === 0 || (!body.trim() && !mediaPath)}
          onClick={() => setConfirmOpen(true)}
          className="rounded-2xl bg-slate-900 px-4 py-2 text-xs font-black text-white disabled:opacity-50"
        >
          確認して送信
        </button>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-4">
        <p className="mb-3 text-sm font-black text-slate-800">配信履歴</p>
        <div className="space-y-2">
          {history.map((item) => (
            <div key={item.id} className="rounded-2xl border border-slate-100 px-3 py-2">
              <p className="text-xs font-black text-slate-800">{item.title || '無題'} / {historyStatus(item)} / {item.recipient_count}人</p>
              <p className="text-[11px] font-bold text-slate-500">{item.sent_at || item.created_at} {item.media_path ? '・画像あり' : ''}</p>
              <p className="mt-1 text-xs font-bold text-slate-600">{item.body.slice(0, 80) || '（本文なし）'}</p>
            </div>
          ))}
          {history.length === 0 && <p className="text-xs font-bold text-slate-500">配信履歴はまだありません。</p>}
        </div>
      </section>

      {confirmOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5">
            <p className="text-sm font-black text-slate-900">この内容で送信しますか？</p>
            <p className="text-xs font-bold text-slate-600">管理タイトル: {title || '無題'}</p>
            <p className="text-xs font-bold text-slate-600">対象人数: {count}人</p>
            <p className="text-xs font-bold text-slate-600">画像: {mediaPath ? 'あり' : 'なし'}</p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setConfirmOpen(false)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600">戻る</button>
              <button type="button" disabled={busy} onClick={() => { void sendBroadcast(); }} className="rounded-2xl bg-emerald-600 px-3 py-2 text-xs font-black text-white disabled:opacity-50">この内容で送信する</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
