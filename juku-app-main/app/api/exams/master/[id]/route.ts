import { NextResponse } from 'next/server';
import { requireExamAdmin } from '@/lib/examAuth';
import { invalidateExamUniversityListCache } from '@/lib/examUniversityListCache';
import {
  invalidateExamMasterCache,
  isUuid,
  loadExamMasterRow,
  parseMasterPatch,
  text,
} from '@/lib/examMaster';

export const runtime = 'nodejs';

export async function PATCH(request: Request, context: { params: { id: string } }) {
  const auth = await requireExamAdmin(request);
  if ('error' in auth) return auth.error;

  const id = text(context.params.id);
  if (!isUuid(id)) return NextResponse.json({ error: '入試データの指定が正しくありません。' }, { status: 400 });

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const parsedPatch = parseMasterPatch(body);
  if ('error' in parsedPatch) return NextResponse.json({ error: parsedPatch.error }, { status: 400 });

  const beforeResult = await loadExamMasterRow(auth.admin, id);
  if ('error' in beforeResult) return NextResponse.json({ error: beforeResult.error }, { status: beforeResult.status });

  const updated = await auth.admin.from('universities_exams').update(parsedPatch.patch).eq('id', id);
  if (updated.error) return NextResponse.json({ error: updated.error.message }, { status: 500 });

  invalidateExamMasterCache();
  invalidateExamUniversityListCache();

  const afterResult = await loadExamMasterRow(auth.admin, id);
  if ('error' in afterResult) return NextResponse.json({ error: afterResult.error }, { status: afterResult.status });

  return NextResponse.json({
    before: beforeResult.row,
    after: afterResult.row,
  });
}
