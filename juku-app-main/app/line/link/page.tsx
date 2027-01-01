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

  const openCalendar = async (student: LinkedStudent) => {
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

        {ready && students.length > 1 && !adding && (
          <section className="space-y-2">
            <p className="text-sm font-black">お子さま選択</p>
            {students.map((student) => (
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

        {ready && students.length === 1 && !adding && (
          <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
            <p className="text-base font-black">{students[0].name}</p>
            <p className="text-xs font-bold text-slate-500">
              {[students[0].grade, students[0].branch_id].filter(Boolean).join(' / ') || '学年・校舎未設定'}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => { void openCalendar(students[0]); }}
              className="w-full rounded-2xl bg-slate-900 py-3 text-sm font-black text-white"
            >
              受験カレンダーを開く
            </button>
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
