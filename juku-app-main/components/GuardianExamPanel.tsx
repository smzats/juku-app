'use client';

import { useEffect, useMemo, useState } from 'react';
import ExamRequiredSubjects from '@/components/exams/ExamRequiredSubjects';
import { buildPlanEvents, calendarMonthRange, monthMatrix } from '@/lib/examPlanCalendar';
import { getDefaultExamYear, type StudentExamPlanView, type UniversityExam, type UniversityRecord } from '@/lib/examTypes';

type DetailResponse = {
  university: UniversityRecord;
  exams: UniversityExam[];
};

async function guardianJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { credentials: 'include' });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : '受験予定を取得できませんでした。');
  return payload as T;
}

export default function GuardianExamPanel({ studentId }: { studentId: string }) {
  const examYear = getDefaultExamYear();
  const months = calendarMonthRange(examYear);
  const [tab, setTab] = useState<'calendar' | 'subjects'>('calendar');
  const [plans, setPlans] = useState<StudentExamPlanView[]>([]);
  const [monthIndex, setMonthIndex] = useState(0);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<DetailResponse | null>(null);

  useEffect(() => {
    setError('');
    setDetail(null);
    void guardianJson<{ plans: StudentExamPlanView[] }>(`/api/guardian/students/${encodeURIComponent(studentId)}/exam-plans`)
      .then((payload) => setPlans(Array.isArray(payload.plans) ? payload.plans : []))
      .catch((loadError) => {
        setPlans([]);
        setError(loadError instanceof Error ? loadError.message : '受験予定を取得できませんでした。');
      });
  }, [studentId]);

  const events = useMemo(() => buildPlanEvents(plans), [plans]);
  const current = months[monthIndex] || months[0];
  const weeks = current ? monthMatrix(current.year, current.month) : [];

  const openDetail = (universityId: string) => {
    setError('');
    void guardianJson<DetailResponse>(`/api/guardian/universities/${encodeURIComponent(universityId)}`)
      .then(setDetail)
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : '大学情報を取得できませんでした。'));
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => { setTab('calendar'); setDetail(null); }} className={tab === 'calendar' ? 'rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-600'}>受験カレンダー</button>
        <button type="button" onClick={() => { setTab('subjects'); setDetail(null); }} className={tab === 'subjects' ? 'rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white' : 'rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-600'}>必要科目</button>
      </div>
      {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
      {detail ? (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <button type="button" onClick={() => setDetail(null)} className="text-xs font-black text-slate-600">一覧へ戻る</button>
          <h2 className="text-base font-black text-slate-900">{detail.university.name}</h2>
          <p className="text-xs font-bold text-slate-500">{detail.university.category} / {detail.university.region_block || '地域未設定'}</p>
          <div className="space-y-2">
            {detail.exams.map((exam) => (
              <article key={exam.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-black text-slate-800">{exam.faculty} {exam.department}</p>
                <p className="mt-1 text-[11px] font-bold text-slate-600">{exam.selection_type} / {exam.method_name || exam.schedule_name}</p>
                <p className="mt-1 text-[11px] font-bold text-slate-500">試験日 {exam.exam_date_1 || exam.exam_date_1_raw || '未定'} / 合格発表 {exam.result_date || exam.result_date_raw || '未定'}</p>
              </article>
            ))}
          </div>
        </section>
      ) : tab === 'subjects' ? (
        <ExamRequiredSubjects plans={plans} />
      ) : (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between">
            <button type="button" disabled={monthIndex <= 0} onClick={() => setMonthIndex((value) => Math.max(0, value - 1))} className="rounded-xl border border-slate-200 px-3 py-1 text-xs font-black disabled:opacity-40">前月</button>
            <p className="text-sm font-black text-slate-800">{current ? `${current.year}年${current.month}月` : ''}</p>
            <button type="button" disabled={monthIndex + 1 >= months.length} onClick={() => setMonthIndex((value) => value + 1)} className="rounded-xl border border-slate-200 px-3 py-1 text-xs font-black disabled:opacity-40">翌月</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-black text-slate-400">
            {['日', '月', '火', '水', '木', '金', '土'].map((day) => <span key={day}>{day}</span>)}
          </div>
          {weeks.map((week, weekIndex) => (
            <div key={weekIndex} className="grid grid-cols-7 gap-1">
              {week.map((date, dayIndex) => {
                const dayEvents = date ? events.filter((event) => event.date === date) : [];
                return (
                  <div key={`${weekIndex}-${dayIndex}`} className="min-h-14 rounded-xl border border-slate-100 bg-slate-50 p-1">
                    <p className="text-[10px] font-black text-slate-500">{date ? Number(date.slice(8)) : ''}</p>
                    {dayEvents.slice(0, 2).map((event) => (
                      <button key={event.id} type="button" onClick={() => openDetail(event.universityId)} className="mt-0.5 block w-full truncate text-left text-[9px] font-bold text-sky-700">
                        {event.shortLabel}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          ))}
          <div className="space-y-2">
            {plans.length === 0 && <p className="py-4 text-center text-xs font-bold text-slate-500">受験予定はまだありません。</p>}
            {plans.map((plan) => (
              <button key={plan.id} type="button" onClick={() => openDetail(plan.university.id)} className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 text-left">
                <p className="text-xs font-black text-slate-800">{plan.university.name}</p>
                <p className="mt-1 text-[11px] font-bold text-slate-500">{plan.exam.faculty} {plan.exam.department} / {plan.exam.selection_type} / {plan.status}</p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
