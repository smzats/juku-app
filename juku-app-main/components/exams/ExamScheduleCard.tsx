'use client';

import type { ReactNode } from 'react';
import { EXAM_UI } from '@/lib/examTheme';
import { capacityBadgeLabel, displayRaw, text } from '@/components/exams/examDisplay';
import type { UniversityExam } from '@/lib/examTypes';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className={`${EXAM_UI.subCard} px-2.5 py-2`}>
      <p className="text-[10px] font-bold text-slate-500">{label}</p>
      <p className="mt-0.5 text-xs font-bold text-slate-800 whitespace-pre-wrap leading-snug">{value}</p>
    </div>
  );
}

export default function ExamScheduleCard({ exam, footer }: { exam: UniversityExam; footer?: ReactNode }) {
  const period = `[${displayRaw(exam.app_start_raw)}〜${displayRaw(exam.app_deadline_raw)}]`;
  const capacityLabel = capacityBadgeLabel(exam.capacity);

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="bg-slate-900 px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 rounded-md bg-slate-700/90 px-2 py-0.5 text-[11px] font-bold text-white">
              {exam.faculty || '学部未設定'}
            </span>
            {text(exam.department) ? <span className="truncate text-xs text-slate-300">{exam.department}</span> : null}
          </div>
          {capacityLabel ? (
            <span className="shrink-0 rounded-full border border-slate-600 bg-slate-800 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
              {capacityLabel}
            </span>
          ) : null}
        </div>
        <h3 className="mt-1.5 text-base font-extrabold leading-snug text-white">
          {exam.method_name || exam.schedule_name || exam.selection_type}
        </h3>
      </div>
      <div className="space-y-2 p-3">
        <div className="grid grid-cols-2 gap-1.5">
          <Field label="出願期間" value={period} />
          <Field label="締切基準" value={displayRaw(exam.deadline_rule)} />
          <Field label="試験日1次" value={displayRaw(exam.exam_date_1_raw)} />
          <Field label="試験日2次" value={displayRaw(exam.exam_date_2_raw)} />
          <Field label="合格発表日" value={displayRaw(exam.result_date_raw)} />
          <Field label="1次手続締切［入学金等］" value={displayRaw(exam.procedure_1_raw)} />
          <div className="col-span-2">
            <Field label="2次手続締切［授業料等・追加合格］" value={displayRaw(exam.procedure_2_raw)} />
          </div>
          {text(exam.schedule_remarks) && (
            <div className="col-span-2">
              <Field label="日程備考" value={exam.schedule_remarks} />
            </div>
          )}
        </div>
        {footer ? <div className="border-t border-slate-200 pt-2">{footer}</div> : null}
      </div>
    </article>
  );
}
