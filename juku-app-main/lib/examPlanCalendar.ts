import type { CalendarBarKind, CalendarEventType } from '@/lib/examTheme';
import { getDefaultExamYear, type ExamPlanCustomDates, type StudentExamPlanView } from '@/lib/examTypes';

export type CalendarFilter = 'すべて' | '試験日のみ' | '締切のみ';

export type PlanCalendarEvent = {
  id: string;
  planId: string;
  universityId: string;
  examId: string;
  date: string;
  type: CalendarEventType;
  barKind: CalendarBarKind;
  label: string;
  shortLabel: string;
  universityName: string;
  faculty: string;
  department: string;
  methodName: string;
  selectionType: string;
  priority: number;
  custom: boolean;
};

export type PlanAlert = {
  id: string;
  title: string;
  detail: string;
};

export type ResolvedPlanDates = {
  app_deadline_date: string;
  exam_date_1: string;
  exam_date_2: string;
  result_date: string;
  result_date_2: string;
  procedure_1_date: string;
  procedure_2_date: string;
  customKeys: string[];
};

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function isoDate(value: unknown): string {
  const raw = text(value);
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : '';
}

function hasCustomKey(custom: ExamPlanCustomDates, key: keyof ExamPlanCustomDates): boolean {
  return Object.prototype.hasOwnProperty.call(custom, key) && isoDate(custom[key]) !== '';
}

function customOrOfficial(custom: ExamPlanCustomDates, key: keyof ExamPlanCustomDates, fallback: string | null): string {
  if (hasCustomKey(custom, key)) return isoDate(custom[key]);
  return isoDate(fallback);
}

function hasFirstAnnounceMark(raw: string): boolean {
  return raw.includes('(1次発表)') || raw.includes('（1次発表）');
}

