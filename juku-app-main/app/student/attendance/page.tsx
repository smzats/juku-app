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

export default function StudentAttendancePage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [qrImage, setQrImage] = useState('');
  const [tab, setTab] = useState<'attendance' | 'points'>('attendance');
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const session = await supabase.auth.getSession();
        const token = session.data.session?.access_token || '';
        if (!token) {
          window.location.replace('/');
          return;
        }
        const response = await fetch('/api/student/attendance/summary', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '受付QRを取得できませんでした。');
        setSummary(payload as Summary);
        setQrImage(await QRCode.toDataURL(String(payload.qr_token || ''), { width: 320, margin: 1 }));
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : '受付QRを取得できませんでした。');
      }
    })();
  }, []);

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
            </div>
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
          </>
        )}
      </div>
    </main>
  );
}
