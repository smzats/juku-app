'use client';

import { useEffect, useState } from 'react';
import { hasCustomAdjustment, planShortLabel, resolvePlanDates } from '@/lib/examPlanCalendar';
import { mutateExamApi } from '@/lib/examClient';
import { EXAM_UI, PLAN_STATUS_THEME } from '@/lib/examTheme';
import {
  EXAM_PLAN_STATUSES,
  planOfficialHref,
  type ExamPlanCustomDates,
  type ExamPlanStatus,
  type StudentExamPlanView,
} from '@/lib/examTypes';

const DATE_FIELDS: Array<{ key: keyof ExamPlanCustomDates; label: string }> = [
  { key: 'app_deadline_date', label: '出願締切' },
  { key: 'exam_date_1', label: '試験日1次' },
  { key: 'exam_date_2', label: '試験日2次' },
  { key: 'result_date', label: '合格発表1次' },
  { key: 'result_date_2', label: '合格発表2次' },
  { key: 'procedure_1_date', label: '1次手続締切' },
  { key: 'procedure_2_date', label: '2次手続締切' },
];

function PlanEditorCard({
  plan,
  displayPriority,
  planCount,
  studentId,
  focused,
  onPlansSync,
}: {
  plan: StudentExamPlanView;
  displayPriority: number;
  planCount: number;
  studentId: string;
  focused: boolean;
  onPlansSync: (plans: StudentExamPlanView[]) => void;
}) {
  const dates = resolvePlanDates(plan);
  const [datesOpen, setDatesOpen] = useState(focused);
  const [studentMemo, setStudentMemo] = useState(plan.student_memo);
  const [teacherMemo, setTeacherMemo] = useState(plan.teacher_memo);
  const [customDates, setCustomDates] = useState<ExamPlanCustomDates>(plan.custom_dates || {});
  const [shortLabel, setShortLabel] = useState(plan.custom_dates?.short_label || '');
  const [saving, setSaving] = useState(false);
  const officialHref = planOfficialHref(plan.university.name, plan.university.official_exam_url, plan.exam.custom_url);
  const rankOptions = Array.from({ length: planCount }, (_, index) => index + 1);

  useEffect(() => {
    setStudentMemo(plan.student_memo);
    setTeacherMemo(plan.teacher_memo);
    setCustomDates(plan.custom_dates || {});
    setShortLabel(plan.custom_dates?.short_label || '');
  }, [plan]);

  useEffect(() => {
    if (focused) setDatesOpen(true);
  }, [focused]);

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      const payload = await mutateExamApi<{ plans?: StudentExamPlanView[] }>(
        `/api/exams/plans/${plan.id}`,
        'PATCH',
        { ...patch, student_id: studentId },
      );
      if (Array.isArray(payload.plans)) onPlansSync(payload.plans);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '受験プランを更新できませんでした。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <article
      id={`interview-plan-${plan.id}`}
      className={focused
        ? `${EXAM_UI.card} exam-print-avoid-break overflow-hidden ring-2 ring-slate-900/20 print:break-inside-avoid print:overflow-visible`
        : `${EXAM_UI.card} exam-print-avoid-break overflow-hidden print:break-inside-avoid print:overflow-visible`}
    >
      <div className="flex flex-wrap items-start gap-2 px-3 py-3">
        <span className="rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-black text-white">{displayPriority}</span>
        <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-black tracking-tighter text-slate-800">
          {planShortLabel(plan)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-black text-slate-900">{plan.university.name}</p>
          <p className="truncate text-[11px] font-bold text-slate-500">
            {plan.exam.faculty}{plan.exam.department ? ` / ${plan.exam.department}` : ''} / {plan.exam.method_name || plan.exam.selection_type}
          </p>
        </div>
        <span className={`${EXAM_UI.pillBase} ${PLAN_STATUS_THEME[plan.status]}`}>{plan.status}</span>
        {hasCustomAdjustment(plan) && (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">調整済</span>
        )}
      </div>

      <div className="space-y-3 border-t border-slate-200 px-3 py-3">
        <div className="grid grid-cols-4 gap-2">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-500">志望順位</span>
            <select
              value={displayPriority}
              disabled={saving}
              onChange={(event) => { void save({ priority: Number(event.target.value) }); }}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-2 py-2 text-xs font-bold text-slate-800"
            >
              {rankOptions.map((rank) => (
                <option key={rank} value={rank}>{rank}位</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-500">ステータス</span>
            <select
              value={plan.status}
              disabled={saving}
              onChange={(event) => { void save({ status: event.target.value as ExamPlanStatus }); }}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-2 py-2 text-xs font-bold text-slate-800"
            >
              {EXAM_PLAN_STATUSES.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-500">カレンダー表示名</span>
            <input
              value={shortLabel}
              maxLength={8}
              onChange={(event) => setShortLabel(event.target.value)}
              onBlur={() => { void save({ custom_dates: { ...customDates, short_label: shortLabel.trim() || null } }); }}
              placeholder={planShortLabel({ ...plan, custom_dates: { ...plan.custom_dates, short_label: null } })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
            />
          </label>
          <label className="mt-5 flex items-center gap-2 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={plan.is_verified_official}
              disabled={saving}
              onChange={(event) => { void save({ is_verified_official: event.target.checked }); }}
            />
            公式要項で確認済み
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[10px] font-bold text-slate-500">生徒メモ</span>
            <textarea
              value={studentMemo}
              onChange={(event) => setStudentMemo(event.target.value)}
              rows={3}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
            />
          </label>
          <label className="block">
            <span className="text-[10px] font-bold text-slate-500">面談・講師メモ</span>
            <textarea
              value={teacherMemo}
              onChange={(event) => setTeacherMemo(event.target.value)}
              rows={3}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => { void save({ student_memo: studentMemo, teacher_memo: teacherMemo }); }}
          className="exam-interview-no-print rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white"
        >
          メモを保存
        </button>

        <button
          type="button"
          onClick={() => setDatesOpen((current) => !current)}
          className="exam-interview-no-print text-xs font-black text-slate-600"
        >
          {datesOpen ? 'カスタム日程 ▴' : 'カスタム日程 ▾'}
        </button>
        {datesOpen && (
          <div className="space-y-2">
            <div className="grid grid-cols-4 gap-1.5">
              {DATE_FIELDS.map((field) => (
                <label key={field.key} className="block">
                  <span className="text-[10px] font-bold text-slate-500">{field.label}</span>
                  <input
                    type="date"
                    value={typeof customDates[field.key] === 'string' ? customDates[field.key] || '' : ''}
                    onChange={(event) => setCustomDates((current) => ({ ...current, [field.key]: event.target.value || null }))}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-bold text-slate-800"
                  />
                </label>
              ))}
            </div>
            <p className="text-[10px] font-bold text-slate-400">
              現在の参照日: 試験 {dates.exam_date_1 || '—'} / 発表 {dates.result_date || '—'}
              {dates.result_date_2 ? ` / 2次発表 ${dates.result_date_2}` : ''}
            </p>
            <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
              <p className="text-[10px] font-bold text-slate-500">公式日程の原文</p>
              <p className="text-[10px] font-bold leading-relaxed text-slate-600">試験日1次: {plan.exam.exam_date_1_raw || '—'}</p>
              <p className="text-[10px] font-bold leading-relaxed text-slate-600">試験日2次: {plan.exam.exam_date_2_raw || '—'}</p>
              <p className="text-[10px] font-bold leading-relaxed text-slate-600">合格発表: {plan.exam.result_date_raw || '—'}</p>
              <p className="whitespace-pre-wrap text-[10px] font-bold leading-relaxed text-slate-600">備考: {plan.exam.schedule_remarks || '—'}</p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => { void save({ custom_dates: { ...customDates, short_label: shortLabel.trim() || null } }); }}
              className="exam-interview-no-print rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700"
            >
              カスタム日程を保存
            </button>
          </div>
        )}

        <div className="exam-interview-no-print flex flex-wrap gap-2">
          <a
            href={officialHref}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700"
          >
            公式一次情報を開く
          </a>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              if (!window.confirm('この受験プランを削除しますか？')) return;
              void mutateExamApi<{ plans?: StudentExamPlanView[] }>(
                `/api/exams/plans/${plan.id}?student_id=${encodeURIComponent(studentId)}`,
                'DELETE',
              )
                .then((payload) => {
                  if (Array.isArray(payload.plans)) onPlansSync(payload.plans);
                })
                .catch((error) => {
                  window.alert(error instanceof Error ? error.message : '受験プランを削除できませんでした。');
                });
            }}
            className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-black text-red-700"
          >
            削除
          </button>
        </div>
      </div>
    </article>
  );
}

export default function ExamInterviewEditor({
  plans,
  studentId,
  focusedPlanId,
  onPlansSync,
}: {
  plans: StudentExamPlanView[];
  studentId: string;
  focusedPlanId: string;
  onPlansSync: (plans: StudentExamPlanView[]) => void;
}) {
  const ordered = [...plans].sort((a, b) => a.priority - b.priority || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  if (ordered.length === 0) {
    return <p className="py-10 text-center text-xs font-bold text-slate-500">登録中の受験校がありません。右上から大学を追加できます。</p>;
  }
  return (
    <div className="space-y-3">
      {ordered.map((plan, index) => (
        <PlanEditorCard
          key={plan.id}
          plan={plan}
          displayPriority={index + 1}
          planCount={ordered.length}
          studentId={studentId}
          focused={focusedPlanId === plan.id}
          onPlansSync={onPlansSync}
        />
      ))}
    </div>
  );
}
