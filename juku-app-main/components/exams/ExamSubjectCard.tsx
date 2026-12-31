'use client';

import type { ReactNode } from 'react';
import { ShieldCheck } from '@/components/exams/icons';
import {
  SUBJECT_ORDERS,
  capacityBadgeLabel,
  choiceCountLabel,
  englishCertTypes,
  hasStructuredSection,
  itemsOf,
  kokugoScope,
  mathScopeTags,
  maxScoreLabel,
  orderedKeys,
  safeSubjectCount,
  scienceRangeLabel,
  sectionRemarks,
  socialNoteLabel,
  splitRemarksColumns,
  subjectOf,
  text,
} from '@/components/exams/examDisplay';
import {
  ENGLISH_CERT_THEME,
  REQ_MARK_THEME,
  resolveReqMark,
  type ReqMarkKey,
  type SubjectKey,
} from '@/lib/examTheme';
import type { ExamDetails, ExamItemMap, ExamSectionDetails, UniversityExam } from '@/lib/examTypes';

const CHIP_ON = 'rounded-md border border-transparent px-2.5 py-0.5 text-xs font-bold text-white';
const CHIP_OFF_JP = 'rounded-md border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-400 line-through';
const CHIP_OFF_MATH = 'rounded-md border border-dashed border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-400 line-through';

const SUBJECT_PILL: Record<SubjectKey, string> = {
  english: 'bg-rose-50 text-rose-700 border-rose-200',
  japanese: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  social: 'bg-orange-50 text-orange-700 border-orange-200',
  math: 'bg-blue-50 text-blue-700 border-blue-200',
  science: 'bg-purple-50 text-purple-700 border-purple-200',
  info: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  other: 'bg-slate-100 text-slate-700 border-slate-200',
};

function numericScore(raw: string): number | null {
  if (!/^\d+(\.\d+)?$/.test(raw)) return null;
  return Number(raw);
}

function kokugoNote(note: string): string {
  const scope = kokugoScope(note);
  if (!scope.classic && !scope.kanbun) return '古文・漢文は除外';
  if (scope.classic && !scope.kanbun) return '漢文は除外';
  if (!scope.classic && scope.kanbun) return '古文は除外';
  if (scope.asterisk) return '備考を確認';
  return '';
}

function kokugoSource(note: string, remarks: string): string {
  const scope = kokugoScope(note);
  if (!scope.classic || !scope.kanbun) return note;
  if (/漢文を除|漢文は除外|漢文除外/.test(remarks)) return `${note} 漢`.trim();
  if (/(古文[・･]?漢文|古漢).{0,8}除|現代文のみ/.test(remarks)) return `${note} 古漢`.trim();
  return note;
}

function certMentioned(items: ExamItemMap, remarks: string): boolean {
  return Boolean(text(items['英語資格']) || text(items['資格活用']) || /英語資格|英外検|英検|TOEFL|TEAP|IELTS|GTEC/.test(remarks));
}

function ScoreBits({ raw, label }: { raw: string; label: string }) {
  if (!raw) return null;
  const numeric = numericScore(raw);
  return (
    <span>
      {label}{' '}
      <strong className="text-sm font-extrabold text-slate-900">{numeric == null ? raw : raw}</strong>
      {numeric == null ? '' : '点'}
    </span>
  );
}

