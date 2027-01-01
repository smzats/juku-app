'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import LineTalkText from '@/components/LineTalkText';
import { LINE_GRADE_FILTERS, LINE_STATUS_VALUES, matchesGradeFilter, type LineKindValue } from '@/lib/lineContactMeta';
import { supabase } from '@/lib/supabase';

type BroadcastFilter = {
  allInScope: boolean;
  individual: boolean;
  kinds: LineKindValue[];
  campuses: string[];
  grades: string[];
};

type FilterOptions = {
  campuses: string[];
  grades: string[];
};

type Candidate = {
  id: string;
  display_name: string;
  kind: LineKindValue;
  kind_label: string;
  status: string;
  is_blocked: boolean;
  branch: string;
  grade: string;
  students: Array<{ student_id: string; name: string; grade: string; branch_id: string }>;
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

const KIND_OPTIONS: Array<{ id: LineKindValue; label: string }> = [
  { id: 'student', label: '生徒' },
  { id: 'guardian', label: '保護者' },
  { id: 'other', label: 'その他' },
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

function isPngFile(file: File): boolean {
  return file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
}

function drawBitmap(bitmap: ImageBitmap, width: number, height: number, keepAlpha: boolean): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: keepAlpha });
  if (!context) throw new Error('画像を圧縮できませんでした。');
  if (keepAlpha) context.clearRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  return context;
}

async function compressPngImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width <= 1280 && file.size <= 2 * 1024 * 1024) return file;
    let scale = bitmap.width > 1280 ? 1280 / bitmap.width : 1;
    let blob: Blob | null = null;
    while (scale >= 0.15) {
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const context = drawBitmap(bitmap, width, height, true);
      blob = await new Promise<Blob | null>((resolve) => context.canvas.toBlob(resolve, 'image/png'));
      if (blob && blob.size <= 2 * 1024 * 1024) return blob;
      scale *= 0.8;
    }
    if (!blob) throw new Error('画像を圧縮できませんでした。');
    throw new Error('圧縮後も画像サイズが大きすぎます。');
  } finally {
    bitmap.close();
  }
}

