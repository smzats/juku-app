import {
  hasStructuredSection,
  itemsOf,
  orderedKeys,
  SUBJECT_ORDERS,
  subjectOf,
  text,
} from '@/components/exams/examDisplay';
import { resolveReqMark, type ReqMarkKey, type SubjectKey } from '@/lib/examTheme';
import type { ExamSectionDetails, StudentExamPlanView } from '@/lib/examTypes';

export type RequiredSubjectSource = {
  planId: string;
  universityName: string;
  faculty: string;
  methodName: string;
  mark: ReqMarkKey | null;
  markRaw: string;
};

export type RequiredSubjectRow = {
  key: string;
  examKind: 'ct' | 'indiv';
  subjectKey: SubjectKey;
  label: string;
  items: string[];
  sources: RequiredSubjectSource[];
};

export type RemarksOnlyRow = {
  planId: string;
  universityName: string;
  faculty: string;
  methodName: string;
  examKind: 'ct' | 'indiv';
  remarks: string;
};

function sourceOf(plan: StudentExamPlanView, markRaw: string): RequiredSubjectSource {
  return {
    planId: plan.id,
    universityName: plan.university.name,
    faculty: plan.exam.faculty,
    methodName: plan.exam.method_name || plan.exam.schedule_name || plan.exam.selection_type,
    mark: resolveReqMark(markRaw),
    markRaw: text(markRaw),
  };
}

function pushRow(
  rows: Map<string, RequiredSubjectRow>,
  examKind: 'ct' | 'indiv',
  subjectKey: SubjectKey,
  label: string,
  items: string[],
  source: RequiredSubjectSource,
) {
  const key = `${examKind}:${label}`;
  const current = rows.get(key) || { key, examKind, subjectKey, label, items: [], sources: [] };
  items.forEach((item) => {
    if (item && !current.items.includes(item)) current.items.push(item);
  });
  current.sources.push(source);
  rows.set(key, current);
}

function collectSection(
  plan: StudentExamPlanView,
  examKind: 'ct' | 'indiv',
  section: ExamSectionDetails | undefined,
  rows: Map<string, RequiredSubjectRow>,
  remarksOnly: RemarksOnlyRow[],
) {
  if (!section) return;
  if (!hasStructuredSection(section)) {
    const remarks = text(section.remarks);
    if (!remarks) return;
    remarksOnly.push({
      planId: plan.id,
      universityName: plan.university.name,
      faculty: plan.exam.faculty,
      methodName: plan.exam.method_name || plan.exam.schedule_name || plan.exam.selection_type,
      examKind,
      remarks,
    });
    return;
  }

  const english = subjectOf(section, '外国語');
  const englishItems = itemsOf(section, '外国語');
  if (english || Object.keys(englishItems).length > 0) {
    pushRow(rows, examKind, 'english', '英語', [], sourceOf(plan, english?.req || englishItems['英語'] || ''));
  }

  const kokugo = subjectOf(section, '国語');
  const kokugoItems = itemsOf(section, '国語');
  if (kokugo || Object.keys(kokugoItems).length > 0) {
    pushRow(rows, examKind, 'japanese', '国語', [], sourceOf(plan, kokugo?.req || kokugoItems['国語'] || kokugoItems.mark || ''));
  }

  if (examKind === 'ct') {
    const social = subjectOf(section, '地歴公民');
    const items = itemsOf(section, '地歴公民');
    if (social || Object.keys(items).length > 0) {
      const list = orderedKeys(items, SUBJECT_ORDERS.ctSocial, ['判定方法']);
      pushRow(rows, examKind, 'social', '地歴公民', list, sourceOf(plan, social?.req || ''));
    }
  } else {
    const history = subjectOf(section, '地歴');
    const civics = subjectOf(section, '公民');
    const items = itemsOf(section, '地歴・公民');
    if (history || civics || Object.keys(items).length > 0) {
      const list = SUBJECT_ORDERS.indivSocial.filter((name) => text(items[name]) || text(items[`${name}注釈`]));
      pushRow(rows, examKind, 'social', '地歴公民', list, sourceOf(plan, history?.req || civics?.req || ''));
    }
  }

  const math = subjectOf(section, '数学');
  const mathItems = itemsOf(section, '数学');
  if (math || Object.keys(mathItems).length > 0) {
    pushRow(rows, examKind, 'math', '数学', [], sourceOf(plan, math?.req || ''));
  }

  const science = subjectOf(section, '理科');
  const scienceItems = itemsOf(section, '理科');
  if (science || Object.keys(scienceItems).length > 0) {
    const list = examKind === 'ct'
      ? orderedKeys(scienceItems, SUBJECT_ORDERS.ctScience, ['判定方法', '重複選択'])
      : SUBJECT_ORDERS.indivScience.filter((name) => text(scienceItems[name]) || text(scienceItems[`${name}範囲`]));
    pushRow(rows, examKind, 'science', '理科', list, sourceOf(plan, science?.req || ''));
  }

  const info = subjectOf(section, '情報');
  const infoItems = itemsOf(section, '情報');
  if (info || Object.keys(infoItems).length > 0) {
    pushRow(rows, examKind, 'info', '情報', Object.keys(infoItems), sourceOf(plan, info?.req || ''));
  }

  SUBJECT_ORDERS.other.forEach((name) => {
    const subject = subjectOf(section, name);
    if (!subject) return;
    pushRow(rows, examKind, 'other', name, [], sourceOf(plan, subject.req || ''));
  });
}

export function buildRequiredSubjects(plans: StudentExamPlanView[]): {
  rows: RequiredSubjectRow[];
  remarksOnly: RemarksOnlyRow[];
} {
  const rows = new Map<string, RequiredSubjectRow>();
  const remarksOnly: RemarksOnlyRow[] = [];
  plans.forEach((plan) => {
    const details = plan.exam.details || {};
    collectSection(plan, 'ct', details.ct, rows, remarksOnly);
    collectSection(plan, 'indiv', details.indiv, rows, remarksOnly);
  });
  return { rows: Array.from(rows.values()), remarksOnly };
}
