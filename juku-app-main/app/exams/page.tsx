'use client';

import React from 'react';
import ExamAccessGate from '@/components/ExamAccessGate';
import ExamUniversitySearch from '@/components/ExamUniversitySearch';
import { EXAM_UI } from '@/lib/examTheme';

export default function ExamsPage() {
  return (
    <ExamAccessGate>
      <div className={`min-h-screen ${EXAM_UI.pageBg} font-sans text-slate-800 antialiased`}>
        <main className="mx-auto max-w-3xl p-4 pb-10 md:p-8 space-y-4">
          <header className="flex items-center gap-2 px-1">
            <img src="/logo.png" alt="Y Log" className="w-11 h-11 object-contain" />
            <div className="min-w-0">
              <p className="font-black tracking-tight text-slate-900 text-xl leading-none">Y Log</p>
              <p className="mt-1 text-[11px] font-bold text-slate-500">大学別入試データ</p>
            </div>
            <a href="/" className="ml-auto shrink-0 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] font-black text-slate-600">
              ホーム
            </a>
          </header>
          <ExamUniversitySearch returnTarget="page" />
        </main>
      </div>
    </ExamAccessGate>
  );
}
