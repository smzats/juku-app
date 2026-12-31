import {
  classifyEnglishCertUsage,
  expandMathScope,
  type EnglishCertType,
} from '@/lib/examTheme';
import type { ExamItemMap, ExamSectionDetails, ExamSubjectDetail } from '@/lib/examTypes';

export function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function displayRaw(value: unknown): string {
  const raw = text(value);
  return raw || '—';
}

export function isMarkOnly(value: string): boolean {
  return /^[●○◆◇■□※\s]+$/.test(value);
}

export function hasStructuredSection(section?: ExamSectionDetails | null): boolean {
  if (!section) return false;
  const subjects = section.subjects && Object.keys(section.subjects).length > 0;
  const items = section.items && Object.values(section.items).some((item) => item && Object.keys(item).length > 0);
  return Boolean(subjects || items);
}

export function sectionRemarks(section?: ExamSectionDetails | null): string {
  return text(section?.remarks);
}

export function safeSubjectCount(raw?: string | null): string {
  const value = text(raw);
  if (!value || value === '-' || value === '—' || value === '0') return '';
  if (/^\d+$/.test(value) && Number(value) >= 20) return '';
  return value;
}

export function subjectOf(section: ExamSectionDetails | undefined, name: string): ExamSubjectDetail | undefined {
  return section?.subjects?.[name];
}

export function itemsOf(section: ExamSectionDetails | undefined, name: string): ExamItemMap {
  return section?.items?.[name] || {};
}

export function kokugoScope(note: string): {
  modern: boolean;
  classic: boolean;
  kanbun: boolean;
  asterisk: boolean;
} {
  const raw = text(note);
  const asterisk = raw.includes('※');
  const body = raw.replace(/※/g, '');
  if (!body) return { modern: true, classic: true, kanbun: true, asterisk };
  if (body.includes('近') || body.includes('古漢') || (body.includes('古') && body.includes('漢'))) {
    return { modern: true, classic: false, kanbun: false, asterisk };
  }
  if (body.includes('漢')) return { modern: true, classic: true, kanbun: false, asterisk };
  if (body.includes('古')) return { modern: true, classic: false, kanbun: true, asterisk };
  return { modern: true, classic: true, kanbun: true, asterisk };
}

export function choiceCountLabel(count?: string | null): string {
  const value = text(count);
  if (!value || value === '*' || value === '-' || value === '—') return '選択';
  return `${value}科目選択`;
}

export function scienceRangeLabel(raw: string): string {
  const value = text(raw);
  if (!value || isMarkOnly(value)) return '';
  if (value === '基' || value === '基礎') return '基礎';
  if (value === '全') return '基礎・専門';
  if (value.includes('基') && !value.includes('基礎')) return value.replace(/基/g, '基礎');
  return value;
}

export function socialNoteLabel(raw: string): string {
  const value = text(raw);
  if (!value || isMarkOnly(value)) return '';
  if (value.includes('総探')) return value.replace(/総探/g, '歴史総合・探究');
  if (value === '総') return '歴史総合';
  return value.replace(/探(?!究)/g, '探究');
}

export function mathScopeTags(items: ExamItemMap): string[] {
  return (['A', 'B', 'C'] as const)
    .map((key) => {
      const raw = text(items[`${key}範囲`]);
      if (!raw) return '';
      return `${key}: ${expandMathScope(raw)}`;
    })
    .filter(Boolean);
}

export function englishCertTypes(items: ExamItemMap, remarks: string): EnglishCertType[] {
  const cert = text(items['英語資格']);
  const usage = text(items['資格活用']);
  const certText = cert && !isMarkOnly(cert) ? cert : '';
  const mentioned = Boolean(cert || usage || /英語資格|英検|英外検|TOEFL|TEAP|IELTS|GTEC/.test(remarks));
  if (!mentioned) return [];
  return classifyEnglishCertUsage([usage, certText].filter(Boolean).join(' '), remarks);
}

export function maxScoreLabel(raw: string | undefined, numeric: number | null): string {
  const preferred = text(raw);
  if (preferred) return preferred;
  if (numeric == null) return '';
  return String(numeric);
}

export function capacityBadgeLabel(raw: unknown): string {
  const cap = text(raw);
  if (!cap) return '';
  if (cap.length >= 15 || /非公開|未公表|非公表|要項参照|募集要項/.test(cap)) return '定員 要確認';
  return `定員 ${cap}`;
}

export function splitRemarksColumns(remarks: string): string[] {
  const raw = text(remarks);
  if (!raw) return [];
  const parts = raw.split(/[・･\n]/).map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 ? parts : [raw];
}

const CT_SCIENCE_ORDER = ['物理基礎', '化学基礎', '生物基礎', '地学基礎', '物理', '化学', '生物', '地学'];
const CT_SOCIAL_ORDER = [
  '地理総合・地理探究',
  '歴史総合・日本史探究',
  '歴史総合・世界史探究',
  '公共・倫理',
  '公共・政治経済',
  '地理総合・歴史総合・公共',
];
const INDIV_SCIENCE = ['物理', '化学', '生物', '地学'];
const INDIV_SOCIAL = ['世界史', '日本史', '地理', '公共', '倫理', '政治経済'];
const OTHER_SUBJECTS = ['総合問題', '小論文', '実技', '面接', '調査書', 'その他'];

export function orderedKeys(items: ExamItemMap, preferred: string[], skip: string[] = []): string[] {
  const skipSet = new Set(skip);
  const seen = new Set<string>();
  const keys: string[] = [];
  preferred.forEach((key) => {
    if (items[key] && !skipSet.has(key)) {
      keys.push(key);
      seen.add(key);
    }
  });
  Object.keys(items).forEach((key) => {
    if (!seen.has(key) && !skipSet.has(key) && !key.endsWith('範囲') && !key.endsWith('注釈')) keys.push(key);
  });
  return keys;
}

export const SUBJECT_ORDERS = {
  ctScience: CT_SCIENCE_ORDER,
  ctSocial: CT_SOCIAL_ORDER,
  indivScience: INDIV_SCIENCE,
  indivSocial: INDIV_SOCIAL,
  other: OTHER_SUBJECTS,
};
