'use client';

import { useEffect, useState } from 'react';
import ExamMyCalendar from '@/components/exams/ExamMyCalendar';
import ExamRequiredSubjects from '@/components/exams/ExamRequiredSubjects';
import ExamUniversityDetail, {
  EXAM_DETAIL_TABS,
  captureExamDetailCardAnchor,
  type ExamDetailTab,
  type ExamUniversityDetailFocus,
} from '@/components/ExamUniversityDetail';
import ExamUniversitySearch from '@/components/ExamUniversitySearch';
import { ALERT_THEME } from '@/lib/examTheme';
import { examHubHref, fetchExamApi, readExamHubQuery, type ExamHubTab } from '@/lib/examClient';
import type { StudentExamPlanView } from '@/lib/examTypes';

const LINE_ACTING_KEY = 'juku_line_acting';

type LineActing = {
  actingViaLine: boolean;
  relationType: 'student' | 'guardian';
  studentName: string;
  siblingCount: number;
};

function readLineActing(): LineActing | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(LINE_ACTING_KEY) || 'null') as Partial<LineActing> | null;
    if (!parsed?.actingViaLine) return null;
    return {
      actingViaLine: true,
      relationType: parsed.relationType === 'guardian' ? 'guardian' : 'student',
      studentName: typeof parsed.studentName === 'string' ? parsed.studentName : '',
      siblingCount: Number(parsed.siblingCount) || 1,
    };
  } catch {
    return null;
  }
}

const TABS: Array<{ id: ExamHubTab; label: string }> = [
  { id: 'search', label: '大学を探す' },
  { id: 'calendar', label: 'マイ受験カレンダー' },
  { id: 'subjects', label: '必要科目サマリー' },
];

type HubDetail = {
  universityId: string;
  origin: 'search' | 'calendar';
  focus?: ExamUniversityDetailFocus;
};

