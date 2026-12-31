'use client';

import { useMemo, useState } from 'react';
import { buildRequiredSubjects } from '@/lib/examRequiredSubjects';
import { EXAM_UI, REQ_MARK_THEME, SUBJECT_THEME } from '@/lib/examTheme';
import type { StudentExamPlanView } from '@/lib/examTypes';

export default function ExamRequiredSubjects({
  plans,
  layout = 'stack',
}: {
  plans: StudentExamPlanView[];
  layout?: 'stack' | 'split';
}) {
  const [excludeFailed, setExcludeFailed] = useState(true);
  const targetPlans = useMemo(
    () => (excludeFailed ? plans.filter((plan) => plan.status !== '不合格') : plans),
    [excludeFailed, plans],
  );
  const summary = useMemo(() => buildRequiredSubjects(targetPlans), [targetPlans]);

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
        <input type="checkbox" checked={excludeFailed} onChange={(event) => setExcludeFailed(event.target.checked)} />
        不合格の方式を除外する
      </label>

      {targetPlans.length === 0 && (
        <p className="py-6 text-center text-xs font-bold text-slate-500">集計できる受験プランがありません。</p>
      )}

      <div className={layout === 'split' ? 'grid grid-cols-2 gap-3' : 'space-y-3'}>
      {(['ct', 'indiv'] as const).map((kind) => {
        const rows = summary.rows.filter((row) => row.examKind === kind);
        if (rows.length === 0) return layout === 'split' ? (
          <section key={kind} className={`${EXAM_UI.card} space-y-2 p-3`}>
            <h3 className="text-xs font-black text-slate-800">{kind === 'ct' ? '共通テスト' : '個別学力検査（2次・独自）'}</h3>
            <p className="py-4 text-center text-xs font-bold text-slate-500">該当する方式はありません。</p>
          </section>
        ) : null;
        return (
          <section key={kind} className={`${EXAM_UI.card} space-y-2 p-3`}>
            <h3 className="text-xs font-black text-slate-800">{kind === 'ct' ? '共通テスト' : '個別学力検査（2次・独自）'}</h3>
            {rows.map((row) => (
              <div key={row.key} className={`${EXAM_UI.subCard} space-y-1.5 p-2.5`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${SUBJECT_THEME[row.subjectKey].badge}`}>
                    {row.label}
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">{row.sources.length}方式</span>
                </div>
                {row.items.length > 0 && (
                  <ul className="space-y-1">
                    {row.items.map((item) => (
                      <li key={item} className="text-[11px] font-bold text-slate-700">{item}</li>
                    ))}
                  </ul>
                )}
                <div className="space-y-1">
                  {row.sources.map((source) => (
                    <p key={`${source.planId}-${source.markRaw}`} className="text-[11px] font-bold text-slate-600">
                      {source.universityName} / {source.faculty} / {source.methodName}
                      {source.mark ? `  ${REQ_MARK_THEME[source.mark].shortLabel}` : source.markRaw ? `  ${source.markRaw}` : ''}
                    </p>
                  ))}
                </div>
              </div>
            ))}
          </section>
        );
      })}
      </div>

      {summary.remarksOnly.length > 0 && (
        <section className={`${EXAM_UI.card} space-y-2 p-3`}>
          <h3 className="text-xs font-black text-slate-800">備考のみの方式</h3>
          {summary.remarksOnly.map((row) => (
            <div key={`${row.planId}-${row.examKind}`} className={`${EXAM_UI.subCard} p-2.5`}>
              <p className="text-[11px] font-black text-slate-800">
                {row.universityName} / {row.methodName} / {row.examKind === 'ct' ? '共通テスト' : '個別'}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[11px] font-bold text-slate-600">{row.remarks}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
