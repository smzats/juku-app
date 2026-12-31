'use client';

import { EXAM_UI, SELECTION_TYPE_THEME } from '@/lib/examTheme';
import { displayRaw, text } from '@/components/exams/examDisplay';
import { isSelectionType, type UniversityExam } from '@/lib/examTypes';

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className={`${EXAM_UI.subCard} px-2.5 py-2`}>
      <p className="text-[10px] font-bold text-slate-500">{label}</p>
      <p className="mt-0.5 text-xs font-bold text-slate-800 whitespace-pre-wrap leading-snug">{value}</p>
    </div>
  );
}

export default function ExamScheduleCard({ exam }: { exam: UniversityExam }) {
  const typeTheme = isSelectionType(exam.selection_type)
    ? SELECTION_TYPE_THEME[exam.selection_type]
    : SELECTION_TYPE_THEME['一般'];
  const period = `[${displayRaw(exam.app_start_raw)}〜${displayRaw(exam.app_deadline_raw)}]`;

  return (
    <article className={`${EXAM_UI.card} p-3 space-y-2`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-black text-slate-900 truncate">
            {exam.faculty || '学部未設定'}{exam.department ? ` / ${exam.department}` : ''}
          </p>
          <p className="mt-0.5 text-xs font-bold text-slate-600">{exam.method_name || exam.schedule_name || exam.selection_type}</p>
        </div>
        <span className={`${EXAM_UI.pillBase} ${typeTheme.badge}`}>{exam.selection_type}</span>
      </div>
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
    </article>
  );
}
