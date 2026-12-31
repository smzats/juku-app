export type UniversityCategory = '国立' | '公立' | '私立' | '準大学';
export type SelectionType = '一般' | '共テ利用' | '総合型' | '学校推薦型';
export type CategoryFilter = 'すべて' | '国公立' | '私立';
export type SelectionFilter = 'すべて' | SelectionType;

export const SELECTION_TYPES: SelectionType[] = ['一般', '共テ利用', '総合型', '学校推薦型'];

export type ExamCountsByType = Record<SelectionType, number>;

export type UniversityListItem = {
  id: string;
  university_code: string;
  name: string;
  category: string;
  region_block: string | null;
  official_exam_url: string;
  has_changes_2027: boolean;
  exam_count: number;
  exam_counts_by_type: ExamCountsByType;
};

export type UniversityRecord = {
  id: string;
  university_code: string;
  name: string;
  category: string;
  region_block: string | null;
  official_exam_url: string;
  verification_status: string;
  summary_2027_changes: string;
};

export type UniversityChange = {
  id: string;
  university_id: string;
  faculty: string;
  department: string;
  schedule_name: string;
  method_name: string;
  change_type: string;
  before_2026: string;
  after_2027: string;
  source_url: string;
};

export type ExamSubjectDetail = {
  req?: string;
  count?: string;
  points?: string;
};

export type ExamItemMap = Record<string, string>;

export type ExamSectionDetails = {
  subjects_count?: string;
  items_count?: string;
  subjects?: Record<string, ExamSubjectDetail>;
  items?: Record<string, ExamItemMap>;
  sci_patterns?: string[];
  two_stage?: string;
  remarks?: string;
  documents?: string;
  eng_reading_pts?: string;
  eng_listening_pts?: string;
  kokugo_note?: string;
  kokugo_exclude?: string;
  math_scope?: Record<string, string>;
  sci_scope?: Record<string, string>;
  eng_listening?: string;
  eng_cert?: string;
  eng_cert_usage?: string;
};

export type ExamDetails = {
  kukuri_no?: string;
  max_score_ct_raw?: string;
  max_score_indiv_raw?: string;
  ct?: ExamSectionDetails;
  indiv?: ExamSectionDetails;
  sengan_heigan_raw?: string;
  geneki_kisotsu?: string;
  qualifications?: string;
  selection_method?: string;
};

export type ExamResultHistory = {
  id: string;
  university_id: string;
  exam_id: string | null;
  fiscal_year: number;
  faculty: string;
  department: string;
  method_name: string;
  applicants: number | null;
  examinees: number | null;
  passed: number | null;
  competition_ratio: number | null;
  min_score: number | null;
  avg_score: number | null;
  hensachi_b: number | null;
  memo: string;
};

export type UniversityExam = {
  id: string;
  university_id: string;
  fiscal_year: number;
  faculty: string;
  department: string;
  selection_type: string;
  schedule_name: string;
  method_name: string;
  capacity: string;
  app_start_date: string | null;
  app_start_raw: string;
  app_deadline_date: string | null;
  app_deadline_raw: string;
  deadline_rule: string;
  exam_date_1: string | null;
  exam_date_1_raw: string;
  exam_date_2: string | null;
  exam_date_2_raw: string;
  result_date: string | null;
  result_date_raw: string;
  procedure_1_date: string | null;
  procedure_1_raw: string;
  procedure_2_date: string | null;
  procedure_2_raw: string;
  schedule_remarks: string;
  is_sengan: boolean | null;
  is_heigan_ok: boolean | null;
  requires_kyote: boolean | null;
  min_gpa: number | null;
  gpa_raw: string;
  max_score_ct: number | null;
  max_score_indiv: number | null;
  details: ExamDetails | null;
  custom_url: string | null;
};

export function emptyExamCounts(): ExamCountsByType {
  return { 一般: 0, 共テ利用: 0, 総合型: 0, 学校推薦型: 0 };
}

export function isSelectionType(value: string): value is SelectionType {
  return SELECTION_TYPES.includes(value as SelectionType);
}

export function getDefaultExamYear(now = new Date()): number {
  return now.getMonth() + 1 >= 4 ? now.getFullYear() + 1 : now.getFullYear();
}

export function officialExamHref(name: string, officialUrl: string): string {
  const url = String(officialUrl || '').trim();
  if (url) return url;
  return `https://www.google.com/search?q=${encodeURIComponent(`${name} ${getDefaultExamYear()}年度 学生募集要項`)}`;
}

export const EXAM_PLAN_STATUSES = ['検討中', '出願予定', '出願済', '受験済', '合格', '不合格'] as const;
export type ExamPlanStatus = (typeof EXAM_PLAN_STATUSES)[number];

export type ExamPlanCustomDates = {
  app_deadline_date?: string | null;
  exam_date_1?: string | null;
  exam_date_2?: string | null;
  result_date?: string | null;
  result_date_2?: string | null;
  procedure_1_date?: string | null;
  procedure_2_date?: string | null;
  short_label?: string | null;
};

export type StudentExamPlan = {
  id: string;
  student_id: string;
  exam_id: string;
  priority: number;
  status: ExamPlanStatus;
  is_verified_official: boolean;
  custom_dates: ExamPlanCustomDates;
  student_memo: string;
  teacher_memo: string;
  created_at: string;
  updated_at: string;
};

export type StudentExamPlanView = StudentExamPlan & {
  exam: UniversityExam;
  university: UniversityRecord;
};

export function isExamPlanStatus(value: string): value is ExamPlanStatus {
  return (EXAM_PLAN_STATUSES as readonly string[]).includes(value);
}

export function planOfficialHref(universityName: string, officialUrl: string, customUrl?: string | null): string {
  const custom = String(customUrl || '').trim();
  if (custom) return custom;
  return officialExamHref(universityName, officialUrl);
}
