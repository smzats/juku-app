'use client';

import { useState } from 'react';
import { supabase } from '@/lib/supabase';

async function authHeaders(): Promise<Record<string, string>> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) throw new Error('ログインし直してください。');
  return { Authorization: `Bearer ${token}` };
}

export default function LineArchiveTab() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const downloadCsv = async (scope: 'messages' | 'broadcasts') => {
    setBusy(true);
    setError('');
    try {
      const headers = await authHeaders();
      const params = new URLSearchParams({
        scope,
        cutoffOnly: 'false',
        format: 'csv',
        markArchived: 'false',
      });
      const response = await fetch(`/api/line/archive/export?${params.toString()}`, { headers });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(typeof payload.error === 'string' ? payload.error : 'CSVをダウンロードできませんでした。');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = scope === 'messages' ? 'ylog_line_chat_history.csv' : 'ylog_line_broadcast_history.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'CSVをダウンロードできませんでした。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
      <p className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs font-bold text-slate-600">
        ダウンロードしたファイルは管理者PCの暗号化／パスワード付きフォルダで保管し、一定期間後に削除してください。
      </p>
      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-black text-slate-800">バックアップ</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => { void downloadCsv('messages'); }}
            className="rounded-2xl bg-slate-900 px-4 py-2 text-xs font-black text-white disabled:opacity-50"
          >
            チャット履歴をCSVダウンロード
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => { void downloadCsv('broadcasts'); }}
            className="rounded-2xl border border-slate-200 bg-white px-4 py-2 text-xs font-black text-slate-700 disabled:opacity-50"
          >
            配信履歴をCSVダウンロード
          </button>
        </div>
      </section>
    </div>
  );
}
