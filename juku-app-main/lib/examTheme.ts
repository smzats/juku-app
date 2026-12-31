// lib/examTheme.ts
// Y-Log 大学入試データ & 受験カレンダー 統一デザインテーマ

export type SubjectKey =
  | 'english'
  | 'japanese'
  | 'math'
  | 'science'
  | 'social'
  | 'info'
  | 'other';

export type ReqMarkKey = 'required' | 'groupChoice' | 'crossRequired' | 'crossChoice';

export type EnglishCertType = 'score' | 'exemption' | 'bonus' | 'eligibility';

export type UniversityCategory = '国立' | '公立' | '私立' | '準大学';

export type SelectionType = '一般' | '共テ利用' | '総合型' | '学校推薦型';

export type CalendarEventType = 'application' | 'exam' | 'result' | 'procedure';

export type CalendarBarKind =
  | 'application'
  | 'exam1'
  | 'exam2'
  | 'result1'
  | 'result2'
  | 'procedure1'
  | 'procedure2';

export type ExamPlanStatus =
  | '検討中'
  | '出願予定'
  | '出願済'
  | '受験済'
  | '合格'
  | '不合格';

/** 共通トーン（白背景 + 淡色ピルバッジ + 濃い文字色） */
export const EXAM_UI = {
  pageBg: 'bg-slate-50',
  card: 'bg-white rounded-2xl border border-slate-200 shadow-sm',
  cardInteractive:
    'bg-white rounded-2xl border border-slate-200 shadow-sm transition hover:border-slate-300 hover:shadow active:scale-[0.99]',
  subCard: 'bg-slate-50/80 rounded-xl border border-slate-200/80',
  pillBase:
    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5 whitespace-nowrap',
  /** 国語・数学の範囲チップ（チェックマーク禁止・統一デザイン） */
  scopeChipActive:
    'inline-flex items-center justify-center rounded-md px-2 py-0.5 text-xs font-bold leading-5 whitespace-nowrap',
  scopeChipInactive:
    'inline-flex items-center justify-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium leading-5 text-slate-400 line-through whitespace-nowrap',
  /** 縦リストの選択数バッジ */
  choiceCountBadge:
    'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold leading-4 whitespace-nowrap',
} as const;

/** 教科カラー（英語=赤 / 国語=緑 / 数学=青 / 理科=紫 / 地歴公民=オレンジ / 情報=シアン / その他=スレート） */
export const SUBJECT_THEME: Record<
  SubjectKey,
  {
    label: string;
    badge: string;
    rowBg: string;
    border: string;
    accentText: string;
    chipActive: string;
    chipHighlight: string;
    countBadge: string;
    dot: string;
  }
