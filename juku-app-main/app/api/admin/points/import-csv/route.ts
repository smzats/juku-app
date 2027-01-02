import { NextResponse } from 'next/server';
import { loadAttendanceStudent, resolveCsvReferenceKey, validatePointCsvRow } from '@/lib/attendancePoints';
import { requireAttendanceStaff, studentInScope } from '@/lib/attendanceStaff';
import { kioskSchemaMissing } from '@/lib/kioskAuth';
import { parsePointCsvBytes } from '@/lib/pointsCsv';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

type PreviewRow = {
  rowNumber: number;
  studentId: string;
  delta: number;
  category: string;
  title: string;
  dateJst: string;
  referenceKey: string;
  note: string;
  action: 'insert' | 'skip' | 'error';
  error?: string;
};

async function buildPreview(
  admin: Parameters<typeof loadAttendanceStudent>[0],
  auth: { role: 'admin' | 'teacher'; campus: string },
  buffer: ArrayBuffer,
): Promise<{ encoding: string; rows: PreviewRow[]; error: string | null }> {
  const parsed = parsePointCsvBytes(buffer);
  if (parsed.error) return { encoding: parsed.encoding, rows: [], error: parsed.error };

  const existing = await admin.from('point_ledger').select('reference_key');
  if (existing.error) return { encoding: parsed.encoding, rows: [], error: existing.error.message };
  const used = new Set<string>();
  for (const row of existing.data || []) {
    const key = text(row.reference_key);
    if (key) used.add(key);
  }

  const rows: PreviewRow[] = [];
  const seenInFile = new Set<string>();
  for (const row of parsed.rows) {
    const validated = validatePointCsvRow({
      studentId: row.studentId,
      deltaRaw: row.deltaRaw,
      categoryRaw: row.categoryRaw,
      title: row.title,
      dateJst: row.dateJst,
    });
    if (!validated.ok) {
      rows.push({
        rowNumber: row.rowNumber,
        studentId: row.studentId,
        delta: 0,
        category: row.categoryRaw,
        title: row.title,
        dateJst: row.dateJst,
        referenceKey: row.referenceKey,
        note: row.note,
        action: 'error',
        error: validated.error,
      });
      continue;
    }
    const loaded = await loadAttendanceStudent(admin, row.studentId);
    if ('error' in loaded) {
      rows.push({
        rowNumber: row.rowNumber,
        studentId: row.studentId,
        delta: validated.delta,
        category: validated.category,
        title: validated.title,
        dateJst: validated.dateJst,
        referenceKey: row.referenceKey,
        note: row.note,
        action: 'error',
        error: loaded.error,
      });
      continue;
    }
    if (loaded.student.is_pending_delete) {
      rows.push({
        rowNumber: row.rowNumber,
        studentId: loaded.student.id,
        delta: validated.delta,
        category: validated.category,
        title: validated.title,
        dateJst: validated.dateJst,
        referenceKey: row.referenceKey,
        note: row.note,
        action: 'error',
        error: '退塾予定の生徒です。',
      });
      continue;
    }
    if (!studentInScope(loaded.student.branch_id, auth.role === 'teacher' ? auth.campus : null)) {
      rows.push({
        rowNumber: row.rowNumber,
        studentId: loaded.student.id,
        delta: validated.delta,
        category: validated.category,
        title: validated.title,
        dateJst: validated.dateJst,
        referenceKey: row.referenceKey,
        note: row.note,
        action: 'error',
        error: '権限外校舎の生徒です。',
      });
      continue;
    }
    const referenceKey = resolveCsvReferenceKey(loaded.student.id, validated.dateJst, validated.category, validated.title, row.referenceKey);
    if (used.has(referenceKey) || seenInFile.has(referenceKey)) {
      rows.push({
        rowNumber: row.rowNumber,
        studentId: loaded.student.id,
        delta: validated.delta,
        category: validated.category,
        title: validated.title,
        dateJst: validated.dateJst,
        referenceKey,
        note: row.note,
        action: 'skip',
      });
      continue;
    }
    seenInFile.add(referenceKey);
    rows.push({
      rowNumber: row.rowNumber,
      studentId: loaded.student.id,
      delta: validated.delta,
      category: validated.category,
      title: validated.title,
      dateJst: validated.dateJst,
      referenceKey,
      note: row.note,
      action: 'insert',
    });
  }
  return { encoding: parsed.encoding, rows, error: null };
}

