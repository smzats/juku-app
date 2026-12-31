import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows, requireExamViewer } from '@/lib/examAuth';
import {
  isExamPlanStatus,
  type ExamPlanCustomDates,
  type ExamPlanStatus,
  type StudentExamPlan,
  type StudentExamPlanView,
  type UniversityExam,
  type UniversityRecord,
} from '@/lib/examTypes';

const PLAN_COLUMNS = [
  'id,student_id,exam_id,priority,status,is_verified_official,custom_dates',
  'student_memo,teacher_memo,created_at,updated_at',
].join(',');

const EXAM_COLUMNS = [
  'id,university_id,fiscal_year,faculty,department,selection_type,schedule_name,method_name,capacity',
  'app_start_date,app_start_raw,app_deadline_date,app_deadline_raw,deadline_rule',
  'exam_date_1,exam_date_1_raw,exam_date_2,exam_date_2_raw,result_date,result_date_raw',
  'procedure_1_date,procedure_1_raw,procedure_2_date,procedure_2_raw,schedule_remarks',
  'is_sengan,is_heigan_ok,requires_kyote,min_gpa,gpa_raw,max_score_ct,max_score_indiv,details,custom_url',
].join(',');

const UNIVERSITY_COLUMNS = 'id,university_code,name,category,region_block,official_exam_url,verification_status,summary_2027_changes';

const CUSTOM_DATE_KEYS = [
  'app_deadline_date',
  'exam_date_1',
  'exam_date_2',
  'result_date',
  'result_date_2',
  'procedure_1_date',
  'procedure_2_date',
] as const;