> = {
  english: {
    label: '英語',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    rowBg: 'bg-rose-50/40',
    border: 'border-rose-200',
    accentText: 'text-rose-700',
    chipActive: 'bg-rose-600 text-white border border-rose-600',
    chipHighlight: 'bg-rose-800 text-white border border-rose-800',
    countBadge: 'bg-rose-100 text-rose-800 border border-rose-200',
    dot: 'bg-rose-500',
  },
  japanese: {
    label: '国語',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    rowBg: 'bg-emerald-50/40',
    border: 'border-emerald-200',
    accentText: 'text-emerald-700',
    chipActive: 'bg-emerald-600 text-white border border-emerald-600',
    chipHighlight: 'bg-emerald-800 text-white border border-emerald-800',
    countBadge: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
    dot: 'bg-emerald-500',
  },
  math: {
    label: '数学',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
    rowBg: 'bg-blue-50/40',
    border: 'border-blue-200',
    accentText: 'text-blue-700',
    chipActive: 'bg-blue-600 text-white border border-blue-600',
    chipHighlight: 'bg-blue-800 text-white border border-blue-800',
    countBadge: 'bg-blue-100 text-blue-800 border border-blue-200',
    dot: 'bg-blue-500',
  },
  science: {
    label: '理科',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
    rowBg: 'bg-purple-50/40',
    border: 'border-purple-200',
    accentText: 'text-purple-700',
    chipActive: 'bg-purple-600 text-white border border-purple-600',
    chipHighlight: 'bg-purple-800 text-white border border-purple-800',
    countBadge: 'bg-purple-100 text-purple-800 border border-purple-200',
    dot: 'bg-purple-500',
  },
  social: {
    label: '地歴・公民',
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
    rowBg: 'bg-orange-50/40',
    border: 'border-orange-200',
    accentText: 'text-orange-700',
    chipActive: 'bg-orange-500 text-white border border-orange-500',
    chipHighlight: 'bg-orange-700 text-white border border-orange-700',
    countBadge: 'bg-orange-100 text-orange-800 border border-orange-200',
    dot: 'bg-orange-500',
  },
  info: {
    label: '情報',
    badge: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    rowBg: 'bg-cyan-50/40',
    border: 'border-cyan-200',
    accentText: 'text-cyan-700',
    chipActive: 'bg-cyan-600 text-white border border-cyan-600',
    chipHighlight: 'bg-cyan-800 text-white border border-cyan-800',
    countBadge: 'bg-cyan-100 text-cyan-800 border border-cyan-200',
    dot: 'bg-cyan-500',
  },
  other: {
    label: 'その他',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    rowBg: 'bg-slate-50/60',
    border: 'border-slate-200',
    accentText: 'text-slate-700',
    chipActive: 'bg-slate-700 text-white border border-slate-700',
    chipHighlight: 'bg-slate-900 text-white border border-slate-900',
    countBadge: 'bg-slate-200 text-slate-800 border border-slate-300',
    dot: 'bg-slate-500',
  },
};

/** 必須・選択マーク（スレート系濃淡で英語の赤系と完全分離・モノクロ印刷でも記号で判別可能） */
export const REQ_MARK_THEME: Record<
  ReqMarkKey,
  { symbol: string; label: string; shortLabel: string; className: string }
> = {
  required: {
    symbol: '●',
    label: '必須',
    shortLabel: '● 必須',
    className: 'bg-slate-900 text-white border-slate-900',
  },
  crossRequired: {
    symbol: '◆',
    label: '他教科選択(必)',
    shortLabel: '◆ 他教科選択(必)',
    className: 'bg-slate-600 text-white border-slate-600',
  },
  groupChoice: {
    symbol: '○',
    label: '教科内選択',
    shortLabel: '○ 教科内選択',
    className: 'bg-white text-slate-700 border-slate-400',
  },
  crossChoice: {
    symbol: '◇',
    label: '他教科選択',
    shortLabel: '◇ 他教科選択',
    className: 'bg-white text-slate-500 border-slate-300 border-dashed',
  },
};

/** 英検・外部英語試験の活用区分（4色） */
export const ENGLISH_CERT_THEME: Record<
  EnglishCertType,
  { label: string; className: string; description: string }
> = {
  score: {
    label: '得点換算',
    className: 'bg-blue-600 text-white',
    description: '英語外検スコアを独自英語の得点に換算（または共テ英語利用）',
  },
  exemption: {
    label: '試験免除',
    className: 'bg-amber-500 text-white',
    description: '英語資格により独自英語試験を免除',
  },
  bonus: {
    label: '加点',
    className: 'bg-emerald-600 text-white',
    description: '英語資格により加点',
  },
  eligibility: {
    label: '出願資格',
    className: 'bg-purple-600 text-white',
    description: '英語資格を出願資格として使用',
  },
};

/** 大学区分 */
export const UNIV_CATEGORY_THEME: Record<UniversityCategory, string> = {
  国立: 'bg-blue-600 text-white',
  公立: 'bg-teal-600 text-white',
  私立: 'bg-violet-600 text-white',
  準大学: 'bg-slate-600 text-white',
};

/** 選抜区分 */
const SELECTION_TAB_ACTIVE = 'bg-slate-900 text-white border-slate-900';
const SELECTION_TAB_IDLE = 'bg-white text-slate-600 border-slate-200';
const SELECTION_COUNT_ACTIVE = 'bg-slate-700 text-slate-200';
const SELECTION_COUNT_IDLE = 'bg-slate-100 text-slate-500';

export const SELECTION_TYPE_THEME: Record<
  SelectionType,
  { badge: string; activeTab: string; countActive: string; countIdle: string }
