'use client';

import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { GripVertical } from '@/components/exams/icons';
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

export default function ExamPlanCard({
  plan,
  displayPriority,
  planCount,
  dragging = false,
  studentId = '',
  onChanged,
  onDeleted,
  onPlansSync,
  onPriorityChange,
  onDragHandlePointerDown,
}: {
  plan: StudentExamPlanView;
  displayPriority: number;
  planCount: number;
  dragging?: boolean;
  studentId?: string;
  onChanged: (plan: StudentExamPlanView) => void;
  onDeleted: (planId: string, plans?: StudentExamPlanView[]) => void;
  onPlansSync: (plans: StudentExamPlanView[]) => void;
  onPriorityChange: (priority: number) => void;
  onDragHandlePointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
}) {
  const dates = resolvePlanDates(plan);
  const [open, setOpen] = useState(false);
  const [studentMemo, setStudentMemo] = useState(plan.student_memo);
  const [teacherMemo, setTeacherMemo] = useState(plan.teacher_memo);
  const [customDates, setCustomDates] = useState<ExamPlanCustomDates>(plan.custom_dates || {});
  const [shortLabel, setShortLabel] = useState(plan.custom_dates?.short_label || '');
  const [saving, setSaving] = useState(false);
  const officialHref = planOfficialHref(plan.university.name, plan.university.official_exam_url, plan.exam.custom_url);
  const adjusted = hasCustomAdjustment(plan);
  const rankOptions = Array.from({ length: planCount }, (_, index) => index + 1);

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      const payload = await mutateExamApi<{ plan: StudentExamPlanView; plans?: StudentExamPlanView[] }>(
        `/api/exams/plans/${plan.id}`,
        'PATCH',
        studentId ? { ...patch, student_id: studentId } : patch,
      );
      if (Array.isArray(payload.plans)) onPlansSync(payload.plans);
      else if (payload.plan) onChanged(payload.plan);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '受験プランを更新できませんでした。');
    } finally {
      setSaving(false);
    }
  };

  return (
    <article
      data-plan-card-id={plan.id}
      className={dragging
        ? `${EXAM_UI.card} exam-print-avoid-break overflow-hidden shadow-lg ring-2 ring-slate-900/20 print:break-inside-avoid print:overflow-visible`
        : `${EXAM_UI.card} exam-print-avoid-break overflow-hidden print:break-inside-avoid print:overflow-visible`}
    >
      <div className="flex w-full items-start">
        <button
          type="button"
          aria-label="並び替え"
          onPointerDown={(event) => {
            setOpen(false);
            onDragHandlePointerDown(event);
          }}
          className="mt-1.5 ml-1 flex h-9 w-8 shrink-0 touch-none select-none cursor-grab items-center justify-center text-slate-400 active:cursor-grabbing print:hidden"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          className="flex min-w-0 flex-1 items-start gap-2 py-2 pr-3 text-left"
        >
          <span className="mt-0.5 shrink-0 rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] font-black text-white">
            {displayPriority}
          </span>
          <span className="mt-0.5 shrink-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-black tracking-tighter text-slate-800">
            {planShortLabel(plan)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-black text-slate-900">{plan.university.name}</span>
            <span className="mt-0.5 block truncate text-[11px] font-bold text-slate-500">
              {plan.exam.faculty}{plan.exam.department ? ` / ${plan.exam.department}` : ''} / {plan.exam.method_name || plan.exam.selection_type}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-1">
            <span className={`${EXAM_UI.pillBase} ${PLAN_STATUS_THEME[plan.status]}`}>{plan.status}</span>
            {adjusted && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">調整済</span>
            )}
            <span className="text-[10px] font-black text-slate-500 print:hidden">{open ? '日程・メモ ▴' : '日程・メモ ▾'}</span>
          </span>
        </button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-slate-200 px-3 py-3">
          <div className="grid grid-cols-2 gap-2">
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
              <span className="text-[10px] font-bold text-slate-500">志望順位</span>
              <select
                value={displayPriority}
                disabled={saving}
                onChange={(event) => onPriorityChange(Number(event.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-100 px-2 py-2 text-xs font-bold text-slate-800"
              >
                {rankOptions.map((rank) => (
                  <option key={rank} value={rank}>{rank}位</option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-[10px] font-bold text-slate-500">カレンダー表示名（4文字目安）</span>
            <input
              value={shortLabel}
              maxLength={8}
              onChange={(event) => setShortLabel(event.target.value)}
              placeholder={planShortLabel({ ...plan, custom_dates: { ...plan.custom_dates, short_label: null } })}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
            />
          </label>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <input
              type="checkbox"
              checked={plan.is_verified_official}
              disabled={saving}
              onChange={(event) => { void save({ is_verified_official: event.target.checked }); }}
            />
            公式要項で確認済み
          </label>

          <div className="space-y-1.5">
            <p className="text-[10px] font-bold text-slate-500">カスタム日程（空欄は公式日程を使用）</p>
            <div className="grid grid-cols-2 gap-1.5">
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
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700"
            >
              カスタム日程を保存
            </button>
          </div>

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
          <button
            type="button"
            disabled={saving}
            onClick={() => { void save({ student_memo: studentMemo, teacher_memo: teacherMemo }); }}
            className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white"
          >
            メモを保存
          </button>

          <a
            href={officialHref}
            target="_blank"
            rel="noreferrer"
            className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-xs font-black text-slate-700"
          >
            公式一次情報を開く
          </a>
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              if (!window.confirm('この受験プランを削除しますか？')) return;
              void mutateExamApi<{ plans?: StudentExamPlanView[] }>(
                studentId
                  ? `/api/exams/plans/${plan.id}?student_id=${encodeURIComponent(studentId)}`
                  : `/api/exams/plans/${plan.id}`,
                'DELETE',
              )
                .then((payload) => onDeleted(plan.id, payload.plans))
                .catch((error) => {
                  window.alert(error instanceof Error ? error.message : '受験プランを削除できませんでした。');
                });
            }}
            className="w-full rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-black text-red-700"
          >
            削除
          </button>
        </div>
      )}
    </article>
  );
}
