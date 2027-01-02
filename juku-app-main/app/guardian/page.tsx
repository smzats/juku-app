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

function isIosDevice(): boolean {
  const ua = window.navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
}

function pushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

type PushStatus = {
  configured: boolean;
  publicKey: string;
  isThisDeviceSubscribed: boolean;
  activeDeviceCount: number;
};

export default function GuardianHomePage() {
  const [guardianCode, setGuardianCode] = useState('');
  const [students, setStudents] = useState<GuardianStudent[]>([]);
  const [studentId, setStudentId] = useState('');
  const [tab, setTab] = useState<'attendance' | 'exams'>('attendance');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [standalone, setStandalone] = useState(false);
  const [ready, setReady] = useState(false);
  const [ios, setIos] = useState(false);
  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [pushStatus, setPushStatus] = useState<PushStatus | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNotice, setPushNotice] = useState('');
  const [endpoint, setEndpoint] = useState('');

  useEffect(() => {
    setStandalone(window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
    setIos(isIosDevice());
    setSupported(pushSupported());
    setPermission(pushSupported() ? Notification.permission : 'unsupported');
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

  const refreshPushStatus = async () => {
    let currentEndpoint = '';
    if (pushSupported()) {
      const registration = await navigator.serviceWorker.getRegistration('/sw.js');
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      currentEndpoint = subscription?.endpoint || '';
      setEndpoint(currentEndpoint);
    }
    const query = currentEndpoint ? `?endpoint=${encodeURIComponent(currentEndpoint)}` : '';
    const payload = await guardianJson<PushStatus>(`/api/guardian/push/status${query}`);
    setPushStatus(payload);
  };

  useEffect(() => {
    if (!ready) return;
    void refreshPushStatus().catch(() => {
      setPushStatus({ configured: false, publicKey: '', isThisDeviceSubscribed: false, activeDeviceCount: 0 });
    });
  }, [ready]);

  const enablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNotice('');
    try {
      const permissionResult = await Notification.requestPermission();
      setPermission(permissionResult);
      if (permissionResult !== 'granted') throw new Error('通知が許可されませんでした。');
      if (!pushStatus?.publicKey) throw new Error('通知機能は現在準備中です（環境設定後に有効になります）');
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(pushStatus.publicKey),
      });
      const json = subscription.toJSON();
      await guardianJson('/api/guardian/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      await refreshPushStatus();
      setPushNotice('この端末の出退通知をオンにしました。');
    } catch (pushError) {
      setPushNotice(pushError instanceof Error ? pushError.message : '通知をオンにできませんでした。');
    } finally {
      setPushBusy(false);
    }
  };

  const disablePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNotice('');
    try {
      const registration = await navigator.serviceWorker.getRegistration('/sw.js');
      const subscription = registration ? await registration.pushManager.getSubscription() : null;
      const currentEndpoint = subscription?.endpoint || endpoint;
      if (currentEndpoint) {
        await guardianJson('/api/guardian/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: currentEndpoint }),
        });
      }
      if (subscription) await subscription.unsubscribe();
      await refreshPushStatus();
      setPushNotice('この端末の出退通知をオフにしました。');
    } catch (pushError) {
      setPushNotice(pushError instanceof Error ? pushError.message : '通知をオフにできませんでした。');
    } finally {
      setPushBusy(false);
    }
  };

  const sendTestPush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushNotice('');
    try {
      const payload = await guardianJson<{ skipped: boolean; sent: number; failed: number }>('/api/guardian/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(endpoint ? { endpoint } : {}),
      });
      if (payload.skipped) setPushNotice('通知機能は現在準備中です（環境設定後に有効になります）');
      else setPushNotice(`テスト通知を送りました（成功 ${payload.sent} / 失敗 ${payload.failed}）。`);
    } catch (pushError) {
      setPushNotice(pushError instanceof Error ? pushError.message : 'テスト通知を送れませんでした。');
    } finally {
      window.setTimeout(() => setPushBusy(false), 15000);
    }
  };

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
            {tab === 'attendance' && (
              <div className="space-y-3">
                {overview && (
                  <>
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
                  </>
                )}
                <section className="space-y-3 rounded-3xl border border-amber-200 bg-amber-50 p-4">
                  <p className="text-xs font-black text-amber-900">出退プッシュ通知</p>
                  {pushStatus && !pushStatus.configured && (
                    <p className="text-[11px] font-bold text-amber-800">通知機能は現在準備中です（環境設定後に有効になります）</p>
                  )}
                  {ios && !standalone && (
                    <div className="space-y-2 rounded-2xl bg-white p-3">
                      <p className="text-[11px] font-black text-slate-800">iPhoneで通知を受け取るには、共有ボタン（□↑）→『ホーム画面に追加』からY-Logを開いて設定してください</p>
                      <p className="text-[11px] font-bold text-slate-600">1. Safariでこの画面を開く　2. 共有ボタンを押す　3. ホーム画面に追加　4. 追加したアイコンから開き直す</p>
                    </div>
                  )}
                  {!supported && <p className="text-[11px] font-bold text-amber-800">この端末・ブラウザは出退通知に対応していません。</p>}
                  {supported && permission === 'denied' && (
                    <p className="text-[11px] font-bold text-amber-800">通知がブロックされています。端末の設定→通知（またはサイト設定）から許可してください</p>
                  )}
                  {pushStatus?.configured && supported && permission !== 'denied' && !(ios && !standalone) && (
                    <>
                      {pushStatus.isThisDeviceSubscribed ? (
                        <div className="space-y-2">
                          <p className="inline-flex rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-black text-white">通知オン</p>
                          <div className="grid grid-cols-2 gap-2">
                            <button type="button" disabled={pushBusy} onClick={() => { void sendTestPush(); }} className="rounded-2xl bg-sky-600 py-2 text-xs font-black text-white disabled:opacity-40">テスト通知を送る</button>
                            <button type="button" disabled={pushBusy} onClick={() => { void disablePush(); }} className="rounded-2xl border border-slate-200 bg-white py-2 text-xs font-black disabled:opacity-40">オフにする</button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" disabled={pushBusy} onClick={() => { void enablePush(); }} className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-black text-white disabled:opacity-40">
                          出退通知をオンにする
                        </button>
                      )}
                    </>
                  )}
                  {ios && !standalone && pushStatus?.configured && supported && permission !== 'denied' && !pushStatus.isThisDeviceSubscribed && (
                    <button type="button" disabled className="w-full rounded-2xl border border-slate-200 bg-white py-2 text-[11px] font-black text-slate-500">
                      ホーム画面から開くと設定できます
                    </button>
                  )}
                  <p className="text-[11px] font-bold text-amber-800">通知は端末ごとに設定が必要です。ログアウトしても通知は継続します。止める場合は「オフにする」を押してください。別の保護者が同じ端末でログインしてオンにした場合のみ、通知先が切り替わります。</p>
                  {pushNotice && <p className="text-[11px] font-bold text-slate-700">{pushNotice}</p>}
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
