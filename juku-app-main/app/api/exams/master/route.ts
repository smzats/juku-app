import { NextResponse } from 'next/server';
import { requireExamAdmin } from '@/lib/examAuth';
import { listExamMasterRows } from '@/lib/examMaster';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireExamAdmin(request);
  if ('error' in auth) return auth.error;

  const result = await listExamMasterRows(auth.admin, new URL(request.url).searchParams);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 500 });

  return NextResponse.json({
    rows: result.rows,
    total: result.total,
    page: result.page,
    page_size: result.pageSize,
    fiscal_years: result.fiscalYears,
  });
}
