'use client';

import { FormEvent, useEffect, useState } from 'react';

export default function GuardianLoginPage() {
  const [guardianCode, setGuardianCode] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch('/api/guardian/me', { credentials: 'include' })
      .then((response) => {
        if (response.ok) window.location.replace('/guardian');
      })
      .catch(() => undefined);
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/guardian/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guardianCode, code }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'ログインできませんでした。');
      window.location.replace('/guardian');
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'ログインできませんでした。');
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 p-4 text-slate-800">
      <div className="w-full max-w-md space-y-5 rounded-3xl border border-slate-200 bg-white p-8 shadow-2xl">
        <div className="text-center">
          <img src="/logo.png" alt="Y Log" className="mx-auto h-16 w-16 object-contain" />
          <h1 className="mt-3 text-xl font-black text-slate-900">保護者ログイン</h1>
          <p className="mt-2 text-xs font-bold text-slate-500">LINE側で6桁コードを発行してください。</p>
        </div>
        {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
        <form onSubmit={(event) => { void onSubmit(event); }} className="space-y-4 text-xs font-bold">
          <label className="block text-slate-600">
            保護者ID
            <input value={guardianCode} onChange={(event) => setGuardianCode(event.target.value.trim())} autoCapitalize="none" autoCorrect="off" className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 font-mono text-sm" placeholder="例: exs002p1" />
          </label>
          <label className="block text-slate-600">
            6桁コード
            <input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className="mt-1 w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 font-mono text-sm tracking-[0.4em]" />
          </label>
          <button type="submit" disabled={busy} className="w-full rounded-2xl bg-emerald-600 py-3 text-sm font-black text-white hover:bg-emerald-700 disabled:opacity-60">ログイン</button>
        </form>
        <a href="/" className="block text-center text-xs font-bold text-slate-500">生徒・教師のログインへ戻る</a>
      </div>
    </main>
  );
}
