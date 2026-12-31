import { NextResponse } from 'next/server';
import { previewLineCleanup } from '@/lib/lineCleanup';
import { requireLineAdmin } from '@/lib/lineStaffAuth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireLineAdmin(request);
  if ('error' in auth) return auth.error;
  const preview = await previewLineCleanup(auth.admin);
  if (preview.error || !preview.preview) {
    return NextResponse.json({
      error: preview.missingSchema ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : (preview.error || '件数を確認できませんでした。'),
    }, { status: preview.missingSchema ? 503 : 500 });
  }
  return NextResponse.json(preview.preview);
}
