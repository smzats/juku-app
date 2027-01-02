'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LINE_GRADE_FILTERS, matchesGradeFilter } from '@/lib/lineContactMeta';
import {
  MERGE_CSV_ID_HEADER,
  MERGE_TEMPLATE_HEADERS,
  MERGE_TEMPLATE_STORAGE_KEY,
  buildCsv,
  columnsUsedByBody,
  decodeCsvBytes,
  expandMergeBody,
  isSkippableMergeRow,
  joinTag,
  leftoverMergeTags,
  parseMergeCsv,
  parseStoredTemplates,
  parseTemplateJson,
  type MergeAudience,
  type MergeTemplate,
} from '@/lib/lineMergeCsv';
import { supabase } from '@/lib/supabase';

type RosterStudent = {
  id: string;
  name: string;
  grade: string;
  branch_id: string;
  student_linked: boolean;
  guardian_linked: boolean;
  student_contact_ids: string[];
  guardian_contact_ids: string[];
};

type PreviewRow = {
  studentId: string;
  name: string;
  body: string;
  destinations: string[];
  leftover: string[];
  unmatched: boolean;
  skippedEmpty: boolean;
};

type SendJob = {
  contactId: string;
  studentId: string;
  name: string;
  audience: string;
  body: string;
};

type SendResult = {
  studentId: string;
  name: string;
  audience: string;
  status: 'success' | 'failed' | 'skipped';
  reason: string;
};

const PAGE_SIZE = 8;

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function audienceLabel(audience: MergeAudience): string {
  if (audience === 'student') return '生徒のみ';
  if (audience === 'guardian') return '保護者のみ';
  return '生徒＋保護者';
}

async function staffJson<T>(path: string, init?: RequestInit): Promise<T> {
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token || '';
  if (!token) throw new Error('ログインし直してください。');
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init?.body && !(init.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers || {}) } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'CSV差し込み配信を処理できませんでした。');
  return payload as T;
}