export function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function readRequestedStudentId(request: Request, body?: Record<string, unknown> | null): string {
  const url = new URL(request.url);
  return text(
    body?.student_id
    || body?.studentId
    || url.searchParams.get('student_id')
    || url.searchParams.get('studentId'),
  );
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function schemaHint(message: string): string {
  if (/student_id|uuid|invalid input syntax/i.test(message)) {
    return '受験プランの保存形式が未更新です。supabase_exam_plans_step3.sql を Supabase SQLエディタで実行してください。';
  }
  return message;
}

export function parseCustomDates(value: unknown): ExamPlanCustomDates {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const next: ExamPlanCustomDates = {};
  CUSTOM_DATE_KEYS.forEach((key) => {
    if (!(key in source)) return;
    const raw = source[key];
    if (raw == null || raw === '') {
      next[key] = null;
      return;
    }
    const date = text(raw);
    if (isIsoDate(date)) next[key] = date;
  });
  if ('short_label' in source) {
    const label = text(source.short_label).slice(0, 8);
    next.short_label = label || null;
  }
  return next;
}

function asPlan(row: Record<string, unknown>): StudentExamPlan {
  const statusRaw = text(row.status);
  return {
    id: text(row.id),
    student_id: text(row.student_id),
    exam_id: text(row.exam_id),
    priority: Number(row.priority) || 1,
    status: isExamPlanStatus(statusRaw) ? statusRaw : '検討中',
    is_verified_official: row.is_verified_official === true,
    custom_dates: parseCustomDates(row.custom_dates),
    student_memo: text(row.student_memo),
    teacher_memo: text(row.teacher_memo),
    created_at: text(row.created_at),
    updated_at: text(row.updated_at),
  };
}

export async function resolvePlanStudentId(
  request: Request,
  requestedStudentId?: string | null,
): Promise<
  | { error: NextResponse }
  | { admin: SupabaseClient; studentId: string; role: 'admin' | 'teacher' | 'student'; callerId: string }
> {
  const auth = await requireExamViewer(request);
  if ('error' in auth) return auth;

  if (auth.role === 'student') {
    return { admin: auth.admin, studentId: auth.callerId, role: auth.role, callerId: auth.callerId };
  }

  const studentId = text(requestedStudentId);
  if (!studentId) {
    return { error: NextResponse.json({ error: '対象の生徒を指定してください。' }, { status: 400 }) };
  }
  const found = await auth.admin.from('students').select('id').eq('id', studentId).limit(1);
  if (found.error) return { error: NextResponse.json({ error: found.error.message }, { status: 500 }) };
  if (!found.data?.[0]?.id) {
    return { error: NextResponse.json({ error: '対象の生徒が見つかりません。' }, { status: 404 }) };
  }
  return { admin: auth.admin, studentId: text(found.data[0].id), role: auth.role, callerId: auth.callerId };
}

async function loadExamsByIds(admin: SupabaseClient, examIds: string[]): Promise<UniversityExam[]> {
  if (examIds.length === 0) return [];
  const rows: UniversityExam[] = [];
  for (let i = 0; i < examIds.length; i += 100) {
    const chunk = examIds.slice(i, i + 100);
    const result = await admin.from('universities_exams').select(EXAM_COLUMNS).in('id', chunk);
    if (result.error) throw new Error(result.error.message);
    rows.push(...(((result.data || []) as unknown) as UniversityExam[]));
  }
  return rows;
}

async function loadUniversitiesByIds(admin: SupabaseClient, universityIds: string[]): Promise<UniversityRecord[]> {
  if (universityIds.length === 0) return [];
  const rows: UniversityRecord[] = [];
  for (let i = 0; i < universityIds.length; i += 100) {
    const chunk = universityIds.slice(i, i + 100);
    const result = await admin.from('universities').select(UNIVERSITY_COLUMNS).in('id', chunk);
    if (result.error) throw new Error(result.error.message);
    rows.push(...(((result.data || []) as unknown) as UniversityRecord[]));
  }
  return rows;
}

export type PlanStudentSummary = {
  id: string;
  name: string;
  plan_count: number;
  unverified_count: number;
};

export async function listPlanStudentSummaries(
  admin: SupabaseClient,
): Promise<{ students: PlanStudentSummary[]; error: string | null }> {
  const studentsResult = await fetchAllRows<{ id?: unknown; name?: unknown; is_pending_delete?: unknown }>(
    admin,
    'students',
    'id,name,is_pending_delete',
  );
  if (studentsResult.error) return { students: [], error: studentsResult.error };

  const plansResult = await fetchAllRows<{ student_id?: unknown; is_verified_official?: unknown }>(
    admin,
    'student_exam_plans',
    'student_id,is_verified_official',
  );
  if (plansResult.error) return { students: [], error: schemaHint(plansResult.error) };

  const counts = new Map<string, { plan_count: number; unverified_count: number }>();
  plansResult.rows.forEach((row) => {
    const studentId = text(row.student_id);
    if (!studentId) return;
    const current = counts.get(studentId) || { plan_count: 0, unverified_count: 0 };
    current.plan_count += 1;
    if (row.is_verified_official !== true) current.unverified_count += 1;
    counts.set(studentId, current);
  });

  const students = studentsResult.rows
    .filter((row) => row.is_pending_delete !== true)
    .map((row) => {
      const id = text(row.id);
      const count = counts.get(id) || { plan_count: 0, unverified_count: 0 };
      return {
        id,
        name: text(row.name) || id,
        plan_count: count.plan_count,
        unverified_count: count.unverified_count,
      };
    })
    .filter((row) => row.id)
    .sort((a, b) => a.name.localeCompare(b.name, 'ja') || a.id.localeCompare(b.id));

  return { students, error: null };
}

export async function listStudentPlans(
  admin: SupabaseClient,
  studentId: string,
): Promise<{ plans: StudentExamPlanView[]; error: string | null }> {
  const result = await admin
    .from('student_exam_plans')
    .select(PLAN_COLUMNS)
    .eq('student_id', studentId)
    .order('priority', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (result.error) return { plans: [], error: schemaHint(result.error.message) };

  const plans = ((result.data || []) as unknown as Record<string, unknown>[]).map(asPlan);
  try {
    const exams = await loadExamsByIds(admin, Array.from(new Set(plans.map((plan) => plan.exam_id).filter(Boolean))));
    const examMap = new Map(exams.map((exam) => [exam.id, exam]));
    const universities = await loadUniversitiesByIds(
      admin,
      Array.from(new Set(exams.map((exam) => text(exam.university_id)).filter(Boolean))),
    );
    const universityMap = new Map(universities.map((university) => [university.id, university]));
    const views = plans.flatMap((plan) => {
      const exam = examMap.get(plan.exam_id);
      const university = exam ? universityMap.get(exam.university_id) : undefined;
      if (!exam || !university) return [];
      return [{ ...plan, exam, university }];
    });
    return { plans: views, error: null };
  } catch (error) {
    return { plans: [], error: error instanceof Error ? error.message : '受験プランを取得できませんでした。' };
  }
}

export async function insertStudentPlan(
  admin: SupabaseClient,
  studentId: string,
  examId: string,
): Promise<{ plan: StudentExamPlanView | null; error: string | null; status: number }> {
  if (!isUuid(examId)) return { plan: null, error: '入試方式が指定されていません。', status: 400 };

  const examResult = await admin.from('universities_exams').select(EXAM_COLUMNS).eq('id', examId).limit(1);
  if (examResult.error) return { plan: null, error: examResult.error.message, status: 500 };
  const exam = ((examResult.data || []) as unknown as UniversityExam[])[0];
  if (!exam) return { plan: null, error: '入試方式が見つかりません。', status: 404 };

  const existing = await admin
    .from('student_exam_plans')
    .select('id')
    .eq('student_id', studentId)
    .eq('exam_id', examId)
    .limit(1);
  if (existing.error) return { plan: null, error: schemaHint(existing.error.message), status: 500 };
  if (existing.data?.[0]?.id) {
    return { plan: null, error: 'この方式はすでに受験プランへ追加されています。', status: 409 };
  }

  const sequenced = await resequenceStudentPlanPriorities(admin, studentId);
  if (sequenced.error) return { plan: null, error: sequenced.error, status: 500 };
  const nextPriority = sequenced.count + 1;

  const inserted = await admin
    .from('student_exam_plans')
    .insert({
      student_id: studentId,
      exam_id: examId,
      priority: nextPriority,
      status: '検討中',
      is_verified_official: false,
      custom_dates: {},
      student_memo: '',
      teacher_memo: '',
    })
    .select(PLAN_COLUMNS)
    .limit(1);
  if (inserted.error) {
    if (inserted.error.code === '23505') {
      return { plan: null, error: 'この方式はすでに受験プランへ追加されています。', status: 409 };
    }
    return { plan: null, error: schemaHint(inserted.error.message), status: 500 };
  }

  const listed = await listStudentPlans(admin, studentId);
  if (listed.error) return { plan: null, error: listed.error, status: 500 };
  const plan = listed.plans.find((item) => item.exam_id === examId) || null;
  return { plan, error: plan ? null : '受験プランを保存できませんでした。', status: plan ? 200 : 500 };
}

export async function loadOwnedPlan(
  admin: SupabaseClient,
  studentId: string,
  planId: string,
): Promise<{ plan: StudentExamPlan | null; error: string | null; status: number }> {
  if (!isUuid(planId)) return { plan: null, error: '受験プランが指定されていません。', status: 400 };
  const result = await admin
    .from('student_exam_plans')
    .select(PLAN_COLUMNS)
    .eq('id', planId)
    .eq('student_id', studentId)
    .limit(1);
  if (result.error) return { plan: null, error: schemaHint(result.error.message), status: 500 };
  const row = ((result.data || []) as unknown as Record<string, unknown>[])[0];
  if (!row) return { plan: null, error: '受験プランが見つかりません。', status: 404 };
  return { plan: asPlan(row), error: null, status: 200 };
}

export function parsePlanPatch(body: Record<string, unknown>): { patch: Record<string, unknown>; error: string | null } {
  const patch: Record<string, unknown> = {};
  if ('priority' in body) {
    const priority = Number(body.priority);
    if (!Number.isInteger(priority) || priority < 1 || priority > 99) {
      return { patch: {}, error: '志望順位は1から99の整数で指定してください。' };
    }
    patch.priority = priority;
  }
  if ('status' in body) {
    const status = text(body.status);
    if (!isExamPlanStatus(status)) return { patch: {}, error: 'ステータスの値が正しくありません。' };
    patch.status = status as ExamPlanStatus;
  }
  if ('is_verified_official' in body) {
    if (typeof body.is_verified_official !== 'boolean') {
      return { patch: {}, error: '公式要項の確認状態が正しくありません。' };
    }
    patch.is_verified_official = body.is_verified_official;
  }
  if ('custom_dates' in body) {
    if (body.custom_dates != null && (typeof body.custom_dates !== 'object' || Array.isArray(body.custom_dates))) {
      return { patch: {}, error: 'カスタム日程の形式が正しくありません。' };
    }
    patch.custom_dates = parseCustomDates(body.custom_dates);
  }
  if ('student_memo' in body) patch.student_memo = text(body.student_memo).slice(0, 2000);
  if ('teacher_memo' in body) patch.teacher_memo = text(body.teacher_memo).slice(0, 2000);
  if (Object.keys(patch).length === 0) return { patch: {}, error: '更新する項目がありません。' };
  patch.updated_at = new Date().toISOString();
  return { patch, error: null };
}

type PlanOrderRow = {
  id: string;
  priority: number;
  created_at: string;
};

function sortPlanOrderRows(rows: PlanOrderRow[]): PlanOrderRow[] {
  return [...rows].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const created = a.created_at.localeCompare(b.created_at);
    if (created !== 0) return created;
    return a.id.localeCompare(b.id);
  });
}

