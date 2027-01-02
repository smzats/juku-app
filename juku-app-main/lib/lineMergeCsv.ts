import Papa from 'papaparse';

export type MergeAudience = 'student' | 'guardian' | 'both';

export type MergeTemplate = {
  id: string;
  name: string;
  body: string;
  audience: MergeAudience;
  joinSeparator: string;
  removeEmptyTagLines?: boolean;
  updatedAt: string;
};

export type ExpandMergeOptions = {
  removeEmptyTagLines?: boolean;
};

export type ParsedMergeCsv = {
  headers: string[];
  rows: Array<Record<string, string>>;
  duplicateHeaders: string[];
};

export const MERGE_TEMPLATE_STORAGE_KEY = 'juku_line_merge_templates';
export const MERGE_CSV_ID_HEADER = '独自ID';
export const MERGE_TEMPLATE_HEADERS = [
  '独自ID',
  '氏名',
  '校舎',
  '学年',
  '生徒LINE連携',
  '保護者LINE連携',
  '第1講座',
  '第2講座',
  '第3講座',
  '持ち物',
] as const;

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function csvCell(value: unknown): string {
  let cell = value == null ? '' : String(value);
  if (/^[=+\-@]/.test(cell)) cell = `'${cell}`;
  if (/[",\r\n]/.test(cell)) return `"${cell.replace(/"/g, '""')}"`;
  return cell;
}

export function buildCsv(headers: string[], rows: string[][]): string {
  return `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

export function decodeCsvBytes(buffer: ArrayBuffer): { text: string; encoding: 'utf-8' | 'shift_jis' } {
  const bytes = new Uint8Array(buffer);
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text: utf8.replace(/^\uFEFF/, ''), encoding: 'utf-8' };
  } catch {
    const sjis = new TextDecoder('shift_jis').decode(bytes);
    return { text: sjis.replace(/^\uFEFF/, ''), encoding: 'shift_jis' };
  }
}

export function parseMergeCsv(raw: string): ParsedMergeCsv {
  const parsed = Papa.parse<string[]>(raw.replace(/^\uFEFF/, ''), {
    header: false,
    skipEmptyLines: false,
  });
  const table = (parsed.data || []).filter((row) => Array.isArray(row));
  const headerRow = table[0] || [];
  const headers = headerRow.map((cell) => text(cell));
  const seen = new Set<string>();
  const duplicateHeaders: string[] = [];
  for (const header of headers) {
    if (!header) continue;
    if (seen.has(header)) {
      if (!duplicateHeaders.includes(header)) duplicateHeaders.push(header);
    } else {
      seen.add(header);
    }
  }
  const rows = table.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (!header) return;
      if (record[header] == null) record[header] = cells[index] == null ? '' : String(cells[index]);
    });
    return record;
  });
  return { headers: headers.filter(Boolean), rows, duplicateHeaders };
}

export function isSkippableMergeRow(row: Record<string, string>, headers: string[]): boolean {
  const id = text(row[MERGE_CSV_ID_HEADER]);
  const othersEmpty = headers
    .filter((header) => header !== MERGE_CSV_ID_HEADER)
    .every((header) => !text(row[header]));
  return !id || othersEmpty;
}

export function extractMergeTags(body: string): string[] {
  const tags: string[] = [];
  const pattern = /\{\{([^{}]+)\}\}/g;
  let match = pattern.exec(body);
  while (match) {
    const tag = match[1].trim();
    if (tag && !tags.includes(tag)) tags.push(tag);
    match = pattern.exec(body);
  }
  return tags;
}

export function columnsUsedByBody(body: string): string[] {
  const columns: string[] = [];
  for (const tag of extractMergeTags(body)) {
    if (tag.startsWith('join:')) {
      for (const column of tag.slice(5).split(',').map((item) => item.trim()).filter(Boolean)) {
        if (!columns.includes(column)) columns.push(column);
      }
    } else if (!columns.includes(tag)) {
      columns.push(tag);
    }
  }
  return columns;
}

const MERGE_TAG_PATTERN = /\{\{[^{}]+\}\}/g;

function isBlankMergeText(value: string): boolean {
  return value.replace(/[ \t\u3000]/g, '') === '';
}