> = {
  一般: {
    badge: SELECTION_TAB_IDLE,
    activeTab: SELECTION_TAB_ACTIVE,
    countActive: SELECTION_COUNT_ACTIVE,
    countIdle: SELECTION_COUNT_IDLE,
  },
  共テ利用: {
    badge: SELECTION_TAB_IDLE,
    activeTab: SELECTION_TAB_ACTIVE,
    countActive: SELECTION_COUNT_ACTIVE,
    countIdle: SELECTION_COUNT_IDLE,
  },
  総合型: {
    badge: SELECTION_TAB_IDLE,
    activeTab: SELECTION_TAB_ACTIVE,
    countActive: SELECTION_COUNT_ACTIVE,
    countIdle: SELECTION_COUNT_IDLE,
  },
  学校推薦型: {
    badge: SELECTION_TAB_IDLE,
    activeTab: SELECTION_TAB_ACTIVE,
    countActive: SELECTION_COUNT_ACTIVE,
    countIdle: SELECTION_COUNT_IDLE,
  },
};

/** カレンダー予定種別（Step 3・Step 4 共用） */
export const CALENDAR_EVENT_THEME: Record<
  CalendarEventType,
  { label: string; badge: string; dot: string; bar: string }
> = {
  application: {
    label: '出願締切',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
    dot: 'bg-blue-500',
    bar: 'bg-blue-500/80',
  },
  exam: {
    label: '試験日',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-500',
    bar: 'bg-rose-500',
  },
  result: {
    label: '合格発表',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500',
    bar: 'bg-emerald-500',
  },
  procedure: {
    label: '手続締切',
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
    dot: 'bg-orange-500',
    bar: 'bg-orange-500',
  },
};

/** カレンダー色バー（1次=濃色 / 2次=淡色。単発の試験日・合格発表は1次側） */
export const CALENDAR_BAR_THEME: Record<CalendarBarKind, { label: string; bar: string }> = {
  application: { label: '出願締切', bar: 'bg-blue-600 text-white' },
  exam1: { label: '試験日1次', bar: 'bg-red-600 text-white' },
  exam2: { label: '試験日2次', bar: 'bg-red-100 text-red-800 border border-red-300' },
  result1: { label: '合格発表1次', bar: 'bg-emerald-600 text-white' },
  result2: { label: '合格発表2次', bar: 'bg-emerald-100 text-emerald-800 border border-emerald-300' },
  procedure1: { label: '1次手続締切', bar: 'bg-orange-500 text-white' },
  procedure2: { label: '2次手続締切', bar: 'bg-orange-100 text-orange-800 border border-orange-300' },
};

/** アラート・警告（変更点=アンバー / 重複・連日・入学金注意=濃赤） */
export const ALERT_THEME = {
  change2027: {
    container: 'bg-amber-50 border border-amber-300 text-amber-900 rounded-2xl',
    badge: 'bg-amber-100 text-amber-800 border border-amber-300',
  },
  dangerWarning: {
    container:
      'bg-red-50 border border-red-300 border-l-4 border-l-red-600 text-red-900 rounded-xl',
    badge: 'bg-red-600 text-white border border-red-600',
  },
} as const;

/** 受験プランステータス（Step 3・Step 4 共用） */
export const PLAN_STATUS_THEME: Record<ExamPlanStatus, string> = {
  検討中: 'bg-slate-100 text-slate-700 border-slate-200',
  出願予定: 'bg-blue-50 text-blue-700 border-blue-200',
  出願済: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  受験済: 'bg-purple-50 text-purple-700 border-purple-200',
  合格: 'bg-emerald-50 text-emerald-700 border-emerald-300',
  不合格: 'bg-slate-50 text-slate-400 border-slate-200',
};

/** Excel記号（■/□/●/○/◆/◇）から必須・選択キーを判定 */
export function resolveReqMark(raw?: string | null): ReqMarkKey | null {
  if (!raw) return null;
  if (raw.includes('●') || raw.includes('■')) return 'required';
  if (raw.includes('◆')) return 'crossRequired';
  if (raw.includes('○')) return 'groupChoice';
  if (raw.includes('◇') || raw.includes('□')) return 'crossChoice';
  return null;
}

