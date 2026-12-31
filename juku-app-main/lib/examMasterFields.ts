export const MASTER_PAGE_SIZE = 50;
export const MASTER_MIN_GPA_MIN = 1;
export const MASTER_MIN_GPA_MAX = 5;

export const MASTER_DATE_COLUMNS = [
  'app_start_date',
  'app_deadline_date',
  'exam_date_1',
  'exam_date_2',
  'result_date',
  'procedure_1_date',
  'procedure_2_date',
] as const;

export const MASTER_RAW_COLUMNS = [
  'app_start_raw',
  'app_deadline_raw',
  'deadline_rule',
  'exam_date_1_raw',
  'exam_date_2_raw',
  'result_date_raw',
  'procedure_1_raw',
  'procedure_2_raw',
  'schedule_remarks',
] as const;

export const MASTER_BOOL_COLUMNS = ['is_sengan', 'is_heigan_ok', 'requires_kyote'] as const;

export const MASTER_EDITABLE_COLUMNS = [
  ...MASTER_DATE_COLUMNS,
  ...MASTER_RAW_COLUMNS,
  'capacity',
  'custom_url',
  ...MASTER_BOOL_COLUMNS,
  'min_gpa',
  'gpa_raw',
] as const;

export type MasterDateColumn = (typeof MASTER_DATE_COLUMNS)[number];
export type MasterRawColumn = (typeof MASTER_RAW_COLUMNS)[number];
export type MasterBoolColumn = (typeof MASTER_BOOL_COLUMNS)[number];
export type MasterEditableColumn = (typeof MASTER_EDITABLE_COLUMNS)[number];

export const MASTER_FIELD_LABELS: Record<MasterEditableColumn, string> = {
  app_start_date: '出願開始日',
  app_deadline_date: '出願締切日',
  exam_date_1: '試験日1',
  exam_date_2: '試験日2',
  result_date: '合格発表日',
  procedure_1_date: '手続日1',
  procedure_2_date: '手続日2',
  app_start_raw: '出願開始（原文）',
  app_deadline_raw: '出願締切（原文）',
  deadline_rule: '締切ルール',
  exam_date_1_raw: '試験日1（原文）',
  exam_date_2_raw: '試験日2（原文）',
  result_date_raw: '合格発表（原文）',
  procedure_1_raw: '手続日1（原文）',
  procedure_2_raw: '手続日2（原文）',
  schedule_remarks: '日程備考',
  capacity: '定員',
  custom_url: '個別URL',
  is_sengan: '専願',
  is_heigan_ok: '併願可',
  requires_kyote: '共テ必須',
  min_gpa: '評定平均下限',
  gpa_raw: '評定（原文）',
};

export type ExamMasterRow = {
  id: string;
  university_id: string;
  university_name: string;
  university_category: string;
  fiscal_year: number | null;
  faculty: string;
  department: string;
  selection_type: string;
  schedule_name: string;
  method_name: string;
  capacity: string;
  custom_url: string | null;
  is_sengan: boolean | null;
  is_heigan_ok: boolean | null;
  requires_kyote: boolean | null;
  min_gpa: number | null;
  gpa_raw: string;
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
};