async function loadPlanOrderRows(
  admin: SupabaseClient,
  studentId: string,
): Promise<{ rows: PlanOrderRow[]; error: string | null }> {
  const result = await admin
    .from('student_exam_plans')
    .select('id,priority,created_at')
    .eq('student_id', studentId);
  if (result.error) return { rows: [], error: schemaHint(result.error.message) };
  const rows = ((result.data || []) as unknown as Record<string, unknown>[]).map((row) => ({
    id: text(row.id),
    priority: Number(row.priority) || 1,
    created_at: text(row.created_at),
  }));
  return { rows: sortPlanOrderRows(rows), error: null };
}

async function writePlanPriorities(
  admin: SupabaseClient,
  studentId: string,
  orderedIds: string[],
): Promise<{ error: string | null }> {
  const now = new Date().toISOString();
  for (let index = 0; index < orderedIds.length; index += 1) {
    const updated = await admin
      .from('student_exam_plans')
      .update({ priority: index + 1, updated_at: now })
      .eq('id', orderedIds[index])
      .eq('student_id', studentId);
    if (updated.error) return { error: schemaHint(updated.error.message) };
  }
  return { error: null };
}

export async function resequenceStudentPlanPriorities(
  admin: SupabaseClient,
  studentId: string,
): Promise<{ count: number; error: string | null }> {
  const loaded = await loadPlanOrderRows(admin, studentId);
  if (loaded.error) return { count: 0, error: loaded.error };
  const needsRewrite = loaded.rows.some((row, index) => row.priority !== index + 1);
  if (needsRewrite) {
    const written = await writePlanPriorities(admin, studentId, loaded.rows.map((row) => row.id));
    if (written.error) return { count: loaded.rows.length, error: written.error };
  }
  return { count: loaded.rows.length, error: null };
}

