import { NextResponse } from 'next/server';
import { listGuardianStudents, requireGuardianSession } from '@/lib/guardianAuth';
import { listStudentPlans } from '@/lib/examPlans';
import { isSelectionType, SELECTION_TYPES, type ExamResultHistory, type UniversityChange, type UniversityExam, type UniversityRecord } from '@/lib/examTypes';
import { getFacultySortScore, sortFaculties } from '@/lib/examTheme';
import type { SupabaseClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';

const TYPE_ORDER = Object.fromEntries(SELECTION_TYPES.map((type, index) => [type, index])) as Record<string, number>;

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function compareJa(a: string, b: string): number {
  return a.localeCompare(b, 'ja');
}

const EXAM_COLUMNS = [
  'id,university_id,fiscal_year,faculty,department,selection_type,schedule_name,method_name,capacity',
  'app_start_date,app_start_raw,app_deadline_date,app_deadline_raw,deadline_rule',
  'exam_date_1,exam_date_1_raw,exam_date_2,exam_date_2_raw,result_date,result_date_raw',
  'procedure_1_date,procedure_1_raw,procedure_2_date,procedure_2_raw,schedule_remarks',
  'is_sengan,is_heigan_ok,requires_kyote,min_gpa,gpa_raw,max_score_ct,max_score_indiv,details,custom_url',
].join(',');

const HISTORY_COLUMNS = [
  'id,university_id,exam_id,fiscal_year,faculty,department,method_name',
  'applicants,examinees,passed,competition_ratio,min_score,avg_score,hensachi_b,memo',
].join(',');

async function fetchUniversityHistory(admin: SupabaseClient, universityId: string): Promise<ExamResultHistory[]> {
  const rows: ExamResultHistory[] = [];
  const pageSize = 1000;
  let from = 0;
  while (true) {
    const result = await admin
      .from('exam_results_history')
      .select(HISTORY_COLUMNS)
      .eq('university_id', universityId)
      .order('fiscal_year', { ascending: false })
      .range(from, from + pageSize - 1);
    if (result.error) return [];
    const chunk = ((result.data || []) as unknown) as ExamResultHistory[];
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
    from += pageSize;
  }
  return rows;
}

async function fetchUniversityExams(
  admin: SupabaseClient,
  universityId: string,
): Promise<{ rows: UniversityExam[]; error: string | null }> {
  const rows: UniversityExam[] = [];
  const pageSize = 1000;
  let from = 0;
  while (true) {
    const result = await admin
      .from('universities_exams')
      .select(EXAM_COLUMNS)
      .eq('university_id', universityId)
      .range(from, from + pageSize - 1);
    if (result.error) return { rows: [], error: result.error.message };
    const chunk = ((result.data || []) as unknown) as UniversityExam[];
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
    from += pageSize;
  }
  return { rows, error: null };
}

export async function GET(request: Request, context: { params: { id: string } }) {
  const auth = await requireGuardianSession(request);
  if ('error' in auth) return auth.error;

  const universityId = text(context.params.id);
  if (!universityId) return NextResponse.json({ error: '大学が指定されていません。' }, { status: 400 });

  const listed = await listGuardianStudents(auth.admin, auth.session.line_contact_id);
  if ('error' in listed) return NextResponse.json({ error: listed.error }, { status: 500 });

  let allowed = false;
  for (const student of listed.students) {
    const plans = await listStudentPlans(auth.admin, student.id);
    if (plans.error) return NextResponse.json({ error: plans.error }, { status: 500 });
    if (plans.plans.some((plan) => plan.university.id === universityId)) {
      allowed = true;
      break;
    }
  }
  if (!allowed) return NextResponse.json({ error: 'この大学情報は閲覧できません。' }, { status: 403 });

  const universityResult = await auth.admin
    .from('universities')
    .select('id,university_code,name,category,region_block,official_exam_url,verification_status,summary_2027_changes')
    .eq('id', universityId)
    .limit(1);
  if (universityResult.error) return NextResponse.json({ error: universityResult.error.message }, { status: 500 });
  const university = (universityResult.data?.[0] || null) as UniversityRecord | null;
  if (!university) return NextResponse.json({ error: '大学が見つかりません。' }, { status: 404 });

  const changesResult = await auth.admin
    .from('university_changes_2027')
    .select('id,university_id,faculty,department,schedule_name,method_name,change_type,before_2026,after_2027,source_url')
    .eq('university_id', universityId);
  if (changesResult.error) return NextResponse.json({ error: changesResult.error.message }, { status: 500 });

  const examsResult = await fetchUniversityExams(auth.admin, universityId);
  if (examsResult.error) return NextResponse.json({ error: examsResult.error }, { status: 500 });
  const resultsHistory = await fetchUniversityHistory(auth.admin, universityId);

  const exams = examsResult.rows.sort((a, b) => {
    const typeA = TYPE_ORDER[text(a.selection_type)] ?? 99;
    const typeB = TYPE_ORDER[text(b.selection_type)] ?? 99;
    if (typeA !== typeB) return typeA - typeB;
    const facultyScore = getFacultySortScore(text(a.faculty)) - getFacultySortScore(text(b.faculty));
    if (facultyScore !== 0) return facultyScore;
    const faculty = compareJa(text(a.faculty), text(b.faculty));
    if (faculty !== 0) return faculty;
    return compareJa(text(a.method_name), text(b.method_name));
  });

  const changes = ((changesResult.data || []) as UniversityChange[]).sort((a, b) => {
    const facultyScore = getFacultySortScore(text(a.faculty)) - getFacultySortScore(text(b.faculty));
    if (facultyScore !== 0) return facultyScore;
    const faculty = compareJa(text(a.faculty), text(b.faculty));
    if (faculty !== 0) return faculty;
    return compareJa(text(a.change_type), text(b.change_type));
  });

  return NextResponse.json({
    university: {
      ...university,
      official_exam_url: text(university.official_exam_url),
      verification_status: text(university.verification_status),
      summary_2027_changes: text(university.summary_2027_changes),
    },
    changes,
    exams,
    faculties: sortFaculties(exams.map((exam) => text(exam.faculty))),
    exam_counts_by_type: Object.fromEntries(SELECTION_TYPES.map((type) => [type, exams.filter((exam) => exam.selection_type === type).length])),
    has_changes_2027: Boolean(text(university.summary_2027_changes)) || changes.length > 0,
    selection_types: SELECTION_TYPES.filter((type) => isSelectionType(type)),
    results_history: resultsHistory,
  });
}
