import { NextResponse } from 'next/server';
import { fetchAllRows, requireExamViewer } from '@/lib/examAuth';
import {
  emptyExamCounts,
  isSelectionType,
  type CategoryFilter,
  type ExamCountsByType,
  type SelectionFilter,
  type SelectionType,
  type UniversityListItem,
} from '@/lib/examTypes';

export const runtime = 'nodejs';

type UniversityRow = {
  id: string;
  university_code: string;
  name: string;
  category: string;
  region_block: string | null;
  official_exam_url: string | null;
  summary_2027_changes: string | null;
};

type ExamIndexRow = {
  university_id: string;
  faculty: string | null;
  department: string | null;
  selection_type: string | null;
  min_gpa: number | null;
  is_heigan_ok: boolean | null;
  requires_kyote: boolean | null;
};

type ChangeIndexRow = {
  university_id: string;
};

type ExamIndexCache = {
  at: number;
  universities: UniversityRow[];
  exams: ExamIndexRow[];
  changeIds: Set<string>;
};

const CACHE_MS = 5 * 60_000;
let examIndexCache: ExamIndexCache | null = null;

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function includesJa(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function parseLimit(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 30;
  return Math.min(100, Math.max(1, Math.floor(parsed)));
}

function parseOffset(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.floor(parsed);
}

function parseMaxGpa(value: string | null): number | null {
  if (value == null || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function categoryMatches(category: string, filter: CategoryFilter): boolean {
  if (filter === 'すべて') return true;
  if (filter === '国公立') return category === '国立' || category === '公立';
  return category === '私立';
}

function examPassesFilters(
  exam: ExamIndexRow,
  selectionType: SelectionFilter,
  maxGpa: number | null,
  heiganOnly: boolean,
  noKyote: boolean,
): boolean {
  const type = text(exam.selection_type);
  if (selectionType !== 'すべて' && type !== selectionType) return false;
  if (heiganOnly && exam.is_heigan_ok !== true) return false;
  if (noKyote && exam.requires_kyote !== false) return false;
  if (maxGpa != null) {
    if (type !== '総合型' && type !== '学校推薦型') return false;
    if (exam.min_gpa != null && Number(exam.min_gpa) > maxGpa) return false;
  }
  return true;
}

async function loadExamIndex(admin: Parameters<typeof fetchAllRows>[0]): Promise<ExamIndexCache | { error: string }> {
  if (examIndexCache && Date.now() - examIndexCache.at < CACHE_MS) return examIndexCache;

  const universities = await fetchAllRows<UniversityRow>(
    admin,
    'universities',
    'id,university_code,name,category,region_block,official_exam_url,summary_2027_changes',
  );
  if (universities.error) return { error: universities.error };

  const exams = await fetchAllRows<ExamIndexRow>(
    admin,
    'universities_exams',
    'university_id,faculty,department,selection_type,min_gpa,is_heigan_ok,requires_kyote',
  );
  if (exams.error) return { error: exams.error };

  const changes = await fetchAllRows<ChangeIndexRow>(admin, 'university_changes_2027', 'university_id');
  if (changes.error) return { error: changes.error };

  examIndexCache = {
    at: Date.now(),
    universities: universities.rows,
    exams: exams.rows,
    changeIds: new Set(changes.rows.map((row) => text(row.university_id)).filter(Boolean)),
  };
  return examIndexCache;
}

export async function GET(request: Request) {
  const auth = await requireExamViewer(request);
  if ('error' in auth) return auth.error;

  const url = new URL(request.url);
  const q = text(url.searchParams.get('q'));
  const categoryParam = text(url.searchParams.get('category')) || 'すべて';
  const selectionParam = text(url.searchParams.get('selection_type')) || 'すべて';
  const category: CategoryFilter = categoryParam === '国公立' || categoryParam === '私立' ? categoryParam : 'すべて';
  const selectionType: SelectionFilter = isSelectionType(selectionParam) ? selectionParam : 'すべて';
  const maxGpa = parseMaxGpa(url.searchParams.get('max_gpa'));
  const heiganOnly = text(url.searchParams.get('heigan_only')) === 'true';
  const noKyote = text(url.searchParams.get('no_kyote')) === 'true';
  const limit = parseLimit(url.searchParams.get('limit'));
  const offset = parseOffset(url.searchParams.get('offset'));
  const hasExamFilters = selectionType !== 'すべて' || maxGpa != null || heiganOnly || noKyote;

  const index = await loadExamIndex(auth.admin);
  if ('error' in index) return NextResponse.json({ error: index.error }, { status: 500 });

  const countsByUniversity = new Map<string, ExamCountsByType>();
  const examMatchIds = new Set<string>();
  const facultyMatchIds = new Set<string>();

  index.exams.forEach((exam) => {
    const universityId = text(exam.university_id);
    if (!universityId) return;
    const counts = countsByUniversity.get(universityId) || emptyExamCounts();
    const type = text(exam.selection_type);
    if (isSelectionType(type)) counts[type] += 1;
    countsByUniversity.set(universityId, counts);

    if (!examPassesFilters(exam, selectionType, maxGpa, heiganOnly, noKyote)) return;
    examMatchIds.add(universityId);
    if (q && (includesJa(text(exam.faculty), q) || includesJa(text(exam.department), q))) {
      facultyMatchIds.add(universityId);
    }
  });

  const filtered = index.universities
    .filter((university) => {
      if (!categoryMatches(text(university.category), category)) return false;
      const nameMatch = !q || includesJa(text(university.name), q);
      const textMatch = nameMatch || facultyMatchIds.has(university.id);
      if (!textMatch) return false;
      if (hasExamFilters && !examMatchIds.has(university.id)) return false;
      return true;
    })
    .sort((a, b) => text(a.name).localeCompare(text(b.name), 'ja'));

  const page = filtered.slice(offset, offset + limit).map((university): UniversityListItem => {
    const counts = countsByUniversity.get(university.id) || emptyExamCounts();
    const examCount = (Object.values(counts) as number[]).reduce((sum, value) => sum + value, 0);
    return {
      id: university.id,
      university_code: text(university.university_code),
      name: text(university.name),
      category: text(university.category),
      region_block: university.region_block,
      official_exam_url: text(university.official_exam_url),
      has_changes_2027: Boolean(text(university.summary_2027_changes)) || index.changeIds.has(university.id),
      exam_count: examCount,
      exam_counts_by_type: counts,
    };
  });

  return NextResponse.json({
    universities: page,
    total: filtered.length,
    limit,
    offset,
  });
}
