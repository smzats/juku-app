'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import ExamPlanAddButton from '@/components/exams/ExamPlanAddButton';
import ExamResultsPanel from '@/components/exams/ExamResultsPanel';
import ExamScheduleCard from '@/components/exams/ExamScheduleCard';
import ExamSubjectCard from '@/components/exams/ExamSubjectCard';
import { BarChart3, BookOpen, Calendar, ChevronDown, ChevronLeft, Filter } from '@/components/exams/icons';
import {
  ALERT_THEME,
  EXAM_UI,
  SELECTION_TYPE_THEME,
  UNIV_CATEGORY_THEME,
  getFacultySortScore,
  sortFaculties,
  type UniversityCategory,
} from '@/lib/examTheme';
import {
  officialExamHref,
  SELECTION_TYPES,
  isSelectionType,
  type ExamResultHistory,
  type SelectionType,
  type UniversityChange,
  type UniversityExam,
  type UniversityRecord,
} from '@/lib/examTypes';
import { consumeExamReturn, examHubHref, fetchExamApi } from '@/lib/examClient';

export type ExamDetailTab = 'subjects' | 'schedule' | 'results';

type DetailResponse = {
  university: UniversityRecord;
  changes: UniversityChange[];
  exams: UniversityExam[];
  faculties: string[];
  exam_counts_by_type: Record<SelectionType, number>;
  has_changes_2027: boolean;
  results_history?: ExamResultHistory[];
};

export const EXAM_DETAIL_TABS: Array<{ id: ExamDetailTab; label: string; icon: typeof BookOpen }> = [
  { id: 'subjects', label: '受験科目', icon: BookOpen },
  { id: 'schedule', label: '受験日程', icon: Calendar },
  { id: 'results', label: '入試結果情報', icon: BarChart3 },
];

function categoryBadgeClass(category: string): string {
  if (category === '国立' || category === '公立' || category === '私立' || category === '準大学') {
    return UNIV_CATEGORY_THEME[category as UniversityCategory];
  }
  return UNIV_CATEGORY_THEME['準大学'];
}

function sortExams(exams: UniversityExam[]): UniversityExam[] {
  return [...exams].sort((a, b) => {
    const facultyScore = getFacultySortScore(a.faculty) - getFacultySortScore(b.faculty);
    if (facultyScore !== 0) return facultyScore;
    const faculty = a.faculty.localeCompare(b.faculty, 'ja');
    if (faculty !== 0) return faculty;
    return a.method_name.localeCompare(b.method_name, 'ja');
  });
}

export type ExamUniversityDetailFocus = {
  selection?: string;
  examId?: string;
  detailTab?: string;
};

type ExamCardAnchor = { examId: string } | { skip: true };

let pendingExamCardAnchor: ExamCardAnchor | null = null;

function examStickyMetrics(): { bottom: number; height: number } {
  const sticky = document.querySelector('[data-exam-sticky-bar]') || document.querySelector('[data-exam-detail-tabs]');
  if (!sticky) return { bottom: 0, height: 0 };
  const rect = sticky.getBoundingClientRect();
  return { bottom: rect.bottom, height: rect.height };
}

function examCardNodes(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-exam-card-id]'));
}

export function captureExamDetailCardAnchor() {
  const { bottom: headerBottom } = examStickyMetrics();
  const cards = examCardNodes();
  const first = cards[0];
  if (!first || first.getBoundingClientRect().top > headerBottom + 80) {
    pendingExamCardAnchor = { skip: true };
    return;
  }
  const current = cards.find((card) => card.getBoundingClientRect().bottom > headerBottom + 20);
  const examId = current?.dataset.examCardId || '';
  pendingExamCardAnchor = examId ? { examId } : { skip: true };
}