export default function ExamStudentHub({
  planStudentId = '',
  embedded = false,
  wide = false,
}: {
  planStudentId?: string;
  embedded?: boolean;
  wide?: boolean;
}) {
  const [tab, setTab] = useState<ExamHubTab>(embedded ? 'calendar' : 'search');
  const [examMonth, setExamMonth] = useState('');
  const [plans, setPlans] = useState<StudentExamPlanView[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<HubDetail | null>(null);
  const [searchDetailTab, setSearchDetailTab] = useState<ExamDetailTab>('subjects');
  const [lineActing, setLineActing] = useState<LineActing | null>(null);

  const plansPath = planStudentId
    ? `/api/exams/plans?studentId=${encodeURIComponent(planStudentId)}`
    : '/api/exams/plans';

  const loadPlans = () => {
    setLoading(true);
    setError('');
    void fetchExamApi<{ plans: StudentExamPlanView[] }>(plansPath)
      .then((payload) => setPlans(Array.isArray(payload.plans) ? payload.plans : []))
      .catch((loadError) => {
        setPlans([]);
        setError(loadError instanceof Error ? loadError.message : '受験プランを取得できませんでした。');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setLineActing(readLineActing());
  }, []);

  useEffect(() => {
    if (embedded) return;
    const query = readExamHubQuery();
    const storedTab = window.sessionStorage.getItem('juku_exam_tab_return');
    const storedMonth = window.sessionStorage.getItem('juku_exam_month_return') || '';
    window.sessionStorage.removeItem('juku_exam_tab_return');
    window.sessionStorage.removeItem('juku_exam_month_return');
    const nextTab = storedTab === 'calendar' || storedTab === 'subjects' || storedTab === 'search'
      ? storedTab
      : query.examTab;
    setTab(nextTab);
    setExamMonth(storedMonth || query.examMonth);
    window.history.replaceState({}, '', examHubHref(nextTab, storedMonth || query.examMonth));
  }, [embedded]);

  useEffect(() => {
    if (tab === 'search') return;
    loadPlans();
  }, [tab, plansPath]);

  const changeTab = (next: ExamHubTab) => {
    setDetail(null);
    setTab(next);
    if (!embedded) {
      window.history.replaceState({}, '', examHubHref(next, next === 'calendar' ? examMonth : ''));
    }
  };

  const openSearchUniversity = (universityId: string) => {
    setDetail({ universityId, origin: 'search' });
  };

  const openCalendarUniversity = (universityId: string, focus: ExamUniversityDetailFocus) => {
    setDetail({ universityId, origin: 'calendar', focus });
  };

  const closeDetail = () => {
    setDetail(null);
  };

  const showSearchDetailTabs = tab === 'search' && detail?.origin === 'search';

  return (
    <div className={wide ? 'mx-auto max-w-5xl space-y-3' : 'space-y-3'}>
      {lineActing?.actingViaLine && lineActing.relationType === 'guardian' && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
          <p className="text-[11px] font-bold text-slate-600">保護者操作中 {lineActing.studentName}</p>
          {lineActing.siblingCount > 1 && (
            <a href="/line/link" className="shrink-0 text-[11px] font-black text-slate-700">お子さま切替</a>
          )}
        </div>
      )}
      <div data-exam-sticky-bar="" className="sticky top-0 z-30 border-b border-slate-200 bg-white print:static">
        <div className="grid grid-cols-3 gap-1.5 px-0 py-1.5">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => changeTab(item.id)}
              className={tab === item.id
                ? 'rounded-xl bg-slate-900 px-1.5 py-2 text-[11px] font-black leading-tight text-white whitespace-normal'
                : 'rounded-xl border border-slate-200 bg-white px-1.5 py-2 text-[11px] font-black leading-tight text-slate-600 whitespace-normal'}
            >
              {item.label}
            </button>
          ))}
        </div>
        {showSearchDetailTabs && (
          <div className="grid grid-cols-3 border-t border-slate-200 bg-white">
            {EXAM_DETAIL_TABS.map((item) => {
              const Icon = item.icon;
              const active = searchDetailTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === searchDetailTab) return;
                    captureExamDetailCardAnchor();
                    setSearchDetailTab(item.id);
                  }}
                  className={active
                    ? 'flex items-center justify-center gap-1.5 border-b-2 border-slate-900 py-2.5 text-xs font-bold text-slate-900'
                    : 'flex items-center justify-center gap-1.5 border-b-2 border-transparent py-2.5 text-xs font-semibold text-slate-400'}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {tab === 'search' && (
        <ExamUniversitySearch
          returnTarget="student"
          planStudentId={planStudentId}
          selectedUniversityId={detail?.origin === 'search' ? detail.universityId : ''}
          detailFocus={detail?.origin === 'search' ? detail.focus : undefined}
          detailTab={searchDetailTab}
          onDetailTabChange={setSearchDetailTab}
          hideDetailTabBar
          onOpenUniversity={openSearchUniversity}
          onCloseUniversity={closeDetail}
        />
      )}
      {tab !== 'search' && loading && (
        <p className="py-6 text-center text-xs font-bold text-slate-500">受験プランを読み込み中...</p>
      )}
      {tab !== 'search' && error && (
        <div className={`${ALERT_THEME.dangerWarning.container} p-3 text-xs font-bold`}>{error}</div>
      )}
      {tab === 'calendar' && !loading && (
        <>
          <div className={detail?.origin === 'calendar' ? 'hidden' : ''}>
            <ExamMyCalendar
              plans={plans}
              initialMonth={examMonth}
              studentId={planStudentId}
              wide={wide}
              onChanged={(plan) => setPlans((current) => current.map((item) => (item.id === plan.id ? plan : item)))}
              onDeleted={(planId, nextPlans) => {
                if (nextPlans) setPlans(nextPlans);
                else setPlans((current) => current.filter((item) => item.id !== planId));
              }}
              onPlansSync={setPlans}
              onOpenExamDetail={openCalendarUniversity}
            />
          </div>
          {detail?.origin === 'calendar' && (
            <ExamUniversityDetail
              universityId={detail.universityId}
              embedded
              planStudentId={planStudentId}
              focus={detail.focus}
              onBack={closeDetail}
            />
          )}
        </>
      )}
      {tab === 'subjects' && !loading && <ExamRequiredSubjects plans={plans} layout={wide ? 'split' : 'stack'} />}
    </div>
  );
}
