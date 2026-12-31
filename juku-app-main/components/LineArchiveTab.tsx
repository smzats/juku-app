'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type CleanupPreview = {
  archive_recommended_messages: number;
  delete_message_count: number;
  delete_broadcast_count: number;
  delete_image_count: number;
  message_archive_cutoff: string;
  broadcast_delete_cutoff: string;
};

async function authHeaders(): Promise<Record<string, string>> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) throw new Error('ログインし直してください。');
  return { Authorization: `Bearer ${token}` };
}

export default function LineArchiveTab() {
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');
  const [scope, setScope] = useState<'messages' | 'broadcasts' | 'all'>('messages');
  const [cutoffOnly, setCutoffOnly] = useState(true);
  const [format, setFormat] = useState<'csv' | 'jsonl'>('csv');
  const [markArchived, setMarkArchived] = useState(false);
  const [confirmStep, setConfirmStep] = useState<0 | 1 | 2>(0);
  const [busy, setBusy] = useState(false);

  const loadPreview = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const response = await fetch('/api/line/cleanup/preview', { headers });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '件数を確認できませんでした。');
      setPreview(payload);
      setBanner('');
    } catch (loadError) {
      setPreview(null);
      setBanner(loadError instanceof Error ? loadError.message : '件数を確認できませんでした。');
    }
  }, []);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const downloadArchive = async () => {
    setBusy(true);
    setError('');
    try {
      const headers = await authHeaders();
      const params = new URLSearchParams({
        scope,
        cutoffOnly: cutoffOnly ? 'true' : 'false',
        format,
        markArchived: markArchived ? 'true' : 'false',
      });
      const response = await fetch(`/api/line/archive/export?${params.toString()}`, { headers });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload.error === 'string' ? payload.error : '退避ログをダウンロードできませんでした。');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `ylog_line_archive_${scope}.${format === 'csv' ? 'csv' : 'jsonl'}`;
      link.click();
      URL.revokeObjectURL(url);
      await loadPreview();
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : '退避ログをダウンロードできませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const deleteOldLogs = async () => {
    setBusy(true);
    setError('');
    try {
      const headers = await authHeaders();
      const response = await fetch('/api/line/cleanup', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ dryRun: false }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '削除できませんでした。');
      setConfirmStep(0);
      await loadPreview();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : '削除できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const deleteCount = (preview?.delete_message_count || 0) + (preview?.delete_broadcast_count || 0);

  return (
    <div className="space-y-4">
      {banner && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">{banner}</p>}
      {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
      <p className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs font-bold text-slate-600">
        ダウンロードしたファイルは管理者PCの暗号化／パスワード付きフォルダで保管し、一定期間後に削除してください。
      </p>

      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-3xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold text-slate-500">退避推奨（90日超・未退避）</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{preview?.archive_recommended_messages ?? '—'}</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold text-slate-500">削除対象チャット</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{preview?.delete_message_count ?? '—'}</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold text-slate-500">削除対象配信</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{preview?.delete_broadcast_count ?? '—'}</p>
        </div>
        <div className="rounded-3xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold text-slate-500">削除対象画像</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{preview?.delete_image_count ?? '—'}</p>
        </div>
      </div>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-black text-slate-800">退避ログをダウンロード</p>
        <div className="flex flex-wrap gap-2">
          <select value={scope} onChange={(event) => setScope(event.target.value as 'messages' | 'broadcasts' | 'all')} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
            <option value="messages">チャット</option>
            <option value="broadcasts">一斉配信</option>
            <option value="all">両方</option>
          </select>
          <select value={cutoffOnly ? 'cutoff' : 'all'} onChange={(event) => setCutoffOnly(event.target.value === 'cutoff')} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
            <option value="cutoff">期限超えのみ</option>
            <option value="all">全件</option>
          </select>
          <select value={format} onChange={(event) => setFormat(event.target.value as 'csv' | 'jsonl')} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold">
            <option value="csv">CSV</option>
            <option value="jsonl">JSONL</option>
          </select>
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <input type="checkbox" checked={markArchived} onChange={(event) => setMarkArchived(event.target.checked)} />
            ダウンロード後に退避済みにマーク
          </label>
        </div>
        <button type="button" disabled={busy} onClick={() => { void downloadArchive(); }} className="rounded-2xl bg-slate-900 px-4 py-2 text-xs font-black text-white disabled:opacity-50">
          退避ログをダウンロード
        </button>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-4">
        <button
          type="button"
          disabled={busy || deleteCount === 0}
          onClick={() => setConfirmStep(1)}
          className="rounded-2xl bg-red-600 px-4 py-2 text-xs font-black text-white disabled:opacity-50"
        >
          古いログを今すぐ削除（手動実行）
        </button>
      </section>

      {confirmStep > 0 && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5">
            {confirmStep === 1 ? (
              <>
                <p className="text-sm font-black text-slate-900">削除対象の件数を確認してください</p>
                <p className="text-xs font-bold text-slate-600">チャット {preview?.delete_message_count || 0} 件、配信 {preview?.delete_broadcast_count || 0} 件、画像 {preview?.delete_image_count || 0} 件が対象です。</p>
                <p className="text-xs font-bold text-slate-600">友だち情報と生徒の紐付けは削除しません。</p>
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={busy} onClick={() => setConfirmStep(0)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600">戻る</button>
                  <button type="button" disabled={busy} onClick={() => setConfirmStep(2)} className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white">件数を確認した</button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-black text-slate-900">本当に古いログを削除しますか？</p>
                <p className="text-xs font-bold text-slate-600">この操作は取り消せません。退避していないログも、保持期限を過ぎていれば削除されます。</p>
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={busy} onClick={() => setConfirmStep(0)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600">戻る</button>
                  <button type="button" disabled={busy} onClick={() => { void deleteOldLogs(); }} className="rounded-2xl bg-red-600 px-3 py-2 text-xs font-black text-white disabled:opacity-50">削除する</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
