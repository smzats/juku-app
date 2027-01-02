'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { supabase } from '@/lib/supabase';

type Summary = {
  student: { id: string; name: string; grade: string; branch_id: string };
  qr_token: string;
  point_balance: number;
  attendance: Array<{ id: string; event_type: string; event_date_jst: string; scanned_at: string }>;
  points: Array<{ id: string; delta: number; title: string; event_date_jst: string; created_at: string }>;
};

type RewardItem = {
  id: string;
  name: string;
  description: string;
  cost_points: number;
  stock_note: string;
  item_code: string;
  image_url: string;
};

type Redemption = {
  id: string;
  item_name_snapshot: string;
  item_code_snapshot: string;
  cost_points_snapshot: number;
  target_month: string;
  status: string;
  status_label: string;
  student_note: string;
  requested_at: string;
};

async function studentFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) {
    window.location.replace('/');
    throw new Error('ログインし直してください。');
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init?.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '取得できませんでした。');
  return payload as T;
}

export default function StudentAttendancePage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [qrImage, setQrImage] = useState('');
  const [tab, setTab] = useState<'attendance' | 'points' | 'rewards' | 'history'>('attendance');
  const [error, setError] = useState('');
  const [items, setItems] = useState<RewardItem[]>([]);
  const [rewardBalance, setRewardBalance] = useState(0);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [confirmItem, setConfirmItem] = useState<RewardItem | null>(null);
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);

  const loadRewards = async () => {
    const payload = await studentFetch<{ point_balance: number; items: RewardItem[] }>('/api/student/rewards/items');
    setItems(payload.items || []);
    setRewardBalance(payload.point_balance || 0);
    setSummary((current) => (current ? { ...current, point_balance: payload.point_balance || 0 } : current));
  };

  const loadHistory = async () => {
    const payload = await studentFetch<{ redemptions: Redemption[] }>('/api/student/rewards/redemptions');
    setRedemptions(payload.redemptions || []);
  };

  useEffect(() => {
    void (async () => {
      try {
        const payload = await studentFetch<Summary>('/api/student/attendance/summary');
        setSummary(payload);
        setRewardBalance(payload.point_balance || 0);
        setQrImage(await QRCode.toDataURL(String(payload.qr_token || ''), { width: 320, margin: 1 }));
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : '受付QRを取得できませんでした。');
      }
    })();
  }, []);

  useEffect(() => {
    if (tab !== 'rewards' && tab !== 'history') return;
    setError('');
    void (tab === 'rewards' ? loadRewards() : loadHistory()).catch((loadError) => {
      setError(loadError instanceof Error ? loadError.message : '商品交換を取得できませんでした。');
    });
  }, [tab]);

  const confirmRedeem = async () => {
    if (!confirmItem || busy) return;
    setBusy(true);
    setError('');
    try {
      const payload = await studentFetch<{ point_balance: number | null }>('/api/student/rewards/redemptions', {
        method: 'POST',
        body: JSON.stringify({ itemId: confirmItem.id, studentMemo: memo }),
      });
      if (typeof payload.point_balance === 'number') {
        setRewardBalance(payload.point_balance);
        setSummary((current) => (current ? { ...current, point_balance: payload.point_balance as number } : current));
      }
      setConfirmItem(null);
      setMemo('');
      await loadRewards();
      setTab('history');
      await loadHistory();
    } catch (redeemError) {
      setError(redeemError instanceof Error ? redeemError.message : '交換申請できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-800">
      <div className="mx-auto max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <a href="/" className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black">戻る</a>
          <p className="text-sm font-black">QR・ポイント</p>
        </div>
        {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
        {summary && (
          <>
            <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 text-center">
              <p className="text-lg font-black">{summary.student.name}</p>
              <p className="text-xs font-bold text-slate-500">{summary.student.id} / {summary.student.branch_id}</p>
              {qrImage && <img src={qrImage} alt="受付QR" className="mx-auto h-64 w-64" />}
              <p className="text-xs font-bold text-slate-600">画面を明るくして受付にかざしてください</p>
              <p className="text-[11px] font-bold text-slate-500">スクショ保存・印刷しても使えます</p>
            </section>
            <section className="rounded-3xl border border-slate-200 bg-white p-4 text-center">
              <p className="text-[11px] font-black text-slate-500">交換可能ポイント</p>
              <p className="mt-1 text-4xl font-black">{summary.point_balance}<span className="ml-1 text-sm">pt</span></p>
            </section>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setTab('attendance')} className={tab === 'attendance' ? 'rounded-2xl bg-sky-600 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white py-2 text-xs font-black'}>出退履歴</button>
              <button type="button" onClick={() => setTab('points')} className={tab === 'points' ? 'rounded-2xl bg-sky-600 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white py-2 text-xs font-black'}>ポイント履歴</button>
              <button type="button" onClick={() => setTab('rewards')} className={tab === 'rewards' ? 'rounded-2xl bg-sky-600 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white py-2 text-xs font-black'}>商品交換</button>
              <button type="button" onClick={() => setTab('history')} className={tab === 'history' ? 'rounded-2xl bg-sky-600 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white py-2 text-xs font-black'}>交換履歴</button>
            </div>
            {(tab === 'attendance' || tab === 'points') && (
              <section className="space-y-2 rounded-3xl border border-slate-200 bg-white p-4">
                {tab === 'attendance' && summary.attendance.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">まだ出退記録はありません</p>}
                {tab === 'attendance' && summary.attendance.map((item) => (
                  <div key={item.id} className="flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2 text-xs font-bold">
                    <span>{item.event_type === 'out' ? '退室' : '入室'} / {item.event_date_jst}</span>
                    <span>{item.scanned_at ? new Date(item.scanned_at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  </div>
                ))}
                {tab === 'points' && summary.points.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">まだポイント履歴はありません</p>}
                {tab === 'points' && summary.points.map((item) => (
                  <div key={item.id} className="flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2 text-xs font-bold">
                    <span>{item.title} / {item.event_date_jst}</span>
                    <span>{item.delta > 0 ? `+${item.delta}` : item.delta}pt</span>
                  </div>
                ))}
              </section>
            )}
            {tab === 'rewards' && (
              <section className="space-y-3">
                <div className="rounded-3xl border border-slate-200 bg-white p-4 text-center">
                  <p className="text-[11px] font-black text-slate-500">現在の交換可能ポイント</p>
                  <p className="mt-1 text-3xl font-black">{rewardBalance}<span className="ml-1 text-sm">pt</span></p>
                </div>
                {items.length === 0 && <p className="rounded-3xl border border-slate-200 bg-white p-4 text-center text-xs font-bold text-slate-500">受付中の商品はありません。</p>}
                {items.map((item) => {
                  const shortage = item.cost_points - rewardBalance;
                  const disabled = shortage > 0;
                  return (
                    <article key={item.id} className="space-y-2 rounded-3xl border border-slate-200 bg-white p-4">
                      {item.image_url ? (
                        <img src={item.image_url} alt={item.name} className="h-36 w-full rounded-2xl object-cover" />
                      ) : (
                        <div className="flex h-24 w-full items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 text-[11px] font-black text-slate-400">写真なし</div>
                      )}
                      <p className="text-sm font-black">{item.name}</p>
                      {item.item_code && <p className="text-[11px] font-bold text-slate-500">商品コード: {item.item_code}</p>}
                      {item.description && <p className="text-xs font-bold text-slate-500">{item.description}</p>}
                      <p className="text-xs font-black text-slate-700">{item.cost_points}pt</p>
                      {item.stock_note && <p className="text-[11px] font-bold text-slate-500">{item.stock_note}</p>}
                      {disabled && <p className="text-[11px] font-black text-amber-700">あと{shortage}pt</p>}
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => { setConfirmItem(item); setMemo(''); }}
                        className="w-full rounded-2xl bg-emerald-600 py-2 text-xs font-black text-white disabled:opacity-40"
                      >
                        申請する
                      </button>
                    </article>
                  );
                })}
              </section>
            )}
            {tab === 'history' && (
              <section className="space-y-2 rounded-3xl border border-slate-200 bg-white p-4">
                <p className="text-[11px] font-bold text-slate-500">取消・変更はできません</p>
                {redemptions.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">まだ交換申請はありません</p>}
                {redemptions.map((item) => (
                  <article key={item.id} className="space-y-1 rounded-2xl bg-slate-50 p-3 text-xs font-bold">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-black">{item.item_name_snapshot}</p>
                      <span className="rounded-full bg-white px-2 py-1 text-[10px] font-black">{item.status_label || item.status}</span>
                    </div>
                    {item.item_code_snapshot && <p className="text-slate-500">商品コード: {item.item_code_snapshot}</p>}
                    <p>{item.requested_at ? new Date(item.requested_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) : ''} / {item.target_month} / {item.cost_points_snapshot}pt</p>
                    {item.student_note && <p className="text-slate-500">{item.student_note}</p>}
                  </article>
                ))}
              </section>
            )}
          </>
        )}
      </div>

      {confirmItem && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md space-y-3 rounded-3xl bg-white p-5 text-slate-800">
            <p className="text-sm font-black">交換内容の確認</p>
            {confirmItem.image_url ? (
              <img src={confirmItem.image_url} alt={confirmItem.name} className="h-32 w-full rounded-2xl object-cover" />
            ) : (
              <div className="flex h-20 w-full items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 text-[11px] font-black text-slate-400">写真なし</div>
            )}
            <p className="text-xs font-bold">商品名: {confirmItem.name}</p>
            {confirmItem.item_code && <p className="text-xs font-bold">商品コード: {confirmItem.item_code}</p>}
            <p className="text-xs font-bold">消費ポイント: {confirmItem.cost_points}pt</p>
            <p className="text-xs font-bold">交換後の残りポイント: {rewardBalance - confirmItem.cost_points}pt</p>
            <label className="block text-xs font-bold text-slate-600">
              メモ（任意）
              <textarea value={memo} onChange={(event) => setMemo(event.target.value.slice(0, 200))} className="mt-1 w-full rounded-2xl border border-slate-200 p-3 text-xs" rows={3} />
            </label>
            <p className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs font-black text-amber-900">
              申請後はキャンセル・変更ができません。この内容で確定してよろしいですか？
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => setConfirmItem(null)} className="rounded-2xl border border-slate-200 py-2 text-xs font-black disabled:opacity-40">戻る</button>
              <button type="button" disabled={busy} onClick={() => { void confirmRedeem(); }} className="rounded-2xl bg-emerald-600 py-2 text-xs font-black text-white disabled:opacity-40">
                {busy ? '送信中...' : 'この内容で交換を確定する'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