async function compressImage(file: File): Promise<{ blob: Blob; filename: string; mime: 'image/jpeg' | 'image/png' }> {
  if (isPngFile(file)) {
    return { blob: await compressPngImage(file), filename: 'line.png', mime: 'image/png' };
  }
  const bitmap = await createImageBitmap(file);
  const scale = bitmap.width > 1280 ? 1280 / bitmap.width : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const context = drawBitmap(bitmap, width, height, false);
  let quality = 0.86;
  let blob = await new Promise<Blob | null>((resolve) => context.canvas.toBlob(resolve, 'image/jpeg', quality));
  while (blob && blob.size > 1024 * 1024 && quality > 0.5) {
    quality -= 0.1;
    blob = await new Promise<Blob | null>((resolve) => context.canvas.toBlob(resolve, 'image/jpeg', quality));
  }
  if (!blob) throw new Error('画像を圧縮できませんでした。');
  if (blob.size > 2 * 1024 * 1024) throw new Error('圧縮後も画像サイズが大きすぎます。');
  return { blob, filename: 'line.jpg', mime: 'image/jpeg' };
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
    individual: false,
    kinds: [],
    campuses: role === 'teacher' && viewerCampus ? [viewerCampus] : [],
    grades: [],
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [pickKeyword, setPickKeyword] = useState('');
  const [pickCampus, setPickCampus] = useState('ALL');
  const [pickGrade, setPickGrade] = useState('');
  const [pickKind, setPickKind] = useState<'all' | LineKindValue>('all');
  const [pickStatus, setPickStatus] = useState('');
  const [pickSelectedOnly, setPickSelectedOnly] = useState(false);
  const [options, setOptions] = useState<FilterOptions>({ campuses: [], grades: [...LINE_GRADE_FILTERS] });
  const [count, setCount] = useState(0);
  const [history, setHistory] = useState<BroadcastHistory[]>([]);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const targetFilter = useMemo(() => ({
    allInScope: filter.allInScope,
    individual: filter.individual,
    contactIds: selectedIds,
    kinds: filter.kinds,
    campuses: role === 'teacher' ? (viewerCampus ? [viewerCampus] : []) : filter.campuses,
    grades: filter.grades,
    kind: filter.kinds[0] || 'all',
    campus: role === 'teacher' ? viewerCampus : (filter.campuses[0] || 'ALL'),
    grade: filter.grades[0] || '',
  }), [filter, role, selectedIds, viewerCampus]);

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
      if (payload.options) {
        setOptions({
          campuses: Array.isArray(payload.options.campuses) ? payload.options.campuses : [],
          grades: Array.isArray(payload.options.grades) ? payload.options.grades : [...LINE_GRADE_FILTERS],
        });
      }
      setCandidates(Array.isArray(payload.candidates) ? payload.candidates : []);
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
      setPickCampus(viewerCampus);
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
      form.set('file', new File([compressed.blob], compressed.filename, { type: compressed.mime }));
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

  const visibleCandidates = candidates.filter((contact) => {
    if (pickSelectedOnly && !selectedIds.includes(contact.id)) return false;
    if (pickKind !== 'all' && contact.kind !== pickKind) return false;
    if (pickStatus && contact.status !== pickStatus) return false;
    if (pickCampus && pickCampus !== 'ALL') {
      const campusMatch = contact.students.length > 0
        ? contact.students.some((student) => student.branch_id === pickCampus)
        : contact.branch === pickCampus;
      if (!campusMatch) return false;
    }
    if (pickGrade && !matchesGradeFilter(pickGrade, contact.status, contact.students)) return false;
    const keyword = pickKeyword.trim().toLowerCase();
    if (!keyword) return true;
    const haystack = [
      contact.display_name,
      ...contact.students.flatMap((student) => [student.student_id, student.name]),
    ].join(' ').toLowerCase();
    return haystack.includes(keyword);
  });

  const campusScopeLabel = role === 'teacher'
    ? (viewerCampus || '自校舎')
    : (filter.campuses.length === 0 ? '全校舎' : filter.campuses.join('・'));
  const allLabel = `全員に配信（${campusScopeLabel}・ブロック除く）`;
  const filtersLocked = filter.allInScope || filter.individual;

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
        <div className={filter.individual ? 'space-y-3 rounded-2xl bg-slate-50 p-3 opacity-60' : 'space-y-3'}>
          <div className="flex items-center gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={filter.allInScope}
              disabled={filter.individual}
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
            <div>
              <p className="text-xs font-black text-slate-800">{allLabel}</p>
              <p className="mt-1 text-[11px] font-bold text-slate-500">
                {filter.allInScope
                  ? 'オンのときは、選んだ校舎の友だち全員が対象です。区分・学年は使いません。'
                  : 'オフのときは、未選択の項目はすべて対象です。同じ項目で複数選ぶと、どれかに当てはまれば対象です。'}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-[11px] font-black text-slate-500">校舎</p>
            <div className="flex flex-wrap gap-2">
              {role === 'admin' ? (
                <>
                  <Chip
                    label="全校舎"
                    selected={filter.campuses.length === 0}
                    disabled={filter.individual}
                    onClick={() => setFilter((current) => ({ ...current, campuses: [] }))}
                  />
                  {options.campuses.map((item) => (
                    <Chip
                      key={item}
                      label={item}
                      selected={filter.campuses.includes(item)}
                      disabled={filter.individual}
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
            {filter.allInScope && !filter.individual && (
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
                    onClick={() => setFilter((current) => ({ ...current, kinds: toggleValue(current.kinds, item.id) as LineKindValue[] }))}
                  />
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-[11px] font-black text-slate-500">学年 {filter.grades.length === 0 ? '（未選択＝すべて）' : ''}</p>
              <div className="flex flex-wrap gap-2">
                {LINE_GRADE_FILTERS.map((item) => (
                  <Chip
                    key={item}
                    label={item}
                    selected={filter.grades.includes(item)}
                    disabled={filtersLocked}
                    onClick={() => setFilter((current) => ({ ...current, grades: toggleValue(current.grades, item) }))}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
          <input
            type="checkbox"
            checked={filter.individual}
            onChange={(event) => setFilter((current) => ({ ...current, individual: event.target.checked }))}
          />
          個別選択
        </label>
        {filter.individual && (
          <p className="text-[11px] font-bold text-amber-800">※個別選択がオンのため、チェックを入れた相手にのみ送信します</p>
        )}

        {filter.individual && (
          <div className="space-y-3 rounded-2xl border border-slate-200 p-3">
            <div className="flex flex-wrap gap-2">
              <input
                value={pickKeyword}
                onChange={(event) => setPickKeyword(event.target.value)}
                placeholder="表示名・生徒氏名・生徒ID"
                className="min-w-[180px] flex-1 rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold"
              />
              {role === 'admin' ? (
                <select value={pickCampus} onChange={(event) => setPickCampus(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
                  <option value="ALL">全校舎</option>
                  {options.campuses.map((item) => <option key={item} value={item}>{item}</option>)}
                </select>
              ) : (
                <span className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">{viewerCampus || '自校舎'}</span>
              )}
              <select value={pickGrade} onChange={(event) => setPickGrade(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
                <option value="">すべて</option>
                {LINE_GRADE_FILTERS.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <select value={pickKind} onChange={(event) => setPickKind(event.target.value as 'all' | LineKindValue)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
                <option value="all">すべて</option>
                <option value="student">生徒</option>
                <option value="guardian">保護者</option>
                <option value="other">その他</option>
              </select>
              <select value={pickStatus} onChange={(event) => setPickStatus(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
                <option value="">すべて</option>
                {LINE_STATUS_VALUES.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
              <label className="flex items-center gap-1 text-xs font-bold text-slate-600">
                <input type="checkbox" checked={pickSelectedOnly} onChange={(event) => setPickSelectedOnly(event.target.checked)} />
                選択中のみ表示
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = [...selectedIds];
                  for (const contact of visibleCandidates) {
                    if (!contact.is_blocked && !next.includes(contact.id)) next.push(contact.id);
                  }
                  setSelectedIds(next);
                }}
                className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700"
              >
                表示中の全員を選択
              </button>
              <button
                type="button"
                onClick={() => {
                  const visible = visibleCandidates.map((contact) => contact.id);
                  setSelectedIds((current) => current.filter((id) => !visible.includes(id)));
                }}
                className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700"
              >
                表示中の選択を解除
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700"
              >
                選択をすべて解除
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto">
              <table className="min-w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="px-2 py-2">選択</th>
                    <th className="px-2 py-2">LINE表示名</th>
                    <th className="px-2 py-2">紐付き生徒</th>
                    <th className="px-2 py-2">校舎</th>
                    <th className="px-2 py-2">学年</th>
                    <th className="px-2 py-2">区分</th>
                    <th className="px-2 py-2">ステータス</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleCandidates.map((contact) => (
                    <tr key={contact.id} className="border-b border-slate-100">
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          disabled={contact.is_blocked}
                          checked={selectedIds.includes(contact.id)}
                          onChange={() => {
                            if (contact.is_blocked) return;
                            setSelectedIds((current) => (
                              current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id]
                            ));
                          }}
                        />
                      </td>
                      <td className="px-2 py-2 font-bold text-slate-800">
                        {contact.display_name || '名称未設定'}
                        {contact.is_blocked && <span className="ml-2 text-[10px] font-black text-red-600">ブロック中</span>}
                      </td>
                      <td className="px-2 py-2 font-bold text-slate-600">
                        {contact.students.length === 0 ? '—' : contact.students.map((student) => student.name).join('、')}
                      </td>
                      <td className="px-2 py-2 font-bold text-slate-600">{contact.branch || '—'}</td>
                      <td className="px-2 py-2 font-bold text-slate-600">{contact.grade || '—'}</td>
                      <td className="px-2 py-2 font-bold text-slate-600">{contact.kind_label}</td>
                      <td className="px-2 py-2 font-bold text-slate-600">{contact.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {visibleCandidates.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">表示できる候補はいません。</p>}
            </div>
          </div>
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