export async function GET(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  const listed = await auth.admin
    .from('point_import_batches')
    .select('id,filename,imported_by,row_count,total_delta,created_at')
    .order('created_at', { ascending: false })
    .limit(30);
  if (listed.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(listed.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : listed.error.message,
    }, { status: kioskSchemaMissing(listed.error.message) ? 503 : 500 });
  }
  const batches = (listed.data || []).filter((row) => auth.role === 'admin' || text(row.imported_by).toLowerCase() === auth.callerId.toLowerCase());
  return NextResponse.json({
    batches: batches.map((row) => ({
      id: text(row.id),
      filename: text(row.filename),
      imported_by: text(row.imported_by),
      row_count: Number(row.row_count || 0),
      total_delta: Number(row.total_delta || 0),
      created_at: text(row.created_at),
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'CSVを読み取れませんでした。' }, { status: 400 });
  const mode = text(form.get('mode')) === 'commit' ? 'commit' : 'preview';
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'CSVファイルを選択してください。' }, { status: 400 });
  const buffer = await file.arrayBuffer();
  const preview = await buildPreview(auth.admin, auth, buffer);
  if (preview.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(preview.error) ? '出退用テーブルが未作成です。SQLを実行してください。' : preview.error,
    }, { status: kioskSchemaMissing(preview.error) ? 503 : 400 });
  }

  const insertRows = preview.rows.filter((row) => row.action === 'insert');
  const skipCount = preview.rows.filter((row) => row.action === 'skip').length;
  const errorCount = preview.rows.filter((row) => row.action === 'error').length;
  const totalDelta = insertRows.reduce((sum, row) => sum + row.delta, 0);
  const summary = {
    encoding: preview.encoding,
    insert_count: insertRows.length,
    skip_count: skipCount,
    error_count: errorCount,
    total_delta: totalDelta,
    rows: preview.rows,
  };
  if (mode !== 'commit') return NextResponse.json(summary);
  if (errorCount > 0) return NextResponse.json({ error: 'エラー行があるため反映できません。', ...summary }, { status: 400 });

  const batch = await auth.admin.from('point_import_batches').insert({
    filename: file.name || 'points.csv',
    imported_by: auth.callerId,
    row_count: insertRows.length,
    total_delta: totalDelta,
  }).select('id').limit(1);
  if (batch.error || !batch.data?.[0]?.id) {
    return NextResponse.json({
      error: kioskSchemaMissing(batch.error?.message || '') ? '出退用テーブルが未作成です。SQLを実行してください。' : (batch.error?.message || '取り込み履歴を保存できませんでした。'),
    }, { status: kioskSchemaMissing(batch.error?.message || '') ? 503 : 500 });
  }
  const batchId = text(batch.data[0].id);

  let committed = 0;
  let skipped = skipCount;
  let committedDelta = 0;
  for (const row of insertRows) {
    const inserted = await auth.admin.from('point_ledger').insert({
      student_id: row.studentId,
      delta: row.delta,
      category: row.category,
      title: row.title,
      event_date_jst: row.dateJst,
      reference_key: row.referenceKey,
      import_batch_id: batchId,
      created_by: auth.callerId,
      note: row.note || null,
    });
    if (!inserted.error) {
      committed += 1;
      committedDelta += row.delta;
      continue;
    }
    if (inserted.error.code === '23505' || /duplicate|unique/i.test(inserted.error.message)) {
      skipped += 1;
      continue;
    }
    return NextResponse.json({ error: inserted.error.message }, { status: 500 });
  }

  await auth.admin.from('point_import_batches').update({
    row_count: committed,
    total_delta: committedDelta,
  }).eq('id', batchId);

  return NextResponse.json({
    ...summary,
    committed: true,
    insert_count: committed,
    skip_count: skipped,
    total_delta: committedDelta,
    batch_id: batchId,
  });
}
