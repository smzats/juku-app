'use client';

import { useEffect, useState } from 'react';
import GuardianExamPanel from '@/components/GuardianExamPanel';

type GuardianStudent = {
  id: string;
  name: string;
  grade: string;
  branch_id: string;
};

type Overview = {
  point_balance: number;
  today: { date_jst: string; status: string; last_event_at: string | null };
  attendance: Array<{ id: string; event_type: string; event_date_jst: string; scanned_at: string; source: string }>;
};

async function guardianJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'include', ...init });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '保護者画面を開けませんでした。');
  return payload as T;
}

function statusLabel(status: string): string {
  if (status === 'in') return '入室中';
  if (status === 'out') return '退室済';
  return '本日の記録なし';
}

export default function GuardianHomePage() {
  const [guardianCode, setGuardianCode] = useState('');
  const [students, setStudents] = useState<GuardianStudent[]>([]);
  const [studentId, setStudentId] = useState('');
  const [tab, setTab] = useState<'attendance' | 'exams'>('attendance');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [standalone, setStandalone] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setStandalone(window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
    void guardianJson<{ guardian_code: string; students: GuardianStudent[] }>('/api/guardian/me')
      .then((payload) => {
        setGuardianCode(payload.guardian_code);
        setStudents(payload.students || []);
        setStudentId(payload.students?.[0]?.id || '');
        setReady(true);
      })
      .catch(() => {
        window.location.replace('/guardian/login');
      });
  }, []);

  useEffect(() => {
    if (!studentId || tab !== 'attendance') return;
    setError('');
    void guardianJson<Overview>(`/api/guardian/students/${encodeURIComponent(studentId)}/overview`)
      .then(setOverview)
      .catch((loadError) => {
        setOverview(null);
        setError(loadError instanceof Error ? loadError.message : '出退情報を取得できませんでした。');
      });
  }, [studentId, tab]);

  const logout = async () => {
    await fetch('/api/guardian/auth/logout', { method: 'POST', credentials: 'include' });
    window.location.replace('/guardian/login');
  };

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/logo.png" alt="Y Log" className="h-10 w-10 object-contain" />
            <div>
              <p className="text-sm font-black">Y Log 保護者</p>
              <p className="text-[11px] font-bold text-slate-500">{guardianCode || '読み込み中'}</p>
            </div>
          </div>
          <button type="button" onClick={() => { void logout(); }} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-600">ログアウト</button>
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {students.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {students.map((student) => (
              <button
                key={student.id}
                type="button"
                onClick={() => setStudentId(student.id)}
                className={studentId === student.id ? 'rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-600'}
              >
                {student.name}
              </button>
            ))}
          </div>
        )}

        {!ready ? (
          <p className="rounded-3xl border border-slate-200 bg-white p-4 text-sm font-bold text-slate-600">読み込み中です。</p>
        ) : students.length === 0 ? (
          <p className="rounded-3xl border border-slate-200 bg-white p-4 text-sm font-bold text-slate-600">閲覧できるお子さまがいません。塾までお問い合わせください。</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setTab('attendance')} className={tab === 'attendance' ? 'rounded-2xl bg-sky-600 px-3 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-600'}>出退・ポイント</button>
              <button type="button" onClick={() => setTab('exams')} className={tab === 'exams' ? 'rounded-2xl bg-sky-600 px-3 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-600'}>入試・受験予定</button>
            </div>
            {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
            {tab === 'attendance' && overview && (
              <div className="space-y-3">
                <section className="rounded-3xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-black text-slate-500">交換可能ポイント残高</p>
                  <p className="mt-1 text-3xl font-black text-slate-900">{overview.point_balance}<span className="ml-1 text-sm">pt</span></p>
                </section>
                <section className="rounded-3xl border border-slate-200 bg-white p-4">
                  <p className="text-[11px] font-black text-slate-500">本日の入退（{overview.today.date_jst}）</p>
                  <p className="mt-1 text-lg font-black text-slate-900">{statusLabel(overview.today.status)}</p>
                </section>
                <section className="space-y-2 rounded-3xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-black text-slate-700">直近の出退履歴</p>
                  {overview.attendance.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">まだ出退記録はありません</p>}
                  {overview.attendance.map((item) => (
                    <div key={item.id} className="flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700">
                      <span>{item.event_type === 'out' ? '退室' : '入室'} / {item.event_date_jst}</span>
                      <span>{item.scanned_at ? new Date(item.scanned_at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                    </div>
                  ))}
                </section>
                <section className="space-y-2 rounded-3xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-xs font-black text-amber-900">{standalone ? 'ホーム画面アプリとして開いています' : 'ホーム画面に追加すると通知の準備ができます'}</p>
                  <p className="text-[11px] font-bold text-amber-800">出退プッシュ通知（準備中）</p>
                </section>
              </div>
            )}
            {tab === 'exams' && studentId && <GuardianExamPanel studentId={studentId} />}
          </>
        )}
      </div>
    </main>
  );
}
