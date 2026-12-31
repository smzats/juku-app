'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ALERT_THEME } from '@/lib/examTheme';
import {
  SELECTION_TYPES,
  type CategoryFilter,
  type SelectionFilter,
} from '@/lib/examTypes';
import { fetchExamApi, mutateExamApi } from '@/lib/examClient';
import {
  MASTER_BOOL_COLUMNS,
  MASTER_DATE_COLUMNS,
  MASTER_EDITABLE_COLUMNS,
  MASTER_FIELD_LABELS,
  MASTER_PAGE_SIZE,
  MASTER_RAW_COLUMNS,
  type ExamMasterRow,
  type MasterEditableColumn,
} from '@/lib/examMasterFields';

const CATEGORY_FILTERS: CategoryFilter[] = ['すべて', '国公立', '私立'];
const SELECTION_FILTERS: SelectionFilter[] = ['すべて', ...SELECTION_TYPES];
const CATEGORY_FILTER_ACTIVE: Record<CategoryFilter, string> = {
  すべて: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-slate-900 text-white border-slate-900',
  国公立: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-blue-600 text-white border-blue-600',
  私立: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-violet-600 text-white border-violet-600',
};
const CATEGORY_FILTER_IDLE: Record<CategoryFilter, string> = {
  すべて: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
  国公立: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100',
  私立: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100',
};
const SELECTION_FILTER_ACTIVE: Record<SelectionFilter, string> = {
  すべて: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-slate-900 text-white border-slate-900',
  一般: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-indigo-600 text-white border-indigo-600',
  共テ利用: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-teal-600 text-white border-teal-600',
  総合型: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-amber-600 text-white border-amber-600',
  学校推薦型: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-emerald-600 text-white border-emerald-600',
};
const SELECTION_FILTER_IDLE: Record<SelectionFilter, string> = {
  すべて: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-white text-slate-600 border-slate-200 hover:bg-slate-50',
  一般: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100',
  共テ利用: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100',
  総合型: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100',
  学校推薦型: 'shrink-0 cursor-pointer rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
};

type DraftMap = Record<string, Partial<Record<MasterEditableColumn, string | boolean | number | null>>>;

type ChangeLogEntry = {
  at: string;
  examId: string;
  university: string;
  faculty: string;
  department: string;
  method: string;
  field: string;
  before: string;
  after: string;
};

type DiffItem = {
  examId: string;
  label: string;
  field: MasterEditableColumn;
  fieldLabel: string;
  before: string;
  after: string;
};

type ListResponse = {
  rows: ExamMasterRow[];
  total: number;
  page: number;
  page_size: number;
  fiscal_years: number[];
};

type PatchResponse = {
  before: ExamMasterRow;
  after: ExamMasterRow;
};

function displayValue(value: unknown): string {
  if (value == null || value === '') return '（空）';
  if (value === true) return 'はい';
  if (value === false) return 'いいえ';
  return String(value);
}

function sameValue(a: unknown, b: unknown): boolean {
  const left = a == null || a === '' ? null : a;
  const right = b == null || b === '' ? null : b;
  return left === right || String(left) === String(right);
}

function currentValue(row: ExamMasterRow, draft: DraftMap, field: MasterEditableColumn): string | boolean | number | null {
  const drafted = draft[row.id]?.[field];
  if (drafted !== undefined) return drafted;
  return row[field];
}

