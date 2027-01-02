'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type LinkedStudent = {
  student_id: string;
  name: string;
  grade: string;
  branch_id: string;
  relation_type: 'student' | 'guardian';
};

type LiffApi = {
  init: (config: { liffId: string }) => Promise<void>;
  isLoggedIn: () => boolean;
  login: () => void;
  getIDToken: () => string | null;
  getFriendship: () => Promise<{ friendFlag: boolean }>;
  isInClient: () => boolean;
  openWindow: (params: { url: string; external?: boolean }) => void;
};

type LiffWindow = Window & { liff?: LiffApi };

const LINE_ACTING_KEY = 'juku_line_acting';
const OFFICIAL_ACCOUNT_URL = process.env.NEXT_PUBLIC_LINE_OFFICIAL_ACCOUNT_URL || 'https://line.me/R/ti/p/@397uppju';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export default function LineLinkPage() {
  const [ready, setReady] = useState(false);
  const [idToken, setIdToken] = useState('');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [relationType, setRelationType] = useState<'student' | 'guardian'>('student');
  const [students, setStudents] = useState<LinkedStudent[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [friendFlag, setFriendFlag] = useState<boolean | null>(null);
  const [liffInClient, setLiffInClient] = useState(false);
  const [busy, setBusy] = useState(false);
  const [guardianCode, setGuardianCode] = useState('');
  const [loginCode, setLoginCode] = useState('');
  const [loginExpiresAt, setLoginExpiresAt] = useState('');
  const [copied, setCopied] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const refreshFriendship = async (liff: LiffApi) => {
    try {
      const friendship = await liff.getFriendship();
      setFriendFlag(friendship.friendFlag === true);
      if (friendship.friendFlag === true) setError('');
      return friendship.friendFlag === true;
    } catch (friendError) {
      setFriendFlag(false);
      setError(friendError instanceof Error ? friendError.message : '友だち状態を確認できませんでした。');
      return false;
    }
  };

  const openOfficialAccount = () => {
    const liff = (window as LiffWindow).liff;
    if (liffInClient && liff) {
      liff.openWindow({ url: OFFICIAL_ACCOUNT_URL, external: true });
      return;
    }
    window.open(OFFICIAL_ACCOUNT_URL, '_blank', 'noopener,noreferrer');
  };

  useEffect(() => {
    const liffId = process.env.NEXT_PUBLIC_LINE_LIFF_ID || '';
    if (!liffId) {
      setError('LINE連携の設定が未完了です。');
      setReady(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
    script.async = true;
    script.onload = () => {
      const liff = (window as LiffWindow).liff;
      if (!liff) {
        setError('LINEの画面を開けませんでした。');
        setReady(true);
        return;
      }
      void liff.init({ liffId }).then(async () => {
        if (!liff.isLoggedIn()) {
          liff.login();
          return;
        }
        const token = liff.getIDToken() || '';
        setIdToken(token);
        setLiffInClient(liff.isInClient());
        if (!token) {
          setError('LINEのログインを確認できませんでした。');
          setReady(true);
          return;
        }
        await refreshFriendship(liff);
        const response = await fetch('/api/line/me', { headers: { Authorization: `Bearer ${token}` } });
        const payload = await response.json().catch(() => ({}));
        if (response.ok && Array.isArray(payload.students)) setStudents(payload.students);
        if (response.ok && typeof payload.guardian_code === 'string') setGuardianCode(payload.guardian_code);
        setReady(true);
      }).catch(() => {
        setError('LINEの画面を開けませんでした。');
        setReady(true);
      });
    };
    script.onerror = () => {
      setError('LINEの画面を開けませんでした。');
      setReady(true);
    };
    document.body.appendChild(script);
    return () => {
      script.remove();
    };
  }, []);

  const linkAccount = async () => {
    if (friendFlag !== true) {
      setError('先に公式アカウント（@397uppju）を友だち追加してください');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/line/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, loginId, password, relationType }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '連携できませんでした。');
      setStudents(Array.isArray(payload.students) ? payload.students : []);
      if (typeof payload.guardian_code === 'string') setGuardianCode(payload.guardian_code);
      setPassword('');
      setAdding(false);
      if (payload.pushSent === false) {
        const reason = typeof payload.pushError === 'string' && payload.pushError ? payload.pushError : '理由不明';
        setNotice(`連携は保存しましたが、LINEへの自動メッセージ送信に失敗しました（${reason}）`);
      }
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : '連携できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setError('コピーできませんでした。');
    }
  };

  const issueLoginCode = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/line/guardian/login-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'ログインコードを発行できませんでした。');
      if (typeof payload.guardian_code === 'string') setGuardianCode(payload.guardian_code);
      setLoginCode(typeof payload.code === 'string' ? payload.code : '');
      setLoginExpiresAt(typeof payload.expires_at === 'string' ? payload.expires_at : '');
    } catch (issueError) {
      setError(issueError instanceof Error ? issueError.message : 'ログインコードを発行できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const openGuardianLogin = () => {
    const url = `${window.location.origin}/guardian/login`;
    const liff = (window as LiffWindow).liff;
    if (liff) {
      liff.openWindow({ url, external: true });
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const openCalendar = async (student: LinkedStudent) => {
    if (student.relation_type === 'guardian') {
      setError('保護者アカウントでは生徒画面を開けません。ホーム画面用アプリからログインしてください。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/line/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, studentId: student.student_id }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.session?.access_token || !payload.session?.refresh_token) {
        throw new Error(typeof payload.error === 'string' ? payload.error : '受験カレンダーを開けませんでした。');
      }
      const signed = await supabase.auth.setSession({
        access_token: text(payload.session.access_token),
        refresh_token: text(payload.session.refresh_token),
      });
      if (signed.error) throw new Error('受験カレンダーを開けませんでした。');
      window.localStorage.removeItem('juku_explicit_logout');
      window.localStorage.setItem('juku_app_session', JSON.stringify({
        id: student.student_id,
        name: student.name,
        role: 'student',
        classroom: student.branch_id,
        grade: student.grade,
        password: '',
      }));
      window.sessionStorage.setItem(LINE_ACTING_KEY, JSON.stringify({
        actingViaLine: true,
        relationType: student.relation_type,
        studentId: student.student_id,
        studentName: student.name,
        siblingCount: students.length,
      }));
      window.location.assign('/?tab=exams&examTab=calendar');
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : '受験カレンダーを開けませんでした。');
      setBusy(false);
    }
  };

  const showForm = friendFlag === true && (students.length === 0 || adding);
  const studentLinks = students.filter((student) => student.relation_type !== 'guardian');
  const guardianLinks = students.filter((student) => student.relation_type === 'guardian');
  const guardianLoginUrl = typeof window !== 'undefined' ? `${window.location.origin}/guardian/login` : '/guardian/login';
  const remainSec = loginExpiresAt ? Math.max(0, Math.floor((Date.parse(loginExpiresAt) - nowMs) / 1000)) : 0;

  useEffect(() => {
    if (!loginExpiresAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [loginExpiresAt]);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-800">
      <div className="mx-auto w-full max-w-sm space-y-4">
        <header className="flex items-center gap-3">
          <img src="/logo.png" alt="Y Log" className="h-11 w-11 object-contain" />
          <div>
            <p className="text-lg font-black leading-none">Y Log</p>
            <p className="mt-1 text-[11px] font-bold text-slate-500">公式LINE連携</p>
          </div>
        </header>

        {!ready && <p className="text-sm font-bold text-slate-500">LINEを確認しています...</p>}
        {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
        {notice && <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">{notice}</p>}

        {ready && friendFlag === false && (
          <section className="space-y-3 rounded-3xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-black text-amber-900">先に公式アカウント（@397uppju）を友だち追加してください</p>
            {liffInClient ? (
              <button type="button" onClick={openOfficialAccount} className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-black text-white">友だち追加</button>
            ) : (
              <a href={OFFICIAL_ACCOUNT_URL} target="_blank" rel="noopener noreferrer" className="block w-full rounded-2xl bg-emerald-600 py-3 text-center text-sm font-black text-white">友だち追加</a>
            )}
            <button
              type="button"
              onClick={() => {
                const liff = (window as LiffWindow).liff;
                if (!liff) {
                  setError('友だち状態を確認できませんでした。');
                  return;
                }
                void refreshFriendship(liff);
              }}
              className="w-full rounded-2xl border border-amber-300 bg-white py-3 text-sm font-black text-amber-900"
            >
              友だち追加しました（再確認）
            </button>
          </section>
        )}

        {ready && showForm && (
          <form
            className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4"
            onSubmit={(event) => {
              event.preventDefault();
              void linkAccount();
            }}
          >
            <p className="text-sm font-black">生徒アカウントと連携</p>
            <label className="block text-xs font-bold text-slate-600">
              独自ID
              <input
                value={loginId}
                onChange={(event) => setLoginId(event.target.value)}
                autoComplete="username"
                className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-3 text-sm font-bold"
              />
            </label>
            <label className="block text-xs font-bold text-slate-600">
              パスワード
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                className="mt-1 w-full rounded-2xl border border-slate-200 px-3 py-3 text-sm font-bold"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRelationType('student')}
                className={relationType === 'student'
                  ? 'rounded-2xl border border-slate-900 bg-slate-900 px-3 py-3 text-xs font-black text-white'
                  : 'rounded-2xl border border-slate-200 bg-white px-3 py-3 text-xs font-black text-slate-600'}
              >
                生徒本人
              </button>
              <button
                type="button"
                onClick={() => setRelationType('guardian')}
                className={relationType === 'guardian'
                  ? 'rounded-2xl border border-slate-900 bg-slate-900 px-3 py-3 text-xs font-black text-white'
                  : 'rounded-2xl border border-slate-200 bg-white px-3 py-3 text-xs font-black text-slate-600'}
              >
                保護者
              </button>
            </div>
            <button
              type="submit"
              disabled={busy || !idToken}
              className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-black text-white disabled:opacity-60"
            >
              {busy ? '確認中...' : '連携する'}
            </button>
          </form>
        )}

        {ready && studentLinks.length > 1 && !adding && (
          <section className="space-y-2">
            <p className="text-sm font-black">お子さま選択</p>
            {studentLinks.map((student) => (
              <button
                key={student.student_id}
                type="button"
                disabled={busy}
                onClick={() => { void openCalendar(student); }}
                className="w-full rounded-3xl border border-slate-200 bg-white p-4 text-left"
              >
                <p className="text-base font-black">{student.name}</p>
                <p className="mt-1 text-xs font-bold text-slate-500">
                  {[student.grade, student.branch_id].filter(Boolean).join(' / ') || '学年・校舎未設定'}
                </p>
              </button>
            ))}
          </section>
        )}

        {ready && studentLinks.length === 1 && !adding && (
          <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
            <p className="text-base font-black">{studentLinks[0].name}</p>
            <p className="text-xs font-bold text-slate-500">
              {[studentLinks[0].grade, studentLinks[0].branch_id].filter(Boolean).join(' / ') || '学年・校舎未設定'}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => { void openCalendar(studentLinks[0]); }}
              className="w-full rounded-2xl bg-slate-900 py-3 text-sm font-black text-white"
            >
              受験カレンダーを開く
            </button>
          </section>
        )}

        {ready && guardianLinks.length > 0 && !adding && (
          <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-black">保護者アカウント</p>
            <p className="text-xs font-bold text-slate-500">学習記録は表示しません。ホーム画面アプリからログインしてください。</p>
            <div className="rounded-2xl bg-slate-50 p-3">
              <p className="text-[11px] font-black text-slate-500">保護者ID</p>
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="font-mono text-sm font-black">{guardianCode || '発行準備中'}</p>
                {guardianCode && (
                  <button type="button" onClick={() => { void copyText(guardianCode, '保護者ID'); }} className="rounded-xl border border-slate-200 px-2 py-1 text-[11px] font-black">コピー</button>
                )}
              </div>
            </div>
            <button type="button" disabled={busy || !idToken} onClick={() => { void issueLoginCode(); }} className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-black text-white disabled:opacity-60">
              6桁ログインコードを発行（10分有効・1回限り）
            </button>
            {loginCode && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-[11px] font-black text-emerald-800">ログインコード</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="font-mono text-2xl font-black tracking-[0.3em] text-emerald-900">{loginCode}</p>
                  <button type="button" onClick={() => { void copyText(loginCode, 'コード'); }} className="rounded-xl border border-emerald-200 px-2 py-1 text-[11px] font-black">コピー</button>
                </div>
                <p className="mt-1 text-[11px] font-bold text-emerald-800">残り約 {Math.ceil(remainSec / 60)} 分 / 期限 {loginExpiresAt ? new Date(loginExpiresAt).toLocaleTimeString('ja-JP') : ''}</p>
              </div>
            )}
            {copied && <p className="text-[11px] font-bold text-slate-500">{copied}をコピーしました。</p>}
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-black text-amber-900">ホーム画面に Y-Log を追加</p>
              <p className="text-[11px] font-bold text-amber-800">LINE内ブラウザでは通知が使えません。iPhoneは Safari の共有から「ホーム画面に追加」、Androidはメニューから「ホーム画面に追加」してください。</p>
              <button type="button" onClick={openGuardianLogin} className="w-full rounded-2xl bg-slate-900 py-3 text-sm font-black text-white">外部ブラウザで開く</button>
              <button type="button" onClick={() => { void copyText(guardianLoginUrl, 'URL'); }} className="w-full rounded-2xl border border-amber-300 bg-white py-2 text-xs font-black text-amber-900">ログインURLをコピー</button>
            </div>
            <div className="space-y-1">
              {guardianLinks.map((student) => (
                <p key={student.student_id} className="text-xs font-bold text-slate-600">{student.name} / {[student.grade, student.branch_id].filter(Boolean).join(' / ')}</p>
              ))}
            </div>
          </section>
        )}

        {ready && friendFlag === true && students.length > 0 && !adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="w-full rounded-2xl border border-slate-200 bg-white py-3 text-sm font-black text-slate-700"
          >
            ＋ ご兄弟を追加で連携する
          </button>
        )}
      </div>
    </main>
  );
}