export async function reorderStudentPlans(
  admin: SupabaseClient,
  studentId: string,
  orderedIds: unknown,
): Promise<{ error: string | null; status: number }> {
  if (!Array.isArray(orderedIds) || orderedIds.some((id) => typeof id !== 'string' || !isUuid(id))) {
    return { error: '並び順の指定が正しくありません。', status: 400 };
  }
  const ids = orderedIds.map((id) => text(id));
  if (new Set(ids).size !== ids.length) {
    return { error: '並び順に重複した受験プランがあります。', status: 400 };
  }
  const loaded = await loadPlanOrderRows(admin, studentId);
  if (loaded.error) return { error: loaded.error, status: 500 };
  const currentIds = loaded.rows.map((row) => row.id);
  if (ids.length !== currentIds.length || currentIds.some((id) => !ids.includes(id))) {
    return { error: '並び順が現在の受験プランと一致しません。', status: 400 };
  }
  const written = await writePlanPriorities(admin, studentId, ids);
  if (written.error) return { error: written.error, status: 500 };
  return { error: null, status: 200 };
}

export async function moveStudentPlanPriority(
  admin: SupabaseClient,
  studentId: string,
  planId: string,
  priority: number,
): Promise<{ error: string | null; status: number }> {
  const loaded = await loadPlanOrderRows(admin, studentId);
  if (loaded.error) return { error: loaded.error, status: 500 };
  const ids = loaded.rows.map((row) => row.id);
  const from = ids.indexOf(planId);
  if (from < 0) return { error: '受験プランが見つかりません。', status: 404 };
  const nextIds = ids.filter((id) => id !== planId);
  const insertAt = Math.min(Math.max(priority, 1), nextIds.length + 1) - 1;
  nextIds.splice(insertAt, 0, planId);
  const written = await writePlanPriorities(admin, studentId, nextIds);
  if (written.error) return { error: written.error, status: 500 };
  return { error: null, status: 200 };
}
