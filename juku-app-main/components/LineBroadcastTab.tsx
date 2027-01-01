'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import LineTalkText from '@/components/LineTalkText';
import { supabase } from '@/lib/supabase';

type BroadcastKind = 'external' | 'student' | 'guardian' | 'linked';

type BroadcastFilter = {
  allInScope: boolean;
  kinds: BroadcastKind[];
  campuses: string[];
  grades: string[];
  englishes: string[];
  maths: string[];
  statuses: string[];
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

const KIND_OPTIONS: Array<{ id: BroadcastKind; label: string }> = [
  { id: 'external', label: '外部' },
  { id: 'student', label: '生徒' },
  { id: 'guardian', label: '保護者' },
  { id: 'linked', label: '連携済' },
];

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function toggleValue(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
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

function Chip({
  label,
  selected,
  disabled,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const className = disabled
    ? 'rounded-full border border-slate-200 bg-slate-100 px-3 py-1.5 text-[11px] font-black text-slate-400 cursor-not-allowed'
    : selected
      ? 'rounded-full bg-slate-900 px-3 py-1.5 text-[11px] font-black text-white'
      : 'rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-black text-slate-700';
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={className}>
      {label}
    </button>
  );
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
    kinds: [],
    campuses: role === 'teacher' && viewerCampus ? [viewerCampus] : [],
    grades: [],
    englishes: [],
    maths: [],
    statuses: [],
  });
  const [options, setOptions] = useState<FilterOptions>({ campuses: [], grades: [], english: [], math: [], statuses: [] });
  const [count, setCount] = useState(0);
  const [history, setHistory] = useState<BroadcastHistory[]>([]);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const targetFilter = useMemo(() => ({
    allInScope: filter.allInScope,
    kinds: filter.kinds,
    campuses: role === 'teacher' ? (viewerCampus ? [viewerCampus] : []) : filter.campuses,
    grades: filter.grades,
    englishes: filter.englishes,
    maths: filter.maths,
    statuses: filter.statuses,
    kind: filter.kinds[0] || 'all',
    campus: role === 'teacher' ? viewerCampus : (filter.campuses[0] || 'ALL'),
    grade: filter.grades[0] || '',
    english: filter.englishes[0] || '',
    math: filter.maths[0] || '',
    status: filter.statuses[0] || '',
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
      setFilter((current) => (
        current.campuses.length === 1 && current.campuses[0] === viewerCampus
          ? current
          : { ...current, campuses: [viewerCampus] }
      ));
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

  const campusScopeLabel = role === 'teacher'
    ? (viewerCampus || '自校舎')
    : (filter.campuses.length === 0 ? '全校舎' : filter.campuses.join('・'));
  const allLabel = `全員に配信（${campusScopeLabel}・ブロック除く）`;
  const filtersLocked = filter.allInScope;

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

        <section className="rounded-3xl border border-slate-200 bg-white p-4">
          <p className="mb-3 text-xs font-black text-slate-500">プレビュー</p>
          <div className="mx-auto max-h-80 max-w-xs overflow-y-auto rounded-[2rem] bg-[#8CABD9] p-4">
            {!body && !previewUrl ? (
              <p className="text-xs font-bold text-white">本文または画像を入力すると表示されます。</p>
            ) : (
              <div className="flex items-end gap-2">
                <img src="/logo.png" alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                <div className="relative max-w-[16rem] rounded-2xl rounded-bl-sm bg-white px-3 py-2 shadow-sm">
                  <span className="absolute -left-1 bottom-2 h-0 w-0 border-y-[6px] border-r-[8px] border-y-transparent border-r-white" />
                  {body && <LineTalkText text={body} className="whitespace-pre-wrap break-all text-xs font-bold text-[#111827]" />}
                  {previewUrl && <img src={previewUrl} alt="" className="mt-2 w-full rounded-xl object-cover" />}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-black text-slate-800">{allLabel}</p>
            <p className="mt-1 text-[11px] font-bold text-slate-500">
              {filter.allInScope
                ? 'オンのときは、選んだ校舎の友だち全員が対象です。区分・学年・クラス・ステータスは使いません。'
                : 'オフのときは、未選択の項目はすべて対象です。同じ項目で複数選ぶと、どれかに当てはまれば対象です。'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={filter.allInScope}
            onClick={() => setFilter((current) => ({ ...current, allInScope: !current.allInScope }))}
            className={filter.allInScope
              ? 'relative h-7 w-12 shrink-0 rounded-full bg-emerald-600'
              : 'relative h-7 w-12 shrink-0 rounded-full bg-slate-300'}
          >
            <span className={filter.allInScope
              ? 'absolute right-1 top-1 h-5 w-5 rounded-full bg-white'
              : 'absolute left-1 top-1 h-5 w-5 rounded-full bg-white'}
            />
          </button>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-black text-slate-500">校舎</p>
          <div className="flex flex-wrap gap-2">
            {role === 'admin' ? (
              <>
                <Chip
                  label="全校舎"
                  selected={filter.campuses.length === 0}
                  onClick={() => setFilter((current) => ({ ...current, campuses: [] }))}
                />
                {options.campuses.map((item) => (
                  <Chip
                    key={item}
                    label={item}
                    selected={filter.campuses.includes(item)}
                    onClick={() => setFilter((current) => ({ ...current, campuses: toggleValue(current.campuses, item) }))}
                  />
                ))}
              </>
            ) : (
              <Chip label={viewerCampus || '自校舎'} selected disabled onClick={() => undefined} />
            )}
          </div>
        </div>

        <div className={filtersLocked ? 'space-y-3 rounded-2xl bg-slate-50 p-3 opacity-60' : 'space-y-3'}>
          {filtersLocked && (
            <p className="text-[11px] font-bold text-slate-500">グレー表示の項目は、全員に配信がオンのため使われません。</p>
          )}
          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-500">区分 {filter.kinds.length === 0 ? '（未選択＝すべて）' : ''}</p>
            <div className="flex flex-wrap gap-2">
              {KIND_OPTIONS.map((item) => (
                <Chip
                  key={item.id}
                  label={item.label}
                  selected={filter.kinds.includes(item.id)}
                  disabled={filtersLocked}
                  onClick={() => setFilter((current) => ({ ...current, kinds: toggleValue(current.kinds, item.id) as BroadcastKind[] }))}
                />
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-500">学年 {filter.grades.length === 0 ? '（未選択＝すべて）' : ''}</p>
            <div className="flex flex-wrap gap-2">
              {options.grades.map((item) => (
                <Chip
                  key={item}
                  label={item}
                  selected={filter.grades.includes(item)}
                  disabled={filtersLocked}
                  onClick={() => setFilter((current) => ({ ...current, grades: toggleValue(current.grades, item) }))}
                />
              ))}
              {options.grades.length === 0 && <p className="text-[11px] font-bold text-slate-500">学年の候補はまだありません。</p>}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-500">英語クラス {filter.englishes.length === 0 ? '（未選択＝すべて）' : ''}</p>
            <div className="flex flex-wrap gap-2">
              {options.english.map((item) => (
                <Chip
                  key={item}
                  label={item}
                  selected={filter.englishes.includes(item)}
                  disabled={filtersLocked}
                  onClick={() => setFilter((current) => ({ ...current, englishes: toggleValue(current.englishes, item) }))}
                />
              ))}
              {options.english.length === 0 && <p className="text-[11px] font-bold text-slate-500">英語クラスの候補はまだありません。</p>}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-500">数学クラス {filter.maths.length === 0 ? '（未選択＝すべて）' : ''}</p>
            <div className="flex flex-wrap gap-2">
              {options.math.map((item) => (
                <Chip
                  key={item}
                  label={item}
                  selected={filter.maths.includes(item)}
                  disabled={filtersLocked}
                  onClick={() => setFilter((current) => ({ ...current, maths: toggleValue(current.maths, item) }))}
                />
              ))}
              {options.math.length === 0 && <p className="text-[11px] font-bold text-slate-500">数学クラスの候補はまだありません。</p>}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-500">ステータス {filter.statuses.length === 0 ? '（未選択＝すべて）' : ''}</p>
            <div className="flex flex-wrap gap-2">
              {options.statuses.map((item) => (
                <Chip
                  key={item}
                  label={item}
                  selected={filter.statuses.includes(item)}
                  disabled={filtersLocked}
                  onClick={() => setFilter((current) => ({ ...current, statuses: toggleValue(current.statuses, item) }))}
                />
              ))}
            </div>
          </div>
        </div>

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
