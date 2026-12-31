'use client';

import { EXAM_UI, REQ_MARK_THEME, type ReqMarkKey } from '@/lib/examTheme';

const MARK_ORDER: ReqMarkKey[] = ['required', 'crossRequired', 'groupChoice', 'crossChoice'];

export default function ExamReqLegend() {
  return (
    <div className={`${EXAM_UI.subCard} px-3 py-2 flex flex-wrap gap-1.5`}>
      {MARK_ORDER.map((key) => {
        const theme = REQ_MARK_THEME[key];
        return (
          <span key={key} className={`${EXAM_UI.pillBase} ${theme.className}`}>
            {theme.shortLabel}
          </span>
        );
      })}
    </div>
  );
}