function expandMergeTags(body: string, row: Record<string, string>, joinSeparator: string): string {
  return body.replace(/\{\{([^{}]+)\}\}/g, (all, rawTag: string) => {
    const tag = String(rawTag || '').trim();
    if (tag.startsWith('join:')) {
      const columns = tag.slice(5).split(',').map((column) => column.trim()).filter(Boolean);
      if (columns.length === 0 || columns.some((column) => !(column in row))) return all;
      const values = columns.map((column) => text(row[column])).filter(Boolean);
      return values.join(joinSeparator);
    }
    return Object.prototype.hasOwnProperty.call(row, tag) ? String(row[tag]) : `{{${tag}}}`;
  });
}

function shouldRemoveEmptyTagLine(originalLine: string, expandedLine: string): boolean {
  const tags = originalLine.match(MERGE_TAG_PATTERN) || [];
  if (tags.length === 0) return false;
  if (leftoverMergeTags(expandedLine).length > 0) return false;
  const lineWithoutTags = originalLine.replace(MERGE_TAG_PATTERN, '');
  if (!isBlankMergeText(lineWithoutTags)) return false;
  return isBlankMergeText(expandedLine);
}

function compactEmptyTagLines(body: string, row: Record<string, string>, joinSeparator: string): string {
  const newline = body.includes('\r\n') ? '\r\n' : '\n';
  const kept: string[] = [];
  for (const line of body.split(/\r\n|\n|\r/)) {
    const expandedLine = expandMergeTags(line, row, joinSeparator);
    if (shouldRemoveEmptyTagLine(line, expandedLine)) continue;
    kept.push(expandedLine);
  }
  return kept.join(newline);
}

export function expandMergeBody(
  body: string,
  row: Record<string, string>,
  joinSeparator: string,
  options?: ExpandMergeOptions,
): string {
  if (options?.removeEmptyTagLines === true) {
    return compactEmptyTagLines(body, row, joinSeparator);
  }
  return expandMergeTags(body, row, joinSeparator);
}

export function normalizeRemoveEmptyTagLines(value: unknown): boolean | null {
  if (value == null) return true;
  if (typeof value === 'boolean') return value;
  return null;
}

export function leftoverMergeTags(body: string): string[] {
  return extractMergeTags(body);
}

export function joinTag(columns: string[]): string {
  return `{{join:${columns.join(',')}}}`;
}

export function isMergeAudience(value: unknown): value is MergeAudience {
  return value === 'student' || value === 'guardian' || value === 'both';
}

export function parseStoredTemplates(raw: unknown): MergeTemplate[] {
  if (!Array.isArray(raw)) return [];
  const templates: MergeTemplate[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id = text(row.id);
    const name = text(row.name);
    const body = row.body == null ? '' : String(row.body);
    const removeEmptyTagLines = normalizeRemoveEmptyTagLines(row.removeEmptyTagLines);
    if (!id || !name || seen.has(id) || !isMergeAudience(row.audience) || removeEmptyTagLines == null) continue;
    seen.add(id);
    templates.push({
      id,
      name,
      body,
      audience: row.audience,
      joinSeparator: text(row.joinSeparator) || '、',
      removeEmptyTagLines,
      updatedAt: text(row.updatedAt) || new Date().toISOString(),
    });
  }
  return templates;
}

export function parseTemplateJson(raw: string): { templates: MergeTemplate[]; error: string | null } {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { templates?: unknown }).templates)
        ? (parsed as { templates: unknown[] }).templates
        : null;
    if (!list) return { templates: [], error: 'JSONの形式を確認してください。' };
    const ids = new Set<string>();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = text((item as Record<string, unknown>).id);
      if (!id) continue;
      if (ids.has(id)) return { templates: [], error: '定型JSONに重複したIDがあります。' };
      ids.add(id);
      const flag = (item as Record<string, unknown>).removeEmptyTagLines;
      if (normalizeRemoveEmptyTagLines(flag) == null) {
        return { templates: [], error: '定型JSONの空欄行設定を確認してください。' };
      }
    }
    const templates = parseStoredTemplates(list);
    if (templates.length === 0) return { templates: [], error: '読み込める定型がありません。' };
    return { templates, error: null };
  } catch {
    return { templates: [], error: 'JSONを読み取れませんでした。' };
  }
}
