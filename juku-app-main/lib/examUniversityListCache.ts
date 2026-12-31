export type UniversityListCacheRow = {
  id: string;
  university_code: string;
  name: string;
  category: string;
  region_block: string | null;
  official_exam_url: string | null;
  summary_2027_changes: string | null;
};

export type ExamListCacheRow = {
  university_id: string;
  faculty: string | null;
  department: string | null;
  selection_type: string | null;
  min_gpa: number | null;
  is_heigan_ok: boolean | null;
  requires_kyote: boolean | null;
};

export type ExamIndexCache = {
  at: number;
  universities: UniversityListCacheRow[];
  exams: ExamListCacheRow[];
  changeIds: Set<string>;
};

const CACHE_MS = 5 * 60_000;
let examIndexCache: ExamIndexCache | null = null;

export function readExamUniversityListCache(): ExamIndexCache | null {
  if (examIndexCache && Date.now() - examIndexCache.at < CACHE_MS) return examIndexCache;
  return null;
}

export function writeExamUniversityListCache(cache: ExamIndexCache) {
  examIndexCache = cache;
}

export function invalidateExamUniversityListCache() {
  examIndexCache = null;
}