function MarkPill({ raw }: { raw?: string }) {
  const key = resolveReqMark(raw);
  if (!key) return null;
  const theme = REQ_MARK_THEME[key];
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold leading-none whitespace-nowrap ${theme.className}`}>
      {theme.shortLabel}
    </span>
  );
}

function Points({ points }: { points?: string }) {
  if (!text(points)) return null;
  return (
    <div className="text-right leading-none tabular-nums">
      <strong className="text-sm font-extrabold text-slate-900">{points}</strong>
      <span className="ml-0.5 text-[10px] text-slate-500">点</span>
    </div>
  );
}

function LegendBar() {
  const items: Array<{ key: ReqMarkKey; box: string; label: string }> = [
    { key: 'required', box: 'rounded-md bg-slate-900 px-1.5 py-0.5 text-[10px] leading-none text-white', label: '必須' },
    { key: 'groupChoice', box: 'rounded-md border border-slate-400 bg-white px-1.5 py-0.5 text-[10px] leading-none text-slate-700', label: '教科内選択' },
    { key: 'crossRequired', box: 'rounded-md bg-slate-600 px-1.5 py-0.5 text-[10px] leading-none text-white', label: '他教科選択(必)' },
    { key: 'crossChoice', box: 'rounded-md border border-dashed border-slate-300 bg-white px-1.5 py-0.5 text-[10px] leading-none text-slate-500', label: '他教科選択' },
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-bold text-slate-700">
      {items.map((item) => (
        <span key={item.key} className="inline-flex items-center gap-1 whitespace-nowrap">
          <span className={item.box}>{REQ_MARK_THEME[item.key].symbol}</span>
          {item.label}
        </span>
      ))}
    </div>
  );
}

function EnglishCertBox({ items, remarks }: { items: ExamItemMap; remarks: string }) {
  if (!certMentioned(items, remarks)) return null;
  const types = englishCertTypes(items, remarks);
  const description = types.length
    ? types.map((type) => ENGLISH_CERT_THEME[type].description).join(' / ')
    : (remarks || '英語資格を活用できる');
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-2.5 space-y-1.5">
      {types.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {types.map((type) => (
            <span key={type} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${ENGLISH_CERT_THEME[type].className}`}>
              <ShieldCheck className="h-3 w-3" />
              {ENGLISH_CERT_THEME[type].label}
            </span>
          ))}
        </div>
      )}
      <p className="text-[11px] font-medium leading-relaxed text-slate-600">{description}</p>
    </div>
  );
}

function EnglishBody({ kind, section, remarks }: { kind: 'ct' | 'indiv'; section: ExamSectionDetails; remarks: string }) {
  const items = itemsOf(section, '外国語');
  const listening = kind === 'indiv' ? text(items['リスニング']) : '';
  const readingPts = text(items['R配点']);
  const listeningPts = text(items['L配点']);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-extrabold text-slate-900">英語</span>
        {listening ? <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">リスニングあり</span> : null}
        {kind === 'ct' && (readingPts || listeningPts) ? (
          <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-rose-700">
            {`R ${readingPts || '—'} / L ${listeningPts || '—'}`}
          </span>
        ) : null}
      </div>
      <EnglishCertBox items={items} remarks={remarks} />
    </div>
  );
}

function KokugoBody({ note, remarks }: { note: string; remarks: string }) {
  const source = kokugoSource(note, remarks);
  const scope = kokugoScope(source);
  const exclude = kokugoNote(source);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        <span className={scope.modern ? `${CHIP_ON} bg-emerald-600` : CHIP_OFF_JP}>現代文</span>
        <span className={scope.classic ? `${CHIP_ON} bg-emerald-600` : CHIP_OFF_JP}>古文</span>
        <span className={scope.kanbun ? `${CHIP_ON} bg-emerald-600` : CHIP_OFF_JP}>漢文</span>
      </div>
      {exclude ? <p className="text-[11px] text-slate-500">※{exclude}</p> : null}
    </div>
  );
}

