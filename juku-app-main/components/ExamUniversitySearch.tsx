'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { ALERT_THEME, UNIV_CATEGORY_THEME, type UniversityCategory } from '@/lib/examTheme';
import {
  SELECTION_TYPES,
  type CategoryFilter,
  type SelectionFilter,
  type UniversityListItem,
} from '@/lib/examTypes';
import ExamUniversityDetail, { type ExamDetailTab, type ExamUniversityDetailFocus } from '@/components/ExamUniversityDetail';
import ExamMasterEditor from '@/components/ExamMasterEditor';
import { fetchExamApi, rememberExamReturn } from '@/lib/examClient';

const PAGE_SIZE = 30;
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

type ListResponse = {
  universities: UniversityListItem[];
  total: number;
  limit: number;
  offset: number;
};

function categoryBadgeClass(category: string): string {
  if (category === '国立' || category === '公立' || category === '私立' || category === '準大学') {
    return UNIV_CATEGORY_THEME[category as UniversityCategory];
  }
  return UNIV_CATEGORY_THEME['準大学'];
}

export default function ExamUniversitySearch({
  returnTarget,
  selectedUniversityId = '',
  detailFocus,
  detailTab,
  onDetailTabChange,
  hideDetailTabBar = false,
  onOpenUniversity,
  onCloseUniversity,
  planStudentId = '',
  viewerRole = '',
}: {
  returnTarget: 'student' | 'staff' | 'page';
  selectedUniversityId?: string;
  detailFocus?: ExamUniversityDetailFocus;
  detailTab?: ExamDetailTab;
  onDetailTabChange?: (tab: ExamDetailTab) => void;
  hideDetailTabBar?: boolean;
  onOpenUniversity?: (id: string) => void;
  onCloseUniversity?: () => void;
  planStudentId?: string;
  viewerRole?: string;
}) {
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('すべて');
  const [selectionType, setSelectionType] = useState<SelectionFilter>('すべて');
  const [maxGpa, setMaxGpa] = useState('');
  const [heiganOnly, setHeiganOnly] = useState(false);
  const [noKyote, setNoKyote] = useState(false);
  const [universities, setUniversities] = useState<UniversityListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<'card' | 'master'>('card');
  const isAdmin = viewerRole === 'admin';

  const reverseOpen = selectionType === '総合型' || selectionType === '学校推薦型';

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(queryInput.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const requestPath = useMemo(() => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    params.set('category', category);
    params.set('selection_type', selectionType);
    if (reverseOpen && maxGpa.trim()) params.set('max_gpa', maxGpa.trim());
    if (reverseOpen && heiganOnly) params.set('heigan_only', 'true');
    if (reverseOpen && noKyote) params.set('no_kyote', 'true');
    params.set('limit', String(PAGE_SIZE));
    return params;
  }, [query, category, selectionType, reverseOpen, maxGpa, heiganOnly, noKyote]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams(requestPath);
    params.set('offset', '0');
    void fetchExamApi<ListResponse>(`/api/exams/universities?${params.toString()}`)
      .then((payload) => {
        if (!active) return;
        setUniversities(Array.isArray(payload.universities) ? payload.universities : []);
        setTotal(Number(payload.total) || 0);
      })
      .catch((loadError) => {
        if (!active) return;
        setUniversities([]);
        setTotal(0);
        setError(loadError instanceof Error ? loadError.message : '入試データを取得できませんでした。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [requestPath]);

  const loadMore = async () => {
    if (loadingMore || universities.length >= total) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams(requestPath);
      params.set('offset', String(universities.length));
      const payload = await fetchExamApi<ListResponse>(`/api/exams/universities?${params.toString()}`);
      const next = Array.isArray(payload.universities) ? payload.universities : [];
      setUniversities((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...next.filter((item) => !seen.has(item.id))];
      });
      setTotal(Number(payload.total) || 0);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '追加の読み込みに失敗しました。');
    } finally {
      setLoadingMore(false);
    }
  };

  const closeSelectedUniversity = () => {
    if (selectedUniversityId) onCloseUniversity?.();
  };

  const openUniversity = (id: string) => {
    if (onOpenUniversity) {
      onOpenUniversity(id);
      return;
    }
    rememberExamReturn(returnTarget, 'search');
    window.location.assign(`/exams/${encodeURIComponent(id)}`);
  };

  return (
    <div className="space-y-3">
      {isAdmin && (
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setViewMode('card')}
            className={viewMode === 'card'
              ? 'cursor-pointer rounded-full border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-bold text-white'
              : 'cursor-pointer rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600'}
          >
            カード表示
          </button>
          <button
            type="button"
            onClick={() => setViewMode('master')}
            className={viewMode === 'master'
              ? 'cursor-pointer rounded-full border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-bold text-white'
              : 'cursor-pointer rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600'}
          >
            表形式（マスター編集）
          </button>
        </div>
      )}
      {isAdmin && viewMode === 'master' ? (
        <ExamMasterEditor />
      ) : (
        <>
      <div className="space-y-2 bg-slate-50 py-2">
        <label className="block">
          <span className="sr-only">大学名・学部名で検索</span>
          <input
            value={queryInput}
            onChange={(event) => {
              setQueryInput(event.target.value);
              closeSelectedUniversity();
            }}
            placeholder="大学名・学部名で検索"
            className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-800 outline-none"
          />
        </label>
        <div className="flex gap-1.5 overflow-x-auto">
          {CATEGORY_FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setCategory(item);
                closeSelectedUniversity();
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
                closeSelectedUniversity();
              }}
              className={selectionType === item ? SELECTION_FILTER_ACTIVE[item] : SELECTION_FILTER_IDLE[item]}
            >
              {item}
            </button>
          ))}
        </div>
        {reverseOpen && (
          <div className={`${ALERT_THEME.change2027.container} space-y-2 p-3`}>
            <p className="text-xs font-black">総合型・学校推薦型の逆引きフィルター</p>
            <input
              type="number"
              min="1"
              max="5"
              step="0.1"
              value={maxGpa}
              onChange={(event) => {
                setMaxGpa(event.target.value);
                closeSelectedUniversity();
              }}
              placeholder="評定平均の上限 例：3.5"
              className="w-full rounded-2xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={heiganOnly}
                onChange={(event) => {
                  setHeiganOnly(event.target.checked);
                  closeSelectedUniversity();
                }}
              />
              併願可のみ
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
              <input
                type="checkbox"
                checked={noKyote}
                onChange={(event) => {
                  setNoKyote(event.target.checked);
                  closeSelectedUniversity();
                }}
              />
              共通テストなし
            </label>
          </div>
        )}
      </div>

      {selectedUniversityId ? (
        <ExamUniversityDetail
          universityId={selectedUniversityId}
          embedded
          focus={detailFocus}
          detailTab={detailTab}
          onDetailTabChange={onDetailTabChange}
          hideTabBar={hideDetailTabBar}
          planStudentId={planStudentId}
          onBack={() => onCloseUniversity?.()}
        />
      ) : (
        <>
      <p className="px-1 text-xs font-black text-slate-500">{loading ? '検索中...' : `${total.toLocaleString()}校`}</p>

      {error && <div className={`${ALERT_THEME.dangerWarning.container} p-3 text-xs font-bold`}>{error}</div>}

      <div className="space-y-2">
        {universities.map((university) => (
          <button
            key={university.id}
            type="button"
            onClick={() => openUniversity(university.id)}
            className="w-full overflow-hidden rounded-2xl border border-slate-200 bg-white text-left shadow-sm"
          >
            <div className="flex items-center justify-between gap-2 bg-slate-900 px-4 py-3 text-white">
              <div className="min-w-0">
                <p className="truncate text-base font-extrabold">{university.name}</p>
                <p className="mt-0.5 truncate text-[11px] text-slate-300">
                  {[university.university_code, university.region_block].filter(Boolean).join(' / ')}
                </p>
              </div>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${categoryBadgeClass(university.category)}`}>
                {university.category || '区分未設定'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 px-3 py-2.5">
              {university.has_changes_2027 && (
                <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  ⚠ 2027変更
                </span>
              )}
              {SELECTION_TYPES.filter((type) => university.exam_counts_by_type[type] > 0).map((type) => (
                <span key={type} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                  {type} {university.exam_counts_by_type[type]}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>

      {!loading && universities.length === 0 && !error && (
        <p className="py-8 text-center text-xs font-bold text-slate-500">条件に合う大学は見つかりませんでした。</p>
      )}

      {universities.length < total && (
        <button
          type="button"
          onClick={() => { void loadMore(); }}
          disabled={loadingMore}
          className="w-full cursor-pointer rounded-2xl bg-slate-900 py-3 text-sm font-black text-white disabled:opacity-60"
        >
          {loadingMore ? '読み込み中...' : 'もっと見る'}
        </button>
      )}
        </>
      )}
        </>
      )}
    </div>
  );
}