/** 教科名からテーマキーを取得 */
export function getSubjectKey(name: string): SubjectKey {
  if (name.includes('英') || name.includes('外国語')) return 'english';
  if (name.includes('国')) return 'japanese';
  if (name.includes('数')) return 'math';
  if (name.includes('理') && !name.includes('心理') && !name.includes('地理')) return 'science';
  if (name.includes('地歴') || name.includes('公民') || name.includes('歴公')) return 'social';
  if (name.includes('情報')) return 'info';
  return 'other';
}

/** 英語資格の活用区分テキストから該当するバッジ配列を抽出 */
export function classifyEnglishCertUsage(
  usageRaw?: string | null,
  remarks?: string | null
): EnglishCertType[] {
  const text = `${usageRaw ?? ''} ${remarks ?? ''}`;
  const found: EnglishCertType[] = [];
  if (/換算|みなし|得点化/.test(text)) found.push('score');
  if (/免除|資格のみ/.test(text)) found.push('exemption');
  if (/加点/.test(text)) found.push('bonus');
  if (/出願|要件/.test(text)) found.push('eligibility');
  return found;
}

/** 数学A・B・C の出題分野略号を日本語に変換 */
export const MATH_SCOPE_LABELS: Record<string, string> = {
  図: '図形の性質',
  場: '場合の数と確率',
  活: '数学と人間の活動',
  列: '数列',
  統: '統計的な推測',
  ベ: 'ベクトル',
  平: '平面上の曲線と複素数平面',
  全: '全範囲',
};

export function expandMathScope(raw?: string | null): string {
  if (!raw) return '';
  if (raw === '全') return '全範囲';
  const parts: string[] = [];
  for (const ch of raw) {
    if (MATH_SCOPE_LABELS[ch]) parts.push(MATH_SCOPE_LABELS[ch]);
  }
  return parts.length > 0 ? parts.join('・') : raw;
}

/** 学部名を「文系 → 教育・国際・社会・人間・スポーツ → 理系 → 医療系 → 芸術・その他」に並べる */
const FACULTY_ORDER_RULES: Array<[number, RegExp]> = [
  [10, /^(政治経済|政経)/],
  [15, /(^法学?$|^法・)/],
  [20, /^(文化構想)/],
  [22, /^(文学?$|人文)/],
  [25, /(教育|教職)/],
  [30, /^(商|商夜)/],
  [32, /(経済)/],
  [34, /(経営)/],
  [38, /(社会科学|現代社会|社会$|社会学)/],
  [42, /(国際教養|異文化|国際|外国語|グローバル|地域)/],
  [46, /(人間科学|人間|現代心理|心理|福祉|コミュニティ|生活|家政|児童|こども)/],
  [50, /(スポーツ|ウエルネス|体育|健康)/],
  // 医療・リハビリ系を単文字の「法」「理」より先に判定
  [80, /(医学?$|歯学?$|薬学?$|看護|保健|医療|リハビリ|療法|作業|理学|検査|栄養|衛生)/],
  [60, /(基幹理工)/],
  [61, /(創造理工)/],
  [62, /(先進理工)/],
  [65, /(理工|自然科)/],
  [66, /^理$/],
  [68, /(情報|データサイエンス|コンピュータ|AI)/],
  [70, /(工|建築|システム|機械|電気)/],
  [74, /(農|獣医|水産|海洋|生物|生命|環境|森林|資源|食品|食)/],
  [88, /(芸術|美術|音楽|造形|デザイン|メディア)/],
  [99, /^(全学部|実施学部|全)/],
];

export function getFacultySortScore(faculty: string): number {
  const f = faculty.trim();
  for (const [score, regex] of FACULTY_ORDER_RULES) {
    if (regex.test(f)) return score;
  }
  return 90;
}

export function sortFaculties(faculties: string[]): string[] {
  const unique = Array.from(new Set(faculties.map((f) => f.trim()).filter(Boolean)));
  return unique.sort((a, b) => {
    const diff = getFacultySortScore(a) - getFacultySortScore(b);
    if (diff !== 0) return diff;
    return a.localeCompare(b, 'ja');
  });
}