function MathBody({ kind, items }: { kind: 'ct' | 'indiv'; items: ExamItemMap }) {
  if (kind === 'ct') {
    const keys = ['数学Ⅰ', '数学ⅠA', '数学ⅡBC'] as const;
    return (
      <div className="flex flex-wrap gap-1.5">
        {keys.map((key) => (
          <span key={key} className={text(items[key]) ? `${CHIP_ON} bg-blue-600` : CHIP_OFF_MATH}>{key}</span>
        ))}
      </div>
    );
  }
  const keys = [
    { key: 'Ⅰ', label: '数Ⅰ', highlight: false },
    { key: 'Ⅱ', label: '数Ⅱ', highlight: false },
    { key: 'Ⅲ', label: '数Ⅲ', highlight: true },
    { key: 'A', label: 'A', highlight: false },
    { key: 'B', label: 'B', highlight: false },
    { key: 'C', label: 'C', highlight: false },
  ];
  const tags = mathScopeTags(items);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {keys.map((item) => (
          <span
            key={item.key}
            className={text(items[item.key]) ? `${CHIP_ON} ${item.highlight ? 'bg-blue-800' : 'bg-blue-600'}` : CHIP_OFF_MATH}
          >
            {item.label}
          </span>
        ))}
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.map((tag) => (
            <span key={tag} className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">{tag}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function ChoiceList({
  tone,
  label,
  rows,
  extra,
}: {
  tone: 'social' | 'science';
  label: string;
  rows: Array<{ name: string; note?: string }>;
  extra?: ReactNode;
}) {
  const box = tone === 'social' ? 'border-orange-200 bg-orange-50/50' : 'border-purple-200 bg-purple-50/50';
  const badge = tone === 'social' ? 'bg-orange-500' : 'bg-purple-600';
  const dot = tone === 'social' ? 'bg-orange-500' : 'bg-purple-500';
  return (
    <div className={`rounded-xl border p-2.5 space-y-1.5 ${box}`}>
      <div className="flex flex-wrap gap-1.5">
        <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold text-white ${badge}`}>{label}</span>
        {extra}
      </div>
      <ul className="space-y-1">
        {rows.map((row) => (
          <li key={row.name} className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
            <span>{row.name}</span>
            {row.note ? <span className="text-[11px] font-medium text-slate-500">{row.note}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SubjectRow({
  subject,
  label,
  req,
  points,
  children,
}: {
  subject: SubjectKey;
  label: string;
  req?: string;
  points?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2.5 px-3 py-3">
      <span className={`w-[68px] shrink-0 rounded-lg border py-1 text-center text-[11px] font-bold leading-tight ${SUBJECT_PILL[subject]}`}>
        {label}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
      <div className="flex min-w-[76px] shrink-0 flex-col items-end gap-1.5">
        <MarkPill raw={req} />
        <Points points={points} />
      </div>
    </div>
  );
}

function sectionRows(kind: 'ct' | 'indiv', section: ExamSectionDetails): ReactNode[] {
  const remarks = sectionRemarks(section);
  const rows: ReactNode[] = [];

  const english = subjectOf(section, '外国語');
  const englishItems = itemsOf(section, '外国語');
  if (english || Object.keys(englishItems).length > 0) {
    rows.push(
      <SubjectRow key="english" subject="english" label="英語" req={english?.req || englishItems['英語']} points={english?.points}>
        <EnglishBody kind={kind} section={section} remarks={remarks} />
      </SubjectRow>,
    );
  }

  const kokugo = subjectOf(section, '国語');
  const kokugoItems = itemsOf(section, '国語');
  if (kokugo || Object.keys(kokugoItems).length > 0) {
    const note = kind === 'ct' ? text(kokugoItems.note) : text(kokugoItems['除外範囲']);
    rows.push(
      <SubjectRow key="japanese" subject="japanese" label="国語" req={kokugo?.req || kokugoItems['国語'] || kokugoItems.mark} points={kokugo?.points}>
        <KokugoBody note={note} remarks={remarks} />
      </SubjectRow>,
    );
  }

  if (kind === 'ct') {
    const social = subjectOf(section, '地歴公民');
    const items = itemsOf(section, '地歴公民');
    if (social || Object.keys(items).length > 0) {
      const list = orderedKeys(items, SUBJECT_ORDERS.ctSocial, ['判定方法']).map((name) => ({ name }));
      const note = text(items['判定方法']);
      rows.push(
        <SubjectRow key="social" subject="social" label="地歴公民" req={social?.req} points={social?.points}>
          <ChoiceList tone="social" label={choiceCountLabel(social?.count)} rows={list} />
          {note ? <p className="text-[11px] text-slate-500">※判定方法 {note}</p> : null}
        </SubjectRow>,
      );
    }
  } else {
    const history = subjectOf(section, '地歴');
    const civics = subjectOf(section, '公民');
    const items = itemsOf(section, '地歴・公民');
    if (history || civics || Object.keys(items).length > 0) {
      const list = SUBJECT_ORDERS.indivSocial
        .filter((name) => text(items[name]) || text(items[`${name}注釈`]))
        .map((name) => ({ name, note: socialNoteLabel(items[`${name}注釈`] || '') }));
      rows.push(
        <SubjectRow key="social" subject="social" label="地歴公民" req={history?.req || civics?.req} points={history?.points || civics?.points}>
          <ChoiceList tone="social" label={choiceCountLabel(history?.count || civics?.count)} rows={list} />
        </SubjectRow>,
      );
    }
  }

  const math = subjectOf(section, '数学');
  const mathItems = itemsOf(section, '数学');
  if (math || Object.keys(mathItems).length > 0) {
    rows.push(
      <SubjectRow key="math" subject="math" label="数学" req={math?.req} points={math?.points}>
        <MathBody kind={kind} items={mathItems} />
      </SubjectRow>,
    );
  }

  const science = subjectOf(section, '理科');
  const scienceItems = itemsOf(section, '理科');
  if (science || Object.keys(scienceItems).length > 0) {
    const list = kind === 'ct'
      ? orderedKeys(scienceItems, SUBJECT_ORDERS.ctScience, ['判定方法', '重複選択']).map((name) => ({ name, note: scienceRangeLabel(scienceItems[name]) }))
      : SUBJECT_ORDERS.indivScience
          .filter((name) => text(scienceItems[name]) || text(scienceItems[`${name}範囲`]))
          .map((name) => ({ name, note: scienceRangeLabel(scienceItems[`${name}範囲`] || '') }));
    const patterns = kind === 'ct' ? (section.sci_patterns || []) : [];
    rows.push(
      <SubjectRow key="science" subject="science" label="理科" req={science?.req} points={science?.points}>
        <ChoiceList
          tone="science"
          label={choiceCountLabel(science?.count)}
          rows={list}
          extra={patterns.map((pattern) => (
            <span key={pattern} className="inline-block rounded-md bg-purple-600 px-2 py-0.5 text-[11px] font-bold text-white">{pattern}</span>
          ))}
        />
        {text(scienceItems['判定方法']) ? <p className="text-[11px] text-slate-500">※判定方法 {scienceItems['判定方法']}</p> : null}
      </SubjectRow>,
    );
  }

  const info = subjectOf(section, '情報');
  const infoItems = itemsOf(section, '情報');
  if (info || Object.keys(infoItems).length > 0) {
    rows.push(
      <SubjectRow key="info" subject="info" label="情報" req={info?.req} points={info?.points}>
        <div className="flex flex-wrap gap-1.5">
          {Object.keys(infoItems).map((name) => (
            <span key={name} className="rounded-md bg-cyan-50 px-2 py-0.5 text-xs font-bold text-cyan-700">{name}</span>
          ))}
        </div>
      </SubjectRow>,
    );
  }

  SUBJECT_ORDERS.other.forEach((name) => {
    const subject = subjectOf(section, name);
    if (!subject) return;
    rows.push(
      <SubjectRow key={name} subject="other" label={name} req={subject.req} points={subject.points}>
        <span className="text-xs font-semibold text-slate-700">{name}</span>
      </SubjectRow>,
    );
  });

  return rows;
}

function SectionBlock({ kind, section }: { kind: 'ct' | 'indiv'; section?: ExamSectionDetails }) {
  if (!section || !hasStructuredSection(section)) return null;
  const rows = sectionRows(kind, section);
  if (rows.length === 0) return null;
  const count = safeSubjectCount(section.subjects_count);
  const title = kind === 'ct' ? '共通テスト' : '個別学力検査（2次・独自）';
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between pt-0.5">
        <span className="text-xs font-extrabold text-slate-800">{title}</span>
        {count ? (
          <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
            {count}教科
          </span>
        ) : null}
      </div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {rows}
      </div>
      {text(section.two_stage) ? <p className="text-[11px] text-slate-500">2段階選抜 {section.two_stage}</p> : null}
      {text(section.documents) ? <p className="text-[11px] text-slate-500">提出書類 {section.documents}</p> : null}
      {sectionRemarks(section) ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium leading-relaxed text-slate-700 whitespace-pre-wrap">
          {sectionRemarks(section)}
        </p>
      ) : null}
    </div>
  );
}

function ScoreBar({ ct, indiv }: { ct: string; indiv: string }) {
  const ctNum = numericScore(ct);
  const indivNum = numericScore(indiv);
  const total = ctNum != null || indivNum != null ? (ctNum || 0) + (indivNum || 0) : null;
  if (!ct && !indiv) return null;
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-600">
      <div className="flex flex-wrap items-center gap-3">
        <ScoreBits raw={ct} label="共テ" />
        <ScoreBits raw={indiv} label="個別" />
      </div>
      {total != null ? (
        <span>合計 <strong className="text-sm font-extrabold text-slate-900">{total}</strong>点</span>
      ) : null}
    </div>
  );
}

function HolisticTable({ exam }: { exam: UniversityExam }) {
  const details: ExamDetails = exam.details || {};
  const sengan = details.sengan_heigan_raw
    || [exam.is_sengan ? '専願' : '', exam.is_heigan_ok == null ? '' : exam.is_heigan_ok ? '併願可' : '併願不可'].filter(Boolean).join(' / ')
    || '—';
  const kyote = exam.requires_kyote == null ? '' : exam.requires_kyote ? '共通テストを課す' : '共通テストなし';
  const rows = [
    ['専願 / 併願', sengan],
    ['現役 / 既卒', text(details.geneki_kisotsu) || '—'],
    ['評定平均基準', exam.gpa_raw || (exam.min_gpa == null ? '—' : String(exam.min_gpa))],
    ['出願資格・共テ課否', [details.qualifications, kyote].filter(Boolean).join(' / ') || '—'],
    ['選考内容・配点', text(details.selection_method) || '—'],
  ];
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {rows.map(([label, value]) => (
        <div key={label} className={`rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 ${label === '選考内容・配点' || label === '出願資格・共テ課否' ? 'col-span-2' : ''}`}>
          <p className="text-[10px] font-bold text-slate-500">{label}</p>
          <p className="mt-0.5 text-xs font-bold text-slate-800 whitespace-pre-wrap leading-snug">{value}</p>
        </div>
      ))}
    </div>
  );
}

export default function ExamSubjectCard({ exam, footer }: { exam: UniversityExam; footer?: ReactNode }) {
  const details: ExamDetails = exam.details || {};
  const holistic = exam.selection_type === '総合型' || exam.selection_type === '学校推薦型';
  const ctRaw = maxScoreLabel(details.max_score_ct_raw, exam.max_score_ct);
  const indivRaw = maxScoreLabel(details.max_score_indiv_raw, exam.max_score_indiv);
  const ctScore = ctRaw === '0' ? '' : ctRaw;
  const indivScore = indivRaw === '0' ? '' : indivRaw;
  const ctRemarks = sectionRemarks(details.ct);
  const indivRemarks = sectionRemarks(details.indiv);
  const remarksOnly = !holistic && !hasStructuredSection(details.ct) && !hasStructuredSection(details.indiv) && Boolean(ctRemarks || indivRemarks);
  const remarks = Array.from(new Set([ctRemarks, indivRemarks].filter(Boolean))).join('\n');
  const remarksColumns = splitRemarksColumns(remarks);
  const capacityLabel = capacityBadgeLabel(exam.capacity);

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="bg-slate-900 px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 rounded-md bg-slate-700/90 px-2 py-0.5 text-[11px] font-bold text-white">
              {exam.faculty || '学部未設定'}
            </span>
            {text(exam.department) ? <span className="truncate text-xs text-slate-300">{exam.department}</span> : null}
          </div>
          {capacityLabel ? (
            <span className="shrink-0 rounded-full border border-slate-600 bg-slate-800 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
              {capacityLabel}
            </span>
          ) : null}
        </div>
        <h3 className="mt-1.5 text-base font-extrabold leading-snug text-white">
          {exam.method_name || exam.schedule_name || exam.selection_type}
        </h3>
      </div>

      <div className="space-y-3 p-3.5">
        {holistic ? (
          <HolisticTable exam={exam} />
        ) : (
          <>
            {remarksOnly ? null : <LegendBar />}
            <ScoreBar ct={ctScore} indiv={indivScore} />
            {remarksOnly ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
                <p className="text-xs font-extrabold text-slate-800">科目・配点詳細</p>
                {remarksColumns.length >= 2 ? (
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {remarksColumns.map((part) => (
                      <div key={part} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-bold leading-snug text-slate-800">
                        {part}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-sm font-bold leading-relaxed text-slate-800 whitespace-pre-wrap">{remarks}</p>
                )}
                {englishCertTypes({}, remarks).length > 0 ? (
                  <div className="mt-2">
                    <EnglishCertBox items={{}} remarks={remarks} />
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <SectionBlock kind="ct" section={details.ct} />
                <SectionBlock kind="indiv" section={details.indiv} />
              </>
            )}
          </>
        )}
      </div>
      {footer ? <div className="border-t border-slate-200 px-3 py-2">{footer}</div> : null}
    </article>
  );
}
