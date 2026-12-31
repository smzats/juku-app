'use client';

import { EXAM_UI } from '@/lib/examTheme';
import type { ExamResultHistory } from '@/lib/examTypes';

function cell(value: number | null | undefined): string {
  if (value == null || Number.isNaN(Number(value))) return '—';
  return String(value);
}

export default function ExamResultsPanel({
  rows,
  faculty,
}: {
  rows: ExamResultHistory[];
  faculty: string;
}) {
  const visible = faculty === 'すべて' ? rows : rows.filter((row) => row.faculty === faculty);

  if (rows.length === 0) {
    return (
      <div className={`${EXAM_UI.card} p-4`}>
        <p className="text-sm font-bold text-slate-600">過去データ（倍率・合格最低点・偏差値）は順次公開予定です</p>
      </div>
    );
  }

  if (visible.length === 0) {
    return (
      <div className={`${EXAM_UI.card} p-4`}>
        <p className="text-sm font-bold text-slate-600">この学部の過去データはありません。</p>
      </div>
    );
  }

  return (
    <div className={`${EXAM_UI.card} overflow-hidden`}>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-[11px]">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              {['年度', '学部', '学科', '方式', '志願者数', '受験者数', '合格者数', '実質倍率', '合格最低点', 'B判定偏差値'].map((label) => (
                <th key={label} className="px-2 py-2 font-bold whitespace-nowrap">{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className="border-t border-slate-100 text-slate-800">
                <td className="px-2 py-2 font-bold whitespace-nowrap">{row.fiscal_year}</td>
                <td className="px-2 py-2 whitespace-nowrap">{row.faculty || '—'}</td>
                <td className="px-2 py-2 whitespace-nowrap">{row.department || '—'}</td>
                <td className="px-2 py-2 whitespace-nowrap">{row.method_name || '—'}</td>
                <td className="px-2 py-2 whitespace-nowrap">{cell(row.applicants)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{cell(row.examinees)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{cell(row.passed)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{cell(row.competition_ratio)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{cell(row.min_score)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{cell(row.hensachi_b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
