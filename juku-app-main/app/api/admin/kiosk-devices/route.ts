import { NextResponse } from 'next/server';
import { requireAttendanceStaff, resolveCampusScope } from '@/lib/attendanceStaff';
import { createKioskToken, hashKioskToken, kioskSchemaMissing } from '@/lib/kioskAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function GET(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  const scope = resolveCampusScope(auth, text(new URL(request.url).searchParams.get('branch_id')));
  if ('error' in scope) return scope.error;

  let query = auth.admin
    .from('kiosk_devices')
    .select('id,branch_id,device_name,is_active,revoked_at,last_seen_at,created_at')
    .order('created_at', { ascending: false });
  if (scope.campus) query = query.eq('branch_id', scope.campus);
  const listed = await query;
  if (listed.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(listed.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : listed.error.message,
    }, { status: kioskSchemaMissing(listed.error.message) ? 503 : 500 });
  }
  return NextResponse.json({
    devices: (listed.data || []).map((row) => ({
      id: text(row.id),
      branch_id: text(row.branch_id),
      device_name: text(row.device_name),
      is_active: row.is_active === true && !row.revoked_at,
      revoked_at: text(row.revoked_at) || null,
      last_seen_at: text(row.last_seen_at) || null,
      created_at: text(row.created_at),
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  let body: { branchId?: unknown; deviceName?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }
  const deviceName = text(body.deviceName);
  const requestedBranch = text(body.branchId);
  const scope = resolveCampusScope(auth, requestedBranch || (auth.role === 'teacher' ? auth.campus : ''));
  if ('error' in scope) return scope.error;
  const branchId = scope.campus || requestedBranch;
  if (!branchId) return NextResponse.json({ error: '校舎を指定してください。' }, { status: 400 });
  if (!deviceName) return NextResponse.json({ error: '端末名を入力してください。' }, { status: 400 });

  const token = createKioskToken();
  const inserted = await auth.admin.from('kiosk_devices').insert({
    branch_id: branchId,
    device_name: deviceName,
    token_hash: hashKioskToken(token),
    is_active: true,
  }).select('id,branch_id,device_name,is_active,created_at').limit(1);
  if (inserted.error) {
    return NextResponse.json({
      error: kioskSchemaMissing(inserted.error.message) ? '出退用テーブルが未作成です。SQLを実行してください。' : inserted.error.message,
    }, { status: kioskSchemaMissing(inserted.error.message) ? 503 : 500 });
  }
  const row = inserted.data?.[0];
  return NextResponse.json({
    device: {
      id: text(row?.id),
      branch_id: text(row?.branch_id),
      device_name: text(row?.device_name),
      is_active: true,
    },
    token,
  });
}