function isRealDate(year: number, month: number, day: number): boolean {
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function remarkFirstResultDate(remarks: string, fiscalYear: number): string {
  const match = text(remarks).match(/1次発表\s*(\d{1,2})\/(\d{1,2})/);
  if (!match) return '';
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (!Number.isInteger(fiscalYear) || fiscalYear < 1) return '';
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) return '';
  const year = month >= 8 ? fiscalYear - 1 : fiscalYear;
  if (!isRealDate(year, month, day)) return '';
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function autoShortLabel(plan: StudentExamPlanView): string {
  const university = text(plan.university.name).replace(/\s/g, '').replace(/大学$/, '').replace(/大$/, '');
  const faculty = text(plan.exam.faculty).replace(/\s/g, '').replace(/学部$/, '').replace(/学群$/, '');
  const methodText = `${plan.exam.selection_type} ${plan.exam.method_name} ${plan.exam.schedule_name}`;
  let kind = '一';
  if (plan.exam.selection_type === '共テ利用' || /共通テスト|共テ/.test(methodText)) kind = '共';
  else if (plan.exam.selection_type === '総合型') kind = '総';
  else if (plan.exam.selection_type === '学校推薦型') kind = '推';
  const countMatch = methodText.match(/(\d+)\s*科目/);
  const method = `${kind}${countMatch ? countMatch[1] : ''}`.slice(0, 2);
  return `${university.slice(0, 1)}${faculty.slice(0, 1)}${method}`.slice(0, 4);
}

export function planShortLabel(plan: StudentExamPlanView): string {
  const custom = text(plan.custom_dates?.short_label);
  if (custom) return custom.slice(0, 4);
  return autoShortLabel(plan);
}

export function hasCustomAdjustment(plan: StudentExamPlanView): boolean {
  const custom = plan.custom_dates || {};
  return (Object.keys(custom) as Array<keyof ExamPlanCustomDates>).some((key) => {
    if (key === 'short_label') return Boolean(text(custom.short_label));
    return Boolean(isoDate(custom[key]));
  });
}

export function resolvePlanDates(plan: StudentExamPlanView): ResolvedPlanDates {
  const custom = plan.custom_dates || {};
  const officialExam1 = isoDate(plan.exam.exam_date_1);
  const officialExam2 = isoDate(plan.exam.exam_date_2);
  const officialResult = isoDate(plan.exam.result_date);
  const markedFirstResult = hasFirstAnnounceMark(text(plan.exam.exam_date_1_raw)) ? officialExam1 : '';
  const remarkFirstResult = remarkFirstResultDate(plan.exam.schedule_remarks, Number(plan.exam.fiscal_year));

  let exam1 = '';
  if (hasCustomKey(custom, 'exam_date_1')) exam1 = isoDate(custom.exam_date_1);
  else if (!markedFirstResult) exam1 = officialExam1;

  const exam2 = customOrOfficial(custom, 'exam_date_2', plan.exam.exam_date_2);

  let result1 = '';
  if (hasCustomKey(custom, 'result_date')) result1 = isoDate(custom.result_date);
  else if (markedFirstResult) result1 = markedFirstResult;
  else if (remarkFirstResult) result1 = remarkFirstResult;
  else result1 = officialResult;

  let result2 = '';
  if (hasCustomKey(custom, 'result_date_2')) result2 = isoDate(custom.result_date_2);
  else if (!hasCustomKey(custom, 'result_date') && result1 && officialResult && officialResult !== result1) {
    const splitByMark = Boolean(markedFirstResult) && Boolean(officialExam2);
    const splitByRemark = Boolean(remarkFirstResult);
    if (splitByMark || splitByRemark) result2 = officialResult;
  }

  if (result2 && result2 === result1) result2 = '';

  const customKeys = (Object.keys(custom) as Array<keyof ExamPlanCustomDates>).filter((key) => (
    key === 'short_label' ? Boolean(text(custom.short_label)) : Boolean(isoDate(custom[key]))
  ));

  return {
    app_deadline_date: customOrOfficial(custom, 'app_deadline_date', plan.exam.app_deadline_date),
    exam_date_1: exam1,
    exam_date_2: exam2,
    result_date: result1,
    result_date_2: result2,
    procedure_1_date: customOrOfficial(custom, 'procedure_1_date', plan.exam.procedure_1_date),
    procedure_2_date: customOrOfficial(custom, 'procedure_2_date', plan.exam.procedure_2_date),
    customKeys,
  };
}

export function buildPlanEvents(plans: StudentExamPlanView[]): PlanCalendarEvent[] {
  const events: PlanCalendarEvent[] = [];
  plans.forEach((plan) => {
    const dates = resolvePlanDates(plan);
    const shortLabel = planShortLabel(plan);
    const base = {
      planId: plan.id,
      universityId: plan.university.id,
      examId: plan.exam.id,
      shortLabel,
      universityName: plan.university.name,
      faculty: plan.exam.faculty,
      department: plan.exam.department,
      methodName: plan.exam.method_name || plan.exam.schedule_name || plan.exam.selection_type,
      selectionType: plan.exam.selection_type,
      priority: plan.priority,
    };
    const push = (
      type: CalendarEventType,
      barKind: CalendarBarKind,
      date: string,
      label: string,
      suffix: string,
      customKey: keyof ExamPlanCustomDates,
    ) => {
      if (!date) return;
      events.push({
        ...base,
        id: `${plan.id}-${suffix}`,
        date,
        type,
        barKind,
        label,
        custom: hasCustomKey(plan.custom_dates || {}, customKey),
      });
    };
    push('application', 'application', dates.app_deadline_date, '出願締切', 'app', 'app_deadline_date');
    push('exam', 'exam1', dates.exam_date_1, dates.exam_date_2 ? '試験日1次' : '試験日', 'exam1', 'exam_date_1');
    push('exam', 'exam2', dates.exam_date_2, '試験日2次', 'exam2', 'exam_date_2');
    push('result', 'result1', dates.result_date, dates.result_date_2 ? '合格発表1次' : '合格発表', 'result1', 'result_date');
    push('result', 'result2', dates.result_date_2, '合格発表2次', 'result2', 'result_date_2');
    push('procedure', 'procedure1', dates.procedure_1_date, '1次手続締切', 'proc1', 'procedure_1_date');
    push('procedure', 'procedure2', dates.procedure_2_date, '2次手続締切', 'proc2', 'procedure_2_date');
  });
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.priority - b.priority);
}

export function filterPlanEvents(events: PlanCalendarEvent[], filter: CalendarFilter): PlanCalendarEvent[] {
  if (filter === '試験日のみ') return events.filter((event) => event.type === 'exam');
  if (filter === '締切のみ') return events.filter((event) => event.type === 'application' || event.type === 'procedure');
  return events;
}

