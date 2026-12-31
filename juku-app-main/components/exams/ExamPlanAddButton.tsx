'use client';

import { useState } from 'react';
import { mutateExamApi } from '@/lib/examClient';

export default function ExamPlanAddButton({
  examId,
  added,
  studentId = '',
  onAdded,
}: {
  examId: string;
  added: boolean;
  studentId?: string;
  onAdded: (examId: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  if (added) {
    return (
      <p className="rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-center text-xs font-black text-slate-600">
        ✓ 追加済
      </p>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void mutateExamApi<{ plan: { exam_id: string } }>(
          '/api/exams/plans',
          'POST',
          studentId ? { exam_id: examId, student_id: studentId } : { exam_id: examId },
        )
          .then(() => onAdded(examId))
          .catch((error) => {
            window.alert(error instanceof Error ? error.message : '受験プランへ追加できませんでした。');
          })
          .finally(() => setBusy(false));
      }}
      className="w-full rounded-xl bg-emerald-600 px-3 py-2 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-60"
    >
      ↑ 受験プランに追加
    </button>
  );
}
