import { NextResponse } from 'next/server';
import { archiveBody, buildLineArchive, markArchived } from '@/lib/lineArchive';
import { requireLineAdmin } from '@/lib/lineStaffAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireLineAdmin(request);
  if ('error' in auth) return auth.error;

  const url = new URL(request.url);
  const scopeRaw = text(url.searchParams.get('scope'));
  const scope = scopeRaw === 'messages' || scopeRaw === 'broadcasts' ? scopeRaw : 'all';
  const cutoffOnly = url.searchParams.get('cutoffOnly') !== 'false';
  const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'jsonl';
  const shouldMark = url.searchParams.get('markArchived') === 'true';

  const built = await buildLineArchive(auth.admin, scope, cutoffOnly);
  if (built.error) {
    return NextResponse.json({
      error: built.missingSchema ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : built.error,
    }, { status: built.missingSchema ? 503 : 500 });
  }

  const body = archiveBody(format, built.records);
  if (shouldMark) {
    const marked = await markArchived(auth.admin, built.messageIds, built.broadcastIds);
    if (marked.error) {
      return NextResponse.json({ error: 'ファイルは作成しましたが、退避済みマークに失敗したためダウンロードを止めています。' }, { status: 500 });
    }
  }

  const filename = `ylog_line_archive_${scope}.${format === 'csv' ? 'csv' : 'jsonl'}`;
  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/x-ndjson; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Line-Archive-Rows': String(built.records.length),
    },
  });
}
