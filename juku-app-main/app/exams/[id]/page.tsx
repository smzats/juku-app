'use client';

import React from 'react';
import ExamAccessGate from '@/components/ExamAccessGate';
import ExamUniversityDetail from '@/components/ExamUniversityDetail';
import { EXAM_UI } from '@/lib/examTheme';

export default function ExamUniversityPage({ params }: { params: { id: string } }) {
  return (
    <ExamAccessGate>
      <div className={`min-h-screen ${EXAM_UI.pageBg} font-sans text-slate-800 antialiased`}>
        <ExamUniversityDetail universityId={params.id} />
      </div>
    </ExamAccessGate>
  );
}