function csvCell(value: unknown): string {
  let cell = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(cell)) cell = `'${cell}`;
  if (/[",\r\n]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

function stampNow(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
}

function methodLabel(row: ExamMasterRow): string {
  return [row.schedule_name, row.method_name].filter(Boolean).join(' / ') || '方式未設定';
}

export default function ExamMasterEditor() {
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('すべて');
  const [selectionType, setSelectionType] = useState<SelectionFilter>('すべて');
  const [fiscalYear, setFiscalYear] = useState('');
  const [fiscalYears, setFiscalYears] = useState<number[]>([]);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<ExamMasterRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState<DraftMap>({});
  const [editing, setEditing] = useState<{ id: string; field: MasterEditableColumn } | null>(null);
  const [expanded, setExpanded] = useState<{ id: string; field: MasterEditableColumn } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [changeLog, setChangeLog] = useState<ChangeLogEntry[]>([]);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(queryInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const requestPath = useMemo(() => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    params.set('category', category);
    params.set('selection_type', selectionType);
    if (fiscalYear) params.set('fiscal_year', fiscalYear);
    params.set('page', String(page));
    return `/api/exams/master?${params.toString()}`;
  }, [query, category, selectionType, fiscalYear, page]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    void fetchExamApi<ListResponse>(requestPath)
      .then((payload) => {
        if (!active) return;
        setRows(Array.isArray(payload.rows) ? payload.rows : []);
        setTotal(Number(payload.total) || 0);
        setFiscalYears(Array.isArray(payload.fiscal_years) ? payload.fiscal_years : []);
      })
      .catch((loadError) => {
        if (!active) return;
        setRows([]);
        setTotal(0);
        setError(loadError instanceof Error ? loadError.message : 'マスターデータを取得できませんでした。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestPath, reloadToken]);

  const diffs = useMemo(() => {
    const items: DiffItem[] = [];
    rows.forEach((row) => {
      const draft = drafts[row.id];
      if (!draft) return;
      MASTER_EDITABLE_COLUMNS.forEach((field) => {
        if (!(field in draft)) return;
        if (sameValue(draft[field], row[field])) return;
        items.push({
          examId: row.id,
          label: `${row.university_name} / ${row.faculty || '学部未設定'} / ${methodLabel(row)}`,
          field,
          fieldLabel: MASTER_FIELD_LABELS[field],
          before: displayValue(row[field]),
          after: displayValue(draft[field]),
        });
      });
    });
    Object.keys(drafts).forEach((id) => {
      if (rows.some((row) => row.id === id)) return;
      const draft = drafts[id];
      MASTER_EDITABLE_COLUMNS.forEach((field) => {
        if (!(field in (draft || {}))) return;
        items.push({
          examId: id,
          label: `別ページの行 ${id}`,
          field,
          fieldLabel: MASTER_FIELD_LABELS[field],
          before: '（保存前の値）',
          after: displayValue(draft?.[field]),
        });
      });
    });
    return items;
  }, [drafts, rows]);

  const dirtyCount = diffs.length;
  const pageCount = Math.max(1, Math.ceil(total / MASTER_PAGE_SIZE));

  const setDraftValue = (id: string, field: MasterEditableColumn, value: string | boolean | number | null) => {
    setDrafts((current) => ({
      ...current,
      [id]: { ...current[id], [field]: value },
    }));
  };

  const cancelChanges = () => {
    setDrafts({});
    setEditing(null);
    setExpanded(null);
    setConfirmOpen(false);
  };

  const saveChanges = async () => {
    const grouped = new Map<string, Partial<Record<MasterEditableColumn, string | boolean | number | null>>>();
    diffs.forEach((diff) => {
      const next = grouped.get(diff.examId) || {};
      next[diff.field] = drafts[diff.examId]?.[diff.field] ?? null;
      grouped.set(diff.examId, next);
    });
    setSaving(true);
    setError('');
    try {
      const logs: ChangeLogEntry[] = [];
      for (const [examId, patch] of grouped.entries()) {
        const payload = await mutateExamApi<PatchResponse>(`/api/exams/master/${encodeURIComponent(examId)}`, 'PATCH', patch);
        MASTER_EDITABLE_COLUMNS.forEach((field) => {
          if (!(field in patch)) return;
          if (sameValue(payload.before[field], payload.after[field])) return;
          logs.push({
            at: stampNow(),
            examId,
            university: payload.after.university_name,
            faculty: payload.after.faculty,
            department: payload.after.department,
            method: methodLabel(payload.after),
            field: MASTER_FIELD_LABELS[field],
            before: displayValue(payload.before[field]),
            after: displayValue(payload.after[field]),
          });
        });
      }
      setChangeLog((current) => [...logs, ...current]);
      setDrafts({});
      setConfirmOpen(false);
      setEditing(null);
      setReloadToken((value) => value + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : '保存できませんでした。');
    } finally {
      setSaving(false);
    }
  };

  const downloadLog = () => {
    const header = ['日時', 'exam_id', '大学', '学部', '学科', '方式', '変更項目', '変更前', '変更後'];
    const lines = [
      header.map(csvCell).join(','),
      ...changeLog.map((item) => [item.at, item.examId, item.university, item.faculty, item.department, item.method, item.field, item.before, item.after].map(csvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ylog_exam_master_changelog_${stampNow().slice(0, 10).replace(/-/g, '')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderEditor = (row: ExamMasterRow, field: MasterEditableColumn) => {
    const value = currentValue(row, drafts, field);
    if ((MASTER_DATE_COLUMNS as readonly string[]).includes(field)) {
      return (
        <div className="flex items-center gap-1">
          <input
            type="date"
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => setDraftValue(row.id, field, event.target.value || null)}
            className="w-36 rounded border border-slate-300 bg-white px-1 py-1 text-xs"
          />
          <button
            type="button"
            onClick={() => setDraftValue(row.id, field, null)}
            className="cursor-pointer rounded border border-slate-200 px-1.5 py-1 text-[10px] font-bold text-slate-500"
          >
            クリア
          </button>
        </div>
      );
    }
    if ((MASTER_BOOL_COLUMNS as readonly string[]).includes(field)) {
      return (
        <select
          value={value === true ? 'true' : value === false ? 'false' : ''}
          onChange={(event) => {
            const next = event.target.value;
            setDraftValue(row.id, field, next === '' ? null : next === 'true');
          }}
          className="rounded border border-slate-300 bg-white px-1 py-1 text-xs"
        >
          <option value="">未設定</option>
          <option value="true">はい</option>
          <option value="false">いいえ</option>
        </select>
      );
    }
    if (field === 'min_gpa') {
      return (
        <input
          type="number"
          min="1"
          max="5"
          step="0.1"
          value={value == null ? '' : String(value)}
          onChange={(event) => setDraftValue(row.id, field, event.target.value === '' ? null : Number(event.target.value))}
          className="w-20 rounded border border-slate-300 bg-white px-1 py-1 text-xs"
        />
      );
    }
    const wide = field === 'schedule_remarks' || (MASTER_RAW_COLUMNS as readonly string[]).includes(field);
    if (wide && expanded?.id === row.id && expanded.field === field) {
      return (
        <textarea
          value={value == null ? '' : String(value)}
          onChange={(event) => setDraftValue(row.id, field, event.target.value)}
          onBlur={() => setExpanded(null)}
          rows={4}
          className="w-56 rounded border border-slate-300 bg-white px-1 py-1 text-xs"
          autoFocus
        />
      );
    }
    return (
      <input
        type="text"
        value={value == null ? '' : String(value)}
        onChange={(event) => setDraftValue(row.id, field, event.target.value)}
        onFocus={() => {
          if (wide) setExpanded({ id: row.id, field });
        }}
        className="w-36 rounded border border-slate-300 bg-white px-1 py-1 text-xs"
      />
    );
  };

  return (
    <div className="space-y-3">
      <p className="px-1 text-[11px] font-bold text-slate-500">
        マスターデータ編集モード（変更は全生徒の画面・カレンダーに反映されます）
      </p>

      <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3">
        <input
          value={queryInput}
          onChange={(event) => setQueryInput(event.target.value)}
          placeholder="大学名・学部名・学科名で検索"
          className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-800 outline-none"
        />
        <div className="flex gap-1.5 overflow-x-auto">
          {CATEGORY_FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setCategory(item);
                setPage(1);
              }}
              className={category === item ? CATEGORY_FILTER_ACTIVE[item] : CATEGORY_FILTER_IDLE[item]}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5 overflow-x-auto">
          {SELECTION_FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setSelectionType(item);
                setPage(1);
              }}
              className={selectionType === item ? SELECTION_FILTER_ACTIVE[item] : SELECTION_FILTER_IDLE[item]}
            >
              {item}
            </button>
          ))}
        </div>
        {fiscalYears.length > 0 && (
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
            年度
            <select
              value={fiscalYear}
              onChange={(event) => {
                setFiscalYear(event.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold"
            >
              <option value="">すべて</option>
              {fiscalYears.map((year) => (
                <option key={year} value={String(year)}>{year}</option>
              ))}
            </select>
          </label>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-black text-slate-500">
            {loading ? '検索中...' : `${total.toLocaleString()}件 / ${page} / ${pageCount}ページ`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-700 disabled:opacity-50"
            >
              前へ
            </button>
            <button
              type="button"
              disabled={page >= pageCount || loading}
              onClick={() => setPage((current) => current + 1)}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-700 disabled:opacity-50"
            >
              次へ
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={dirtyCount === 0 || saving}
          onClick={() => setConfirmOpen(true)}
          className="cursor-pointer rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white disabled:opacity-50"
        >
          変更を保存（{dirtyCount}件）
        </button>
        <button
          type="button"
          disabled={dirtyCount === 0 || saving}
          onClick={cancelChanges}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700 disabled:opacity-50"
        >
          変更を取り消す
        </button>
        <button
          type="button"
          disabled={changeLog.length === 0}
          onClick={downloadLog}
          title="ページをリロードすると画面上の履歴は消えます"
          className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700 disabled:opacity-50"
        >
          修正ログCSV出力
        </button>
        <p className="text-[11px] font-bold text-slate-400">ページをリロードすると画面上の履歴は消えます</p>
      </div>

      {error && <div className={`${ALERT_THEME.dangerWarning.container} p-3 text-xs font-bold`}>{error}</div>}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="min-w-max border-collapse text-left text-xs">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th className="sticky left-0 z-20 min-w-64 bg-slate-900 px-3 py-2 font-black">大学名 / 学部 / 学科 / 方式</th>
              <th className="px-3 py-2 font-black">選抜</th>
              <th className="px-3 py-2 font-black">年度</th>
              {MASTER_EDITABLE_COLUMNS.map((field) => (
                <th key={field} className="px-3 py-2 font-black whitespace-nowrap">{MASTER_FIELD_LABELS[field]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const rowDirty = MASTER_EDITABLE_COLUMNS.some((field) => field in (drafts[row.id] || {}) && !sameValue(drafts[row.id]?.[field], row[field]));
              return (
                <tr key={row.id} className={rowDirty ? 'bg-amber-50' : 'bg-white'}>
                  <td className={`sticky left-0 z-10 min-w-64 border-t border-slate-100 px-3 py-2 ${rowDirty ? 'bg-amber-50' : 'bg-white'}`}>
                    <p className="font-black text-slate-800">{row.university_name}</p>
                    <p className="text-[11px] text-slate-500">
                      {[row.faculty, row.department, methodLabel(row)].filter(Boolean).join(' / ')}
                    </p>
                    {rowDirty && <p className="mt-1 text-[10px] font-black text-amber-700">未保存の変更あり</p>}
                  </td>
                  <td className="border-t border-slate-100 px-3 py-2 whitespace-nowrap">{row.selection_type}</td>
                  <td className="border-t border-slate-100 px-3 py-2">{row.fiscal_year ?? ''}</td>
                  {MASTER_EDITABLE_COLUMNS.map((field) => {
                    const dirty = field in (drafts[row.id] || {}) && !sameValue(drafts[row.id]?.[field], row[field]);
                    const isEditing = editing?.id === row.id && editing.field === field;
                    return (
                      <td
                        key={field}
                        className={`border-t border-slate-100 px-2 py-1 align-top ${dirty ? 'bg-amber-100' : ''}`}
                        onClick={() => setEditing({ id: row.id, field })}
                      >
                        {isEditing ? renderEditor(row, field) : (
                          <button type="button" className="min-h-7 min-w-24 cursor-pointer text-left text-xs text-slate-700">
                            {displayValue(currentValue(row, drafts, field))}
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {!loading && rows.length === 0 && !error && (
        <p className="py-8 text-center text-xs font-bold text-slate-500">条件に合う入試データは見つかりませんでした。</p>
      )}

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[80vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-4 shadow-xl">
            <p className="text-sm font-black text-slate-800">変更内容の確認</p>
            <p className="mt-1 text-xs font-bold text-slate-500">内容を確認してから Supabase に反映します。</p>
            <div className="mt-3 space-y-2">
              {diffs.map((diff) => (
                <div key={`${diff.examId}-${diff.field}`} className="rounded-xl border border-slate-200 px-3 py-2 text-xs">
                  <p className="font-black text-slate-800">{diff.label}</p>
                  <p className="mt-1 text-slate-600">{diff.fieldLabel}：{diff.before} → {diff.after}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="cursor-pointer rounded-xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700"
              >
                戻る
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => { void saveChanges(); }}
                className="cursor-pointer rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white disabled:opacity-50"
              >
                {saving ? '反映中...' : 'Supabaseに反映する'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
