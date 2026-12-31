import { NextResponse } from 'next/server';
import { lineEnvStatus } from '@/lib/lineMessaging';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { buildContactsCsv, filterContacts, loadStaffContacts, parseContactFilters } from '@/lib/lineStaffContacts';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  const loaded = await loadStaffContacts(auth.admin, auth.role, auth.campus);
  if (loaded.error) {
    return NextResponse.json({
      error: loaded.missingSchema ? 'LINE連携のテーブルが未作成です。SQLを実行してください。' : loaded.error,
    }, { status: loaded.missingSchema ? 503 : 500 });
  }

  const url = new URL(request.url);
  const filters = parseContactFilters(url, auth.role, auth.campus);
  const contacts = filterContacts(loaded.contacts, filters);
  if (url.searchParams.get('format') === 'csv') {
    return new NextResponse(buildContactsCsv(contacts), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="ylog_line_contacts.csv"',
        'X-Line-Csv-Rows': String(contacts.length),
      },
    });
  }

  const env = lineEnvStatus();
  return NextResponse.json({
    contacts,
    role: auth.role,
    viewer_campus: auth.campus,
    campuses: loaded.campuses,
    line_ready: env.accessToken,
    schema_ready: true,
  });
}