function downloadText(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function readTemplates(): MergeTemplate[] {
  try {
    return parseStoredTemplates(JSON.parse(window.localStorage.getItem(MERGE_TEMPLATE_STORAGE_KEY) || '[]'));
  } catch {
    return [];
  }
}

function writeTemplates(templates: MergeTemplate[]) {
  window.localStorage.setItem(MERGE_TEMPLATE_STORAGE_KEY, JSON.stringify(templates));
}

export default function LineMergeBroadcastTab({
  role,
  viewerCampus,
}: {
  role: string;
  viewerCampus: string;
}) {
  const [students, setStudents] = useState<RosterStudent[]>([]);
  const [campuses, setCampuses] = useState<string[]>([]);
  const [campus, setCampus] = useState('ALL');
  const [grade, setGrade] = useState('');
  const [exportScope, setExportScope] = useState<'filtered' | 'all'>('filtered');
  const [headers, setHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<Array<Record<string, string>>>([]);
  const [duplicateHeaders, setDuplicateHeaders] = useState<string[]>([]);
  const [encoding, setEncoding] = useState('');
  const [skipEmpty, setSkipEmpty] = useState(true);
  const [audience, setAudience] = useState<MergeAudience>('both');
  const [body, setBody] = useState('');
  const [joinSeparator, setJoinSeparator] = useState('、');
  const [removeEmptyTagLines, setRemoveEmptyTagLines] = useState(true);
  const [joinColumns, setJoinColumns] = useState<string[]>([]);
  const [templates, setTemplates] = useState<MergeTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [previewQuery, setPreviewQuery] = useState('');
  const [previewPage, setPreviewPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [results, setResults] = useState<SendResult[]>([]);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef(false);

  const loadRoster = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const payload = await staffJson<{ students: RosterStudent[]; campuses: string[] }>('/api/line/merge-broadcast/roster');
      setStudents(payload.students || []);
      setCampuses(payload.campuses || []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '生徒一覧を取得できませんでした。');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    setTemplates(readTemplates());
  }, []);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  const studentMap = useMemo(() => {
    const map = new Map<string, RosterStudent>();
    for (const student of students) map.set(student.id, student);
    return map;
  }, [students]);

  const skippedEmptyCount = csvRows.filter((row) => isSkippableMergeRow(row, headers)).length;

  const previewRows = useMemo(() => {
    return csvRows.flatMap((row) => {
      const skippedEmpty = skipEmpty && isSkippableMergeRow(row, headers);
      if (skippedEmpty) return [];
      const studentId = text(row[MERGE_CSV_ID_HEADER]);
      const student = studentMap.get(studentId);
      const expanded = expandMergeBody(body, row, joinSeparator, { removeEmptyTagLines });
      const destinations: string[] = [];
      if (student && (audience === 'student' || audience === 'both') && student.student_contact_ids.length > 0) destinations.push('生徒');
      if (student && (audience === 'guardian' || audience === 'both') && student.guardian_contact_ids.length > 0) destinations.push('保護者');
      return [{
        studentId,
        name: student?.name || text(row['氏名']) || '未登録',
        body: expanded,
        destinations,
        leftover: leftoverMergeTags(expanded),
        unmatched: !student,
        skippedEmpty: false,
      }];
    });
  }, [audience, body, csvRows, headers, joinSeparator, removeEmptyTagLines, skipEmpty, studentMap]);

  const sendJobs = useMemo(() => {
    const jobs: SendJob[] = [];
    const seen = new Set<string>();
    for (const row of previewRows) {
      if (row.unmatched || row.leftover.length > 0) continue;
      const student = studentMap.get(row.studentId);
      if (!student) continue;
      const targets: Array<{ contactId: string; audience: string }> = [];
      if (audience === 'student' || audience === 'both') {
        for (const contactId of student.student_contact_ids) targets.push({ contactId, audience: '生徒' });
      }
      if (audience === 'guardian' || audience === 'both') {
        for (const contactId of student.guardian_contact_ids) targets.push({ contactId, audience: '保護者' });
      }
      for (const target of targets) {
        if (seen.has(target.contactId)) continue;
        seen.add(target.contactId);
        jobs.push({
          contactId: target.contactId,
          studentId: student.id,
          name: student.name,
          audience: target.audience,
          body: row.body,
        });
      }
    }
    return jobs;
  }, [audience, previewRows, studentMap]);

  const unmatchedCount = previewRows.filter((row) => row.unmatched).length;
  const matchedCount = previewRows.filter((row) => !row.unmatched).length;
  const sendStudentCount = previewRows.filter((row) => !row.unmatched && row.destinations.length > 0 && row.leftover.length === 0).length;
  const unlinkedSkipCount = previewRows.filter((row) => !row.unmatched && row.destinations.length === 0).length;
  const leftoverCount = previewRows.filter((row) => row.leftover.length > 0).length;
  const overlongCount = previewRows.filter((row) => row.body.trim().length > 4000).length;
  const exportStudents = students.filter((student) => {
    if (exportScope === 'all') return true;
    if (role === 'admin' && campus && campus !== 'ALL' && student.branch_id !== campus) return false;
    if (grade && !matchesGradeFilter(grade, '塾生', [{ grade: student.grade }])) return false;
    return true;
  });
  const missingTemplateColumns = columnsUsedByBody(body).filter((column) => headers.length > 0 && !headers.includes(column));
  const filteredPreview = previewRows.filter((row) => {
    const query = previewQuery.trim().toLowerCase();
    if (!query) return true;
    return `${row.studentId} ${row.name} ${row.body}`.toLowerCase().includes(query);
  });
  const pageCount = Math.max(1, Math.ceil(filteredPreview.length / PAGE_SIZE));
  const pageRows = filteredPreview.slice(previewPage * PAGE_SIZE, previewPage * PAGE_SIZE + PAGE_SIZE);
  const sendBlocked = duplicateHeaders.length > 0 || leftoverCount > 0 || overlongCount > 0 || sendJobs.length === 0 || !body.trim();

  const insertAtCursor = (snippet: string) => {
    const element = bodyRef.current;
    if (!element) {
      setBody((prev) => `${prev}${snippet}`);
      return;
    }
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const next = `${body.slice(0, start)}${snippet}${body.slice(end)}`;
    setBody(next);
    requestAnimationFrame(() => {
      element.focus();
      const cursor = start + snippet.length;
      element.setSelectionRange(cursor, cursor);
    });
  };

  const exportTemplateCsv = () => {
    const rows = exportStudents.map((student) => [
      student.id,
      student.name,
      student.branch_id,
      student.grade,
      student.student_linked ? '連携済' : '',
      student.guardian_linked ? '連携済' : '',
      '',
      '',
      '',
      '',
    ]);
    downloadText('ylog_line_merge_template.csv', buildCsv([...MERGE_TEMPLATE_HEADERS], rows), 'text/csv;charset=utf-8');
  };

  const onPickCsv = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    try {
      const decoded = decodeCsvBytes(await file.arrayBuffer());
      const parsed = parseMergeCsv(decoded.text);
      if (!parsed.headers.includes(MERGE_CSV_ID_HEADER)) {
        throw new Error('1行目に「独自ID」列が必要です。');
      }
      setHeaders(parsed.headers);
      setCsvRows(parsed.rows);
      setDuplicateHeaders(parsed.duplicateHeaders);
      setEncoding(decoded.encoding);
      setPreviewPage(0);
      setResults([]);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'CSVを読み取れませんでした。');
    }
  };

  const saveTemplate = (overwrite: boolean) => {
    const name = templateName.trim();
    if (!name) {
      setError('定型名を入力してください。');
      return;
    }
    const now = new Date().toISOString();
    const next = [...templates];
    if (overwrite && selectedTemplateId) {
      const index = next.findIndex((item) => item.id === selectedTemplateId);
      if (index >= 0) {
        next[index] = { ...next[index], name, body, audience, joinSeparator, removeEmptyTagLines, updatedAt: now };
      }
    } else {
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      next.unshift({ id, name, body, audience, joinSeparator, removeEmptyTagLines, updatedAt: now });
      setSelectedTemplateId(id);
    }
    setTemplates(next);
    writeTemplates(next);
  };

  const loadTemplate = (id: string) => {
    const found = templates.find((item) => item.id === id);
    if (!found) return;
    setSelectedTemplateId(found.id);
    setTemplateName(found.name);
    setBody(found.body);
    setAudience(found.audience);
    setJoinSeparator(found.joinSeparator);
    setRemoveEmptyTagLines(found.removeEmptyTagLines !== false);
  };

  const deleteTemplate = () => {
    if (!selectedTemplateId) return;
    const next = templates.filter((item) => item.id !== selectedTemplateId);
    setTemplates(next);
    writeTemplates(next);
    setSelectedTemplateId('');
  };

  const exportTemplates = () => {
    downloadText('ylog_line_merge_templates.json', JSON.stringify({ version: 1, templates }, null, 2), 'application/json');
  };

  const importTemplates = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseTemplateJson(await file.text());
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    const merged = [...templates];
    for (const item of parsed.templates) {
      const index = merged.findIndex((current) => current.id === item.id);
      if (index >= 0) merged[index] = item;
      else merged.push(item);
    }
    setTemplates(merged);
    writeTemplates(merged);
  };

  const runSend = async () => {
    if (sendBlocked) return;
    const confirmed = window.confirm(
      `送信先: ${audienceLabel(audience)}\n対象生徒: ${sendStudentCount}名\n送信予定: ${sendJobs.length}通\nこの内容で送信しますか？`,
    );
    if (!confirmed) return;
    abortRef.current = false;
    setSending(true);
    setProgress({ done: 0, total: sendJobs.length });
    const nextResults: SendResult[] = [];
    const attempted = new Set<string>();
    for (const row of previewRows) {
      if (row.unmatched) {
        nextResults.push({ studentId: row.studentId, name: row.name, audience: '', status: 'failed', reason: '独自IDが生徒マスタにありません' });
      } else if (row.destinations.length === 0) {
        nextResults.push({ studentId: row.studentId, name: row.name, audience: audienceLabel(audience), status: 'skipped', reason: 'LINE未連携' });
      }
    }
    for (let index = 0; index < sendJobs.length; index += 1) {
      if (abortRef.current) break;
      const job = sendJobs[index];
      attempted.add(job.contactId);
      try {
        await staffJson(`/api/line/contacts/${encodeURIComponent(job.contactId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({ text: job.body }),
        });
        nextResults.push({ studentId: job.studentId, name: job.name, audience: job.audience, status: 'success', reason: '' });
      } catch (sendError) {
        nextResults.push({
          studentId: job.studentId,
          name: job.name,
          audience: job.audience,
          status: 'failed',
          reason: sendError instanceof Error ? sendError.message : '送信に失敗しました',
        });
      }
      setProgress({ done: index + 1, total: sendJobs.length });
      setResults([...nextResults]);
    }
    if (abortRef.current) {
      for (const job of sendJobs) {
        if (attempted.has(job.contactId)) continue;
        nextResults.push({ studentId: job.studentId, name: job.name, audience: job.audience, status: 'failed', reason: '中断' });
      }
      setResults([...nextResults]);
    }
    setSending(false);
  };

  const downloadResults = () => {
    const rows = results.map((item) => [item.studentId, item.name, item.audience, item.status, item.reason]);
    downloadText('ylog_line_merge_result.csv', buildCsv(['独自ID', '氏名', '宛先', '結果', '理由'], rows), 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4">
      {error && <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-black text-slate-900">1. テンプレートCSV書き出し</h3>
        <div className="flex flex-wrap items-center gap-2">
          {role === 'admin' ? (
            <select value={campus} onChange={(event) => setCampus(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
              <option value="ALL">全校舎</option>
              {campuses.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          ) : (
            <span className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600">{viewerCampus || '自校舎'}</span>
          )}
          <select value={grade} onChange={(event) => setGrade(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
            <option value="">学年すべて</option>
            {LINE_GRADE_FILTERS.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select value={exportScope} onChange={(event) => setExportScope(event.target.value as 'filtered' | 'all')} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
            <option value="filtered">現在の絞り込み</option>
            <option value="all">対象の全生徒</option>
          </select>
          <button type="button" disabled={busy} onClick={exportTemplateCsv} className="rounded-2xl bg-slate-900 px-4 py-2 text-xs font-black text-white">CSVを書き出す</button>
        </div>
        <p className="text-[11px] font-bold text-slate-500">後ろ4列は空欄のサンプルです。Excel側で見出しの変更・追加・削除ができます。紐づけは「独自ID」で行います。</p>
      </section>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-black text-slate-900">2. CSV読み込み</h3>
        <label
          className="flex min-h-24 cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-xs font-bold text-slate-600"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void onPickCsv(event.dataTransfer.files?.[0]);
          }}
        >
          CSVをドロップ、またはクリックして選択
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(event) => { void onPickCsv(event.target.files?.[0]); }} />
        </label>
        {headers.length > 0 && (
          <p className="text-[11px] font-bold text-slate-500">
            読み込み {csvRows.length}行 / 見出し {headers.length}列 / 文字コード {encoding || 'utf-8'}
            {skipEmpty ? ` / 空行スキップ ${skippedEmptyCount}件` : ''}
          </p>
        )}
        <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
          <input type="checkbox" checked={skipEmpty} onChange={(event) => setSkipEmpty(event.target.checked)} />
          空行と、独自ID以外がすべて空の行をスキップする
        </label>
        {duplicateHeaders.length > 0 && (
          <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">見出しが重複しています: {duplicateHeaders.join('、')}。送信できません。</p>
        )}
      </section>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-black text-slate-900">3. 送信先</h3>
        <div className="flex flex-wrap gap-2">
          {([
            ['student', '生徒のみ'],
            ['guardian', '保護者のみ'],
            ['both', '生徒＋保護者'],
          ] as Array<[MergeAudience, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAudience(id)}
              className={audience === id
                ? 'rounded-2xl bg-emerald-600 px-4 py-2 text-xs font-black text-white'
                : 'rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-black text-emerald-700'}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-black text-slate-900">4. 文章と差し込みタグ</h3>
        <textarea
          ref={bodyRef}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={7}
          placeholder="例: {{氏名}}さん、{{join:第1講座,第2講座,第3講座}} の持ち物は {{持ち物}} です。"
          className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold"
        />
        <label className="flex items-start gap-2 text-xs font-bold text-slate-600">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={removeEmptyTagLines}
            onChange={(event) => setRemoveEmptyTagLines(event.target.checked)}
          />
          <span>
            差し込みタグがすべて空欄だった行を自動で詰める
            <span className="mt-0.5 block text-[11px] font-bold text-slate-500">※タグのない空行や、固定文字を含む行は消えません</span>
          </span>
        </label>
        <div className="flex flex-wrap gap-2">
          {headers.map((header) => (
            <button key={header} type="button" onClick={() => insertAtCursor(`{{${header}}}`)} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-black text-slate-700">
              {header}
            </button>
          ))}
        </div>
        <div className="space-y-2 rounded-2xl border border-slate-200 p-3">
          <p className="text-[11px] font-black text-slate-600">複数列を空欄除外でつなぐ</p>
          <div className="flex flex-wrap gap-2">
            {headers.filter((header) => header !== MERGE_CSV_ID_HEADER).map((header) => (
              <label key={header} className="flex items-center gap-1 text-[11px] font-bold text-slate-600">
                <input
                  type="checkbox"
                  checked={joinColumns.includes(header)}
                  onChange={(event) => {
                    setJoinColumns((prev) => (event.target.checked ? [...prev, header] : prev.filter((item) => item !== header)));
                  }}
                />
                {header}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input value={joinSeparator} onChange={(event) => setJoinSeparator(event.target.value)} className="w-20 rounded-xl border border-slate-200 px-2 py-1 text-xs font-bold" />
            <button
              type="button"
              disabled={joinColumns.length === 0}
              onClick={() => insertAtCursor(joinTag(joinColumns))}
              className="rounded-2xl border border-slate-200 px-3 py-1.5 text-[11px] font-black text-slate-700 disabled:opacity-50"
            >
              連結タグを挿入
            </button>
          </div>
        </div>
        {missingTemplateColumns.length > 0 && (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">選択中の文章が使う列がCSVにありません: {missingTemplateColumns.join('、')}</p>
        )}
      </section>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-black text-slate-900">5. 定型テンプレート</h3>
        <div className="flex flex-wrap gap-2">
          <input value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="定型名" className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
          <select value={selectedTemplateId} onChange={(event) => loadTemplate(event.target.value)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold">
            <option value="">定型を選択</option>
            {templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <button type="button" onClick={() => saveTemplate(false)} className="rounded-2xl bg-slate-900 px-3 py-2 text-xs font-black text-white">新規保存</button>
          <button type="button" onClick={() => saveTemplate(true)} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700">上書き保存</button>
          <button type="button" onClick={deleteTemplate} className="rounded-2xl border border-red-200 px-3 py-2 text-xs font-black text-red-600">削除</button>
          <button type="button" onClick={exportTemplates} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700">定型をJSONで書き出し</button>
          <label className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700 cursor-pointer">
            JSONから読み込み
            <input type="file" accept="application/json,.json" className="hidden" onChange={(event) => { void importTemplates(event.target.files?.[0]); }} />
          </label>
        </div>
        <p className="text-[11px] font-bold text-slate-500">定型はこのブラウザの localStorage に保存されます。他のPCへはJSONで受け渡しできます。</p>
      </section>

      <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-black text-slate-900">6. 送信前プレビュー</h3>
        <p className="text-[11px] font-bold text-slate-600">
          CSV行数 {csvRows.length} / 紐づき成功 {matchedCount} / ID不一致エラー {unmatchedCount} / 送信対象生徒数 {sendStudentCount} / 送信予定通数 {sendJobs.length} / 未連携スキップ数 {unlinkedSkipCount}
        </p>
        {leftoverCount > 0 && (
          <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">未展開の差し込みタグが残っているため送信できません。</p>
        )}
        {overlongCount > 0 && (
          <p className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">本文が4000文字を超える行があるため送信できません。</p>
        )}
        <input value={previewQuery} onChange={(event) => { setPreviewQuery(event.target.value); setPreviewPage(0); }} placeholder="独自ID・氏名・本文で検索" className="w-full rounded-2xl border border-slate-200 px-3 py-2 text-xs font-bold" />
        <div className="space-y-2">
          {pageRows.map((row) => (
            <article key={`${row.studentId}-${row.name}`} className={`rounded-2xl border p-3 ${row.leftover.length > 0 || row.unmatched ? 'border-red-200 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
              <p className="text-xs font-black text-slate-800">{row.name}（{row.studentId || 'IDなし'}） / 宛先: {row.destinations.join('・') || 'なし'}</p>
              <p className="mt-1 whitespace-pre-wrap text-xs font-bold text-slate-700">{row.body || '（本文なし）'}</p>
            </article>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" disabled={previewPage <= 0} onClick={() => setPreviewPage((page) => Math.max(0, page - 1))} className="rounded-2xl border border-slate-200 px-3 py-1.5 text-xs font-black disabled:opacity-50">前へ</button>
          <span className="text-[11px] font-bold text-slate-500">{previewPage + 1} / {pageCount}</span>
          <button type="button" disabled={previewPage + 1 >= pageCount} onClick={() => setPreviewPage((page) => page + 1)} className="rounded-2xl border border-slate-200 px-3 py-1.5 text-xs font-black disabled:opacity-50">次へ</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={sendBlocked || sending} onClick={() => { void runSend(); }} className="rounded-2xl bg-emerald-600 px-4 py-2 text-xs font-black text-white disabled:opacity-50">送信する</button>
          {sending && (
            <>
              <span className="text-xs font-black text-slate-700">{progress.done} / {progress.total}</span>
              <button type="button" onClick={() => { abortRef.current = true; }} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700">中断</button>
            </>
          )}
        </div>
        {sending && (
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-emerald-500" style={{ width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%` }} />
          </div>
        )}
      </section>

      {results.length > 0 && (
        <section className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-black text-slate-900">7. 送信結果</h3>
          <p className="text-xs font-bold text-slate-600">
            成功 {results.filter((item) => item.status === 'success').length} / 失敗 {results.filter((item) => item.status === 'failed').length} / 未連携スキップ {results.filter((item) => item.status === 'skipped').length}
          </p>
          <button type="button" onClick={downloadResults} className="rounded-2xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700">結果CSVをダウンロード</button>
        </section>
      )}
    </div>
  );
}