export default function ExamUniversityDetail({
  universityId,
  onBack,
  embedded = false,
  focus,
  detailTab,
  onDetailTabChange,
  hideTabBar = false,
  planStudentId = '',
}: {
  universityId: string;
  onBack?: () => void;
  embedded?: boolean;
  focus?: ExamUniversityDetailFocus;
  detailTab?: ExamDetailTab;
  onDetailTabChange?: (tab: ExamDetailTab) => void;
  hideTabBar?: boolean;
  planStudentId?: string;
}) {
  const [data, setData] = useState<DetailResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectionType, setSelectionType] = useState<SelectionType>('一般');
  const [faculty, setFaculty] = useState('すべて');
  const [internalTab, setInternalTab] = useState<ExamDetailTab>('subjects');
  const tab = detailTab || internalTab;
  const setTab = (next: ExamDetailTab) => {
    if (next === tab) return;
    captureExamDetailCardAnchor();
    if (onDetailTabChange) onDetailTabChange(next);
    else setInternalTab(next);
  };
  const [changesOpen, setChangesOpen] = useState(false);
  const [planExamIds, setPlanExamIds] = useState<string[]>([]);
  const [canEditPlans, setCanEditPlans] = useState(false);
  const [highlightExamId, setHighlightExamId] = useState('');
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchExamApi<DetailResponse>(`/api/exams/universities/${encodeURIComponent(universityId)}`)
      .then((payload) => {
        if (!active) return;
        setData(payload);
        const params = new URLSearchParams(window.location.search);
        const requestedType = focus?.selection || params.get('selection') || '';
        const requestedTab = focus?.detailTab || params.get('detailTab');
        const firstType = isSelectionType(requestedType) && (payload.exam_counts_by_type?.[requestedType] || 0) > 0
          ? requestedType
          : (SELECTION_TYPES.find((type) => (payload.exam_counts_by_type?.[type] || 0) > 0) || '一般');
        setSelectionType(firstType);
        setFaculty('すべて');
        if (!onDetailTabChange) setInternalTab(requestedTab === 'schedule' || requestedTab === 'results' ? requestedTab : 'subjects');
      })
      .catch((loadError) => {
        if (active) setError(loadError instanceof Error ? loadError.message : '大学データを取得できませんでした。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const plansPath = planStudentId
      ? `/api/exams/plans?student_id=${encodeURIComponent(planStudentId)}`
      : '/api/exams/plans';
    void fetchExamApi<{ exam_ids?: string[]; role?: string }>(plansPath)
      .then((payload) => {
        if (!active) return;
        setCanEditPlans(Boolean(planStudentId) || payload.role === 'student');
        setPlanExamIds(Array.isArray(payload.exam_ids) ? payload.exam_ids : []);
      })
      .catch(() => {
        if (!active) return;
        setCanEditPlans(true);
        setPlanExamIds([]);
      });
    return () => {
      active = false;
    };
  }, [universityId, focus?.selection, focus?.detailTab, onDetailTabChange, planStudentId]);

  const faculties = useMemo(() => {
    if (!data) return [];
    return sortFaculties(
      data.exams
        .filter((exam) => exam.selection_type === selectionType)
        .map((exam) => exam.faculty),
    );
  }, [data, selectionType]);

  useEffect(() => {
    if (faculty !== 'すべて' && !faculties.includes(faculty)) setFaculty('すべて');
  }, [faculties, faculty]);

  const visibleExams = useMemo(() => {
    if (!data) return [];
    return sortExams(
      data.exams.filter((exam) => exam.selection_type === selectionType && (faculty === 'すべて' || exam.faculty === faculty)),
    );
  }, [data, selectionType, faculty]);

  const goBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    const state = consumeExamReturn();
    const examTab = state.examTab === 'calendar' || state.examTab === 'subjects' ? state.examTab : 'search';
    window.sessionStorage.setItem('juku_student_exam_return', 'exams');
    window.sessionStorage.setItem('juku_staff_exam_return', 'exams');
    window.sessionStorage.setItem('juku_exam_tab_return', examTab);
    if (state.examMonth) window.sessionStorage.setItem('juku_exam_month_return', state.examMonth);
    window.location.assign(examHubHref(examTab, state.examMonth));
  };

  useEffect(() => {
    if (!embedded || loading || focus?.examId) return;
    const header = document.getElementById('exam-university-detail-header');
    if (header) header.scrollIntoView({ block: 'start' });
  }, [embedded, loading, universityId, focus?.examId]);

  useEffect(() => {
    pendingExamCardAnchor = null;
    setHighlightExamId('');
  }, [universityId]);

  useEffect(() => {
    const pending = pendingExamCardAnchor;
    if (!pending) return;
    if ('skip' in pending) {
      pendingExamCardAnchor = null;
      return;
    }
    const examId = pending.examId;
    const frame = window.requestAnimationFrame(() => {
      pendingExamCardAnchor = null;
      const card = examCardNodes().find((node) => node.dataset.examCardId === examId);
      if (!card) return;
      const { height: headerHeight } = examStickyMetrics();
      const rect = card.getBoundingClientRect();
      window.scrollTo({
        top: Math.max(0, window.scrollY + rect.top - headerHeight - 8),
        behavior: 'instant',
      });
      setHighlightExamId(examId);
      if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightExamId('');
        highlightTimerRef.current = null;
      }, 600);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [tab]);

  useEffect(() => () => {
    pendingExamCardAnchor = null;
    if (highlightTimerRef.current != null) window.clearTimeout(highlightTimerRef.current);
  }, []);

  useEffect(() => {
    if (!data) return;
    const examId = focus?.examId || new URLSearchParams(window.location.search).get('examId');
    if (!examId) return;
    const node = document.getElementById(`exam-${examId}`);
    if (node) node.scrollIntoView({ block: 'center' });
  }, [data, selectionType, tab, faculty, focus?.examId]);

  if (loading) {
    return <p className="py-10 text-center text-xs font-bold text-slate-500">大学データを読み込み中...</p>;
  }
  if (error || !data) {
    return (
      <div className="space-y-3 p-4">
        <button type="button" onClick={goBack} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-black">一覧へ戻る</button>
        <div className={`${ALERT_THEME.dangerWarning.container} p-3 text-xs font-bold`}>{error || '大学が見つかりません。'}</div>
      </div>
    );
  }

  const university = data.university;
  const officialHref = officialExamHref(university.name, university.official_exam_url);
  const history = Array.isArray(data.results_history) ? data.results_history : [];

  return (
    <div className={embedded ? 'bg-slate-50' : 'mx-auto min-h-screen max-w-md bg-slate-50'}>
      <header id="exam-university-detail-header" className={embedded ? 'flex scroll-mt-24 items-center justify-between gap-2 bg-white px-4 py-3' : 'flex items-center justify-between gap-2 bg-white px-4 py-3'}>
        <div className="flex min-w-0 items-center gap-1.5">
          <button type="button" onClick={goBack} aria-label="戻る" className="shrink-0 text-slate-600">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <h1 className="truncate text-lg font-extrabold text-slate-900">{university.name}</h1>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${categoryBadgeClass(university.category)}`}>
            {university.category}
          </span>
        </div>
        {data.has_changes_2027 && (
          <button
            type="button"
            onClick={() => setChangesOpen((current) => !current)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800"
          >
            ⚠ 2027変更
            <ChevronDown className={`h-3.5 w-3.5 ${changesOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
      </header>

      {data.has_changes_2027 && changesOpen && (
        <section className={`${ALERT_THEME.change2027.container} mx-4 mb-2 space-y-2 p-3`}>
          {university.summary_2027_changes && (
            <p className="whitespace-pre-wrap text-xs font-bold leading-relaxed">{university.summary_2027_changes}</p>
          )}
          {data.changes.map((change) => (
            <div key={change.id} className={`${EXAM_UI.card} space-y-1 p-2.5`}>
              <p className="text-xs font-black text-slate-900">
                {[change.faculty, change.department, change.schedule_name, change.method_name].filter(Boolean).join(' / ')}
              </p>
              <p className="text-[11px] font-black">{change.change_type || '変更'}</p>
              <div className="grid grid-cols-2 gap-1.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5">
                  <p className="text-[10px] font-bold text-slate-500">2026</p>
                  <p className="whitespace-pre-wrap text-[11px] font-bold text-slate-700">{change.before_2026 || '—'}</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5">
                  <p className="text-[10px] font-bold text-slate-500">2027</p>
                  <p className="whitespace-pre-wrap text-[11px] font-bold text-slate-800">{change.after_2027 || '—'}</p>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto bg-white px-4 pb-2.5">
        {SELECTION_TYPES.map((type) => {
          const active = selectionType === type;
          const theme = SELECTION_TYPE_THEME[type];
          return (
            <button
              key={type}
              type="button"
              onClick={() => setSelectionType(type)}
              className={active
                ? 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-slate-900 px-3 py-1.5 text-xs font-bold text-white'
                : 'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600'}
            >
              {type}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? theme.countActive : theme.countIdle}`}>
                {data.exam_counts_by_type[type] || 0}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2 bg-white px-4 pb-3">
        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-slate-500">
          <Filter className="h-3.5 w-3.5" />
          学部
        </span>
        <select
          value={faculty}
          onChange={(event) => setFaculty(event.target.value)}
          className="flex-1 rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800"
        >
          <option value="すべて">すべて（文系 → 理系順）</option>
          {faculties.map((item) => (
            <option key={item} value={item}>{item}</option>
          ))}
        </select>
      </div>

      {!hideTabBar && (
        <div data-exam-detail-tabs="" className="grid grid-cols-3 border-b border-slate-200 bg-white">
          {EXAM_DETAIL_TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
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

      <div className="space-y-3 px-4 py-3">
        {tab === 'subjects' && visibleExams.map((exam) => (
          <div
            key={exam.id}
            id={`exam-${exam.id}`}
            data-exam-card-id={exam.id}
            className={highlightExamId === exam.id
              ? 'rounded-2xl ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-50 transition'
              : 'rounded-2xl'}
          >
            <ExamSubjectCard
              exam={exam}
              footer={canEditPlans ? (
                <ExamPlanAddButton
                  examId={exam.id}
                  added={planExamIds.includes(exam.id)}
                  studentId={planStudentId}
                  onAdded={(examId) => setPlanExamIds((current) => (current.includes(examId) ? current : [...current, examId]))}
                />
              ) : undefined}
            />
          </div>
        ))}
        {tab === 'schedule' && visibleExams.map((exam) => (
          <div
            key={exam.id}
            id={`exam-${exam.id}`}
            data-exam-card-id={exam.id}
            className={highlightExamId === exam.id
              ? 'rounded-2xl ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-50 transition'
              : 'rounded-2xl'}
          >
            <ExamScheduleCard
              exam={exam}
              footer={canEditPlans ? (
                <ExamPlanAddButton
                  examId={exam.id}
                  added={planExamIds.includes(exam.id)}
                  studentId={planStudentId}
                  onAdded={(examId) => setPlanExamIds((current) => (current.includes(examId) ? current : [...current, examId]))}
                />
              ) : undefined}
            />
          </div>
        ))}
        {tab === 'results' && <ExamResultsPanel rows={history} faculty={faculty} />}
        {tab !== 'results' && visibleExams.length === 0 && (
          <p className="py-8 text-center text-xs font-bold text-slate-500">この条件の入試方式はありません。</p>
        )}

        <footer className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
          <a
            href={officialHref}
            target="_blank"
            rel="noreferrer"
            className="block w-full rounded-2xl bg-slate-900 py-3 text-center text-sm font-black text-white"
          >
            公式入試サイトを開く
          </a>
          <p className="text-center text-[11px] font-bold text-slate-500">※出願前に必ず大学公式の募集要項をご確認ください</p>
        </footer>
      </div>
    </div>
  );
}
