'use client';

import { useEffect, useMemo, useState } from 'react';
import ExamStudentHub from '@/components/ExamStudentHub';
import ExamInterviewEditor from '@/components/exams/ExamInterviewEditor';
import ExamMyCalendar from '@/components/exams/ExamMyCalendar';
import ExamRequiredSubjects from '@/components/exams/ExamRequiredSubjects';
import ExamUniversityDetail, { type ExamUniversityDetailFocus } from '@/components/ExamUniversityDetail';
import ExamUniversitySearch from '@/components/ExamUniversitySearch';
import { downloadExamCsv, fetchExamApi } from '@/lib/examClient';
import { EXAM_UI } from '@/lib/examTheme';
import type { StudentExamPlanView } from '@/lib/examTypes';

type PlanStudentSummary = {
  id: string;
  name: string;
  plan_count: number;
  unverified_count: number;
};

type StudentsResponse = {
  students: PlanStudentSummary[];
  role?: string;
  viewer_campus?: string;
  campuses?: string[];
};

type BoardView = 'calendar' | 'edit' | 'subjects';

const VIEW_TABS: Array<{ id: BoardView; label: string }> = [
  { id: 'calendar', label: '受験カレンダー' },
  { id: 'edit', label: '志望校一覧・編集ボード' },
  { id: 'subjects', label: '必要科目サマリー' },
];