export function initialCalendarMonth(events: PlanCalendarEvent[], today = new Date()): { year: number; month: number } {
  const examYear = getDefaultExamYear(today);
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const upcoming = events.find((event) => event.date >= todayKey);
  const target = upcoming?.date || events[0]?.date || `${examYear}-01-01`;
  return { year: Number(target.slice(0, 4)), month: Number(target.slice(5, 7)) };
}

export function calendarMonthRange(examYear = getDefaultExamYear()): Array<{ year: number; month: number }> {
  return [
    { year: examYear, month: 1 },
    { year: examYear, month: 2 },
    { year: examYear, month: 3 },
  ];
}

export function countEventsBeforeExamJanuary(events: PlanCalendarEvent[], examYear = getDefaultExamYear()): number {
  const start = `${examYear - 1}-04-01`;
  const end = `${examYear}-01-01`;
  return events.filter((event) => event.date >= start && event.date < end).length;
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function examOverlapDates(events: PlanCalendarEvent[]): Set<string> {
  const counts = new Map<string, number>();
  events.filter((event) => event.type === 'exam').forEach((event) => {
    counts.set(event.date, (counts.get(event.date) || 0) + 1);
  });
  return new Set(Array.from(counts.entries()).filter(([, count]) => count >= 2).map(([date]) => date));
}

export function buildPlanAlerts(plans: StudentExamPlanView[]): PlanAlert[] {
  const alerts: PlanAlert[] = [];
  const examSlots = plans.flatMap((plan) => {
    const dates = resolvePlanDates(plan);
    return [dates.exam_date_1, dates.exam_date_2]
      .filter(Boolean)
      .map((date) => ({
        date,
        plan,
        label: `${plan.university.name} ${plan.exam.method_name || plan.exam.faculty}`,
      }));
  });

  const byDate = new Map<string, typeof examSlots>();
  examSlots.forEach((slot) => {
    const list = byDate.get(slot.date) || [];
    list.push(slot);
    byDate.set(slot.date, list);
  });
  byDate.forEach((slots, date) => {
    const uniquePlans = Array.from(new Set(slots.map((slot) => slot.plan.id)));
    if (uniquePlans.length < 2) return;
    alerts.push({
      id: `overlap-${date}`,
      title: '試験日が重複しています',
      detail: `${date} に ${slots.map((slot) => slot.label).join(' / ')}`,
    });
  });

  const examDates = Array.from(byDate.keys()).sort();
  examDates.forEach((date) => {
    const next = addDays(date, 1);
    if (!byDate.has(next)) return;
    const left = byDate.get(date) || [];
    const right = byDate.get(next) || [];
    const leftIds = new Set(left.map((slot) => slot.plan.id));
    const consecutive = right.some((slot) => !leftIds.has(slot.plan.id)) || left.length + right.length > 1;
    if (!consecutive) return;
    alerts.push({
      id: `consecutive-${date}`,
      title: '連日受験があります',
      detail: `${date} と ${next} に試験日があります。`,
    });
  });

  plans.forEach((plan) => {
    const dates = resolvePlanDates(plan);
    if (!dates.procedure_1_date) return;
    plans.forEach((other) => {
      if (other.id === plan.id) return;
      const otherDates = resolvePlanDates(other);
      const otherResult = otherDates.result_date_2 || otherDates.result_date;
      if (!otherResult) return;
      const higherOrOther = other.priority < plan.priority || other.university.id !== plan.university.id;
      if (!higherOrOther) return;
      if (dates.procedure_1_date < otherResult) {
        alerts.push({
          id: `fee-${plan.id}-${other.id}`,
          title: '入学金締切が合格発表より前です',
          detail: `${plan.university.name} の1次手続締切 ${dates.procedure_1_date} が、${other.university.name} の合格発表 ${otherResult} より前です。`,
        });
      }
    });
  });

  return alerts;
}

export function monthMatrix(year: number, month: number): Array<Array<string | null>> {
  const first = new Date(year, month - 1, 1);
  const startWeekday = first.getDay();
  const lastDate = new Date(year, month, 0).getDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= lastDate; day += 1) {
    cells.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: Array<Array<string | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
