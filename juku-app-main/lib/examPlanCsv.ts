import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/examAuth';
import { planShortLabel, resolvePlanDates } from '@/lib/examPlanCalendar';
import { listStudentPlans, schemaHint, text } from '@/lib/examPlans';
import type { StudentExamPlanView } from '@/lib/examTypes';

export const EXAM_PLAN_CSV_HEADERS = [
  'branch_id',
  'student_id',
  'student_name',
  'grade',
  'priority',
  'status',
  'category',
  'university_name',
  'faculty',
  'department',
  'selection_type',
  'schedule_method',
  'fiscal_year',
  'is_verified_official',
  'short_label',
  'app_deadline_date',
  'exam_date_1',
  'exam_date_2',
  'result_date',
  'result_date_2',
  'procedure_1_date',
  'procedure_2_date',
  'student_memo',
  'teacher_memo',
  'updated_at',
] as const;

type StudentExportRow = {
  id?: unknown;
  name?: unknown;
  grade?: unknown;
  branch_id?: unknown;
  is_pending_delete?: unknown;
};

function csvCell(value: unknown, guardFormula = false): string {
  let cell = value == null ? '' : String(value);
  if (guardFormula && /^[=+\-@]/.test(cell)) cell = `'${cell}`;
  if (/[",\r\n]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

function stampDate(now = new Date()): string {
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
}

function scheduleMethod(plan: StudentExamPlanView): string {
  return [plan.exam.schedule_name, plan.exam.method_name].map((item) => text(item)).filter(Boolean).join(' / ');
}

function planRow(student: StudentExportRow, plan: StudentExamPlanView | null, priority: number | ''): string[] {
  const dates = plan ? resolvePlanDates(plan) : null;
  return [
    text(student.branch_id),
    text(student.id),
    text(student.name),
    text(student.grade),
    priority === '' ? '' : String(priority),
    plan ? plan.status : '',
    plan ? text(plan.university.category) : '',
    plan ? text(plan.university.name) : '',
    plan ? text(plan.exam.faculty) : '',
    plan ? text(plan.exam.department) : '',
    plan ? text(plan.exam.selection_type) : '',
    plan ? scheduleMethod(plan) : '',
    plan ? String(plan.exam.fiscal_year || '') : '',
    plan ? (plan.is_verified_official ? '済' : '未') : '',
    plan ? planShortLabel(plan) : '',
    dates?.app_deadline_date || '',
    dates?.exam_date_1 || '',
    dates?.exam_date_2 || '',
    dates?.result_date || '',
    dates?.result_date_2 || '',
    dates?.procedure_1_date || '',
    dates?.procedure_2_date || '',
    plan ? plan.student_memo : '',
    plan ? plan.teacher_memo : '',
    plan ? plan.updated_at : '',
  ];
}

export async function loadStaffCampus(
  admin: SupabaseClient,
  callerId: string,
): Promise<{ campus: string; error: string | null }> {
  const exact = await admin.from('teachers').select('id,branch_id').eq('id', callerId).limit(1);
  if (exact.error) return { campus: '', error: exact.error.message };
  let campus = text(exact.data?.[0]?.branch_id);
  if (!exact.data?.[0]?.id) {
    const teachers = await admin.from('teachers').select('id,branch_id');
    if (teachers.error) return { campus: '', error: teachers.error.message };
    const matched = (teachers.data || []).find((row) => text(row.id).toLowerCase() === callerId.toLowerCase());
    campus = text(matched?.branch_id);
  }
  return { campus, error: null };
}

export async function listCampusOptions(admin: SupabaseClient): Promise<{ campuses: string[]; error: string | null }> {
  const students = await fetchAllRows<{ branch_id?: unknown }>(admin, 'students', 'branch_id');
  if (students.error) return { campuses: [], error: students.error };
  const teachers = await fetchAllRows<{ branch_id?: unknown }>(admin, 'teachers', 'branch_id');
  if (teachers.error) return { campuses: [], error: teachers.error };
  const campuses = Array.from(new Set(
    [...students.rows, ...teachers.rows].map((row) => text(row.branch_id)).filter(Boolean),
  )).sort((a, b) => a.localeCompare(b, 'ja'));
  return { campuses, error: null };
}

export async function buildExamPlanCsv(
  admin: SupabaseClient,
  campus: string,
  includeEmpty: boolean,
): Promise<{ csv: string; filename: string; rowCount: number; error: string | null }> {
  const studentsResult = await fetchAllRows<StudentExportRow>(
    admin,
    'students',
    'id,name,grade,branch_id,is_pending_delete',
  );
  if (studentsResult.error) return { csv: '', filename: '', rowCount: 0, error: studentsResult.error };

  const students = studentsResult.rows
    .filter((row) => row.is_pending_delete !== true)
    .filter((row) => !campus || text(row.branch_id) === campus)
    .sort((a, b) => text(a.id).localeCompare(text(b.id)));

  const lines = [EXAM_PLAN_CSV_HEADERS.join(',')];
  let rowCount = 0;

  for (const student of students) {
    const studentId = text(student.id);
    if (!studentId) continue;
    const listed = await listStudentPlans(admin, studentId);
    if (listed.error) return { csv: '', filename: '', rowCount: 0, error: schemaHint(listed.error) };
    const plans = [...listed.plans].sort((a, b) => a.priority - b.priority || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    if (plans.length === 0) {
      if (!includeEmpty) continue;
      lines.push(planRow(student, null, '').map((cell, index) => csvCell(cell, index === 14 || index === 22 || index === 23)).join(','));
      rowCount += 1;
      continue;
    }
    plans.forEach((plan, index) => {
      lines.push(planRow(student, plan, index + 1).map((cell, cellIndex) => csvCell(cell, cellIndex === 14 || cellIndex === 22 || cellIndex === 23)).join(','));
      rowCount += 1;
    });
  }

  const target = campus || 'all';
  return {
    csv: `\uFEFF${lines.join('\r\n')}`,
    filename: `ylog_exam_results_${target}_${stampDate()}.csv`,
    rowCount,
    error: null,
  };
}