export default function ExamInterviewBoard() {
  const [students, setStudents] = useState<PlanStudentSummary[]>([]);
  const [role, setRole] = useState('');
  const [viewerCampus, setViewerCampus] = useState('');
  const [campuses, setCampuses] = useState<string[]>([]);
  const [exportCampus, setExportCampus] = useState('ALL');
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [plans, setPlans] = useState<StudentExamPlanView[]>([]);
  const [view, setView] = useState<BoardView>('calendar');
  const [focusedPlanId, setFocusedPlanId] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchUniversityId, setSearchUniversityId] = useState('');
  const [calendarDetail, setCalendarDetail] = useState<{ universityId: string; focus: ExamUniversityDetailFocus } | null>(null);
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [error, setError] = useState('');
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [loadingPlans, setLoadingPlans] = useState(false);

  const selected = students.find((student) => student.id === selectedId) || null;
  const filteredStudents = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return students;
    return students.filter((student) => student.name.toLowerCase().includes(needle) || student.id.toLowerCase().includes(needle));
  }, [query, students]);
  const verifiedCount = plans.filter((plan) => plan.is_verified_official).length;

  const loadStudents = () => {
    setLoadingStudents(true);
    void fetchExamApi<StudentsResponse>('/api/exams/plans/students')
      .then((payload) => {
        setStudents(Array.isArray(payload.students) ? payload.students : []);
        setRole(payload.role || '');
        setViewerCampus(payload.viewer_campus || '');
        setCampuses(Array.isArray(payload.campuses) ? payload.campuses : []);
      })
      .catch((loadError) => {
        setStudents([]);
        setError(loadError instanceof Error ? loadError.message : '生徒一覧を取得できませんでした。');
      })
      .finally(() => setLoadingStudents(false));
  };

  const loadPlans = (studentId: string) => {
    if (!studentId) {
      setPlans([]);
      return;
    }
    setLoadingPlans(true);
    setError('');
    void fetchExamApi<{ plans: StudentExamPlanView[] }>(`/api/exams/plans?studentId=${encodeURIComponent(studentId)}`)
      .then((payload) => setPlans(Array.isArray(payload.plans) ? payload.plans : []))
      .catch((loadError) => {
        setPlans([]);
        setError(loadError instanceof Error ? loadError.message : '受験プランを取得できませんでした。');
      })
      .finally(() => setLoadingPlans(false));
  };

  useEffect(() => {
    document.body.classList.add('exam-interview-print-scope');
    loadStudents();
    return () => {
      document.body.classList.remove('exam-interview-print-scope');
    };
  }, []);

  useEffect(() => {
    loadPlans(selectedId);
    setView('calendar');
    setFocusedPlanId('');
    setCalendarDetail(null);
  }, [selectedId]);

  const syncPlans = (nextPlans: StudentExamPlanView[]) => {
    setPlans(nextPlans);
    loadStudents();
  };

  const exportCsv = () => {
    setExporting(true);
    setError('');
    const params = new URLSearchParams();
    if (role === 'admin') params.set('campus', exportCampus);
    if (includeEmpty) params.set('includeEmpty', '1');
    const path = `/api/exams/plans/export${params.toString() ? `?${params.toString()}` : ''}`;
    void downloadExamCsv(path)
      .then(({ blob, filename, rowCount }) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        if (rowCount === 0) setError('出力対象の受験プランはありません。ヘッダー行のみのCSVを保存しました。');
      })
      .catch((exportError) => {
        setError(exportError instanceof Error ? exportError.message : 'CSVを出力できませんでした。');
      })
      .finally(() => setExporting(false));
  };

  return (
    <div className={interviewOpen
      ? 'exam-interview-board exam-interview-screen-open flex min-h-[70vh] gap-4 print:block print:h-auto print:max-h-none print:overflow-visible'
      : 'exam-interview-board flex min-h-[70vh] gap-4 print:block print:h-auto print:max-h-none print:overflow-visible'}>
      <aside className={`exam-interview-no-print print:hidden ${EXAM_UI.card} flex w-64 shrink-0 flex-col overflow-hidden`}>
        <div className="space-y-2 border-b border-slate-200 p-3">
          <p className="text-xs font-black text-slate-800">生徒セレクター</p>
          <button
            type="button"
            disabled={exporting}
            onClick={exportCsv}
            className="w-full rounded-xl bg-slate-800 px-3 py-2 text-[11px] font-black text-white disabled:opacity-60"
          >
            受験・合否CSV出力
          </button>
          {role === 'admin' ? (
            <select
              value={exportCampus}
              onChange={(event) => setExportCampus(event.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-bold text-slate-800"
            >
              <option value="ALL">全校舎</option>
              {campuses.map((campus) => (
                <option key={campus} value={campus}>{campus}</option>
              ))}
            </select>
          ) : (
            <p className="text-[10px] font-bold text-slate-500">担当校舎: {viewerCampus || '未設定'}</p>
          )}
          <label className="flex items-center gap-2 text-[10px] font-bold text-slate-600">
            <input type="checkbox" checked={includeEmpty} onChange={(event) => setIncludeEmpty(event.target.checked)} />
            プラン0件の生徒も含める
          </label>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="氏名・IDで検索"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loadingStudents && <p className="px-2 py-4 text-center text-[11px] font-bold text-slate-400">読み込み中...</p>}
          {filteredStudents.map((student) => (
            <button
              key={student.id}
              type="button"
              onClick={() => setSelectedId(student.id)}
              className={selectedId === student.id
                ? 'mb-1 w-full rounded-xl bg-slate-900 px-3 py-2 text-left text-white'
                : 'mb-1 w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50'}
            >
              <span className="block truncate text-xs font-black">{student.name}</span>
              <span className={selectedId === student.id ? 'block text-[10px] font-bold text-slate-300' : 'block text-[10px] font-bold text-slate-400'}>
                {student.id} ・ プラン {student.plan_count}件
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section className="min-w-0 flex-1 space-y-3">
        {!selected && (
          <div className={`${EXAM_UI.card} p-8 text-center text-xs font-bold text-slate-500`}>
            左の一覧から生徒を選ぶと、三者面談ボードを表示します。
          </div>
        )}

        {selected && (
          <>
            <div className={`${EXAM_UI.card} flex flex-wrap items-center gap-3 p-4`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-black text-slate-900">{selected.name}</p>
                <p className="text-[11px] font-bold text-slate-500">
                  ID {selected.id} ・ 登録 {plans.length}件 ・ 確認済 {verifiedCount} / {plans.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSearchUniversityId('');
                  setSearchOpen(true);
                }}
                className="exam-interview-no-print print:hidden rounded-xl bg-emerald-600 px-3 py-2 text-xs font-black text-white"
              >
                + 大学を検索して追加
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="exam-interview-no-print print:hidden rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700"
              >
                面談シートを印刷
              </button>
              <button
                type="button"
                onClick={() => setInterviewOpen(true)}
                className="exam-interview-no-print print:hidden rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white"
              >
                面談用画面
              </button>
            </div>

            <div className="exam-interview-no-print flex flex-wrap gap-2">
              {VIEW_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setView(tab.id);
                    setCalendarDetail(null);
                  }}
                  className={view === tab.id
                    ? 'rounded-full border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-black text-white'
                    : 'rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-600'}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {error && <p className="text-xs font-bold text-red-700">{error}</p>}
            {loadingPlans && <p className="text-xs font-bold text-slate-400">受験プランを読み込み中...</p>}

            {view === 'calendar' && !loadingPlans && (
              calendarDetail ? (
                <ExamUniversityDetail
                  universityId={calendarDetail.universityId}
                  embedded
                  planStudentId={selected.id}
                  focus={calendarDetail.focus}
                  onBack={() => setCalendarDetail(null)}
                />
              ) : (
                <ExamMyCalendar
                  plans={plans}
                  studentId={selected.id}
                  wide
                  onChanged={(plan) => setPlans((current) => current.map((item) => (item.id === plan.id ? plan : item)))}
                  onDeleted={(planId, nextPlans) => {
                    if (nextPlans) setPlans(nextPlans);
                    else setPlans((current) => current.filter((item) => item.id !== planId));
                    loadStudents();
                  }}
                  onPlansSync={syncPlans}
                  onOpenExamDetail={(universityId, focus) => setCalendarDetail({ universityId, focus })}
                />
              )
            )}
            {view === 'edit' && (
              <ExamInterviewEditor
                plans={plans}
                studentId={selected.id}
                focusedPlanId={focusedPlanId}
                onPlansSync={syncPlans}
              />
            )}
            {view === 'subjects' && <ExamRequiredSubjects plans={plans} layout="split" />}
          </>
        )}
      </section>

      {searchOpen && selected && (
        <div className="exam-interview-no-print fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-6">
          <div className={`${EXAM_UI.card} my-4 w-full max-w-3xl p-4`}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-sm font-black text-slate-900">{selected.name} の受験プランへ追加</p>
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(false);
                  loadPlans(selected.id);
                  loadStudents();
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-600"
              >
                閉じる
              </button>
            </div>
            <ExamUniversitySearch
              returnTarget="staff"
              planStudentId={selected.id}
              selectedUniversityId={searchUniversityId}
              onOpenUniversity={setSearchUniversityId}
              onCloseUniversity={() => setSearchUniversityId('')}
            />
          </div>
        </div>
      )}

      {interviewOpen && selected && (
        <div className="exam-interview-screen fixed inset-0 z-50 overflow-y-auto bg-slate-50 print:static print:h-auto print:max-h-none print:overflow-visible">
          <div className="sticky top-0 z-50 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 print:static">
            <p className="truncate text-sm font-black text-slate-900">{selected.name} の面談用画面</p>
            <button
              type="button"
              onClick={() => {
                setInterviewOpen(false);
                loadPlans(selected.id);
                loadStudents();
              }}
              className="exam-interview-no-print print:hidden rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-700"
            >
              ← 管理画面に戻る
            </button>
          </div>
          <div className="px-4 py-4">
            <ExamStudentHub planStudentId={selected.id} embedded wide />
          </div>
        </div>
      )}
    </div>
  );
}
