'use client';

import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export default function ExamAccessGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<'checking' | 'login' | 'ready'>('checking');

  useEffect(() => {
    let active = true;
    void (async () => {
      const session = await supabase.auth.getSession();
      const token = session.data.session?.access_token || '';
      if (!token) {
        if (active) setState('login');
        return;
      }
      if (active) setState('ready');
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (state === 'login') window.location.assign('/login');
  }, [state]);

  if (state !== 'ready') {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <p className="text-xs font-black text-slate-500">入試データを準備しています...</p>
      </div>
    );
  }
  return <>{children}</>;
}
