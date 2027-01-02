import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyLiffIdToken } from '@/lib/lineMessaging';
import {
  authEmailForStudent,
  lineService,
  listLinkedStudents,
  schemaMissing,
  studentIdFromEmail,
  teacherIdExists,
  unavailable,
} from '@/lib/lineContacts';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const ready = lineService();
  if (!ready) return unavailable();

  let body: { idToken?: unknown; studentId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const verified = await verifyLiffIdToken(text(body.idToken));
  if ('error' in verified) return NextResponse.json({ error: verified.error }, { status: verified.status });

  const requestedId = text(body.studentId);
  if (!requestedId) return NextResponse.json({ error: '生徒を選択してください。' }, { status: 400 });

  const linked = await listLinkedStudents(ready.admin, verified.lineUserId);
  if ('error' in linked) {
    const status = schemaMissing(linked.error) ? 503 : 500;
    return NextResponse.json({ error: status === 503 ? 'LINE連携のテーブルが未作成です。' : linked.error }, { status });
  }
  const selected = linked.students.find((student) => student.student_id.toLowerCase() === requestedId.toLowerCase());
  if (!selected) return NextResponse.json({ error: 'この生徒とは連携されていません。' }, { status: 403 });
  if (selected.relation_type === 'guardian') {
    return NextResponse.json({
      error: '保護者アカウントでは生徒画面を開けません。ホーム画面用アプリからログインしてください。',
    }, { status: 403 });
  }

  const enrolled = await ready.admin
    .from('students')
    .select('id,is_pending_delete')
    .eq('id', selected.student_id)
    .limit(1);
  if (enrolled.error) return NextResponse.json({ error: enrolled.error.message }, { status: 500 });
  const enrolledStudent = enrolled.data?.[0] as { id?: unknown; is_pending_delete?: unknown } | undefined;
  if (!enrolledStudent?.id || enrolledStudent.is_pending_delete === true) {
    return NextResponse.json({ error: 'この生徒とは連携されていません。' }, { status: 403 });
  }

  const teacher = await teacherIdExists(ready.admin, selected.student_id);
  if (typeof teacher !== 'boolean') return NextResponse.json({ error: teacher.error }, { status: 500 });
  if (teacher) return NextResponse.json({ error: 'このアカウントでは受験カレンダーを開けません。' }, { status: 403 });

  const email = authEmailForStudent(selected.student_id);
  const issuedAt = Date.now();
  const generated = await ready.admin.auth.admin.generateLink({ type: 'magiclink', email });
  const user = generated.data?.user;
  const hashedToken = generated.data?.properties?.hashed_token || '';
  const createdAt = Date.parse(user?.created_at || '');
  if (generated.error || !user?.email || user.email.toLowerCase() !== email.toLowerCase() || !hashedToken) {
    return NextResponse.json({ error: '受験カレンダー用のログインを発行できませんでした。' }, { status: 503 });
  }
  if (Number.isFinite(createdAt) && issuedAt - createdAt < 15_000) {
    await ready.admin.auth.admin.deleteUser(user.id);
    return NextResponse.json({ error: 'この生徒のログインがまだ作成されていません。' }, { status: 409 });
  }
  if (studentIdFromEmail(user.email).toLowerCase() !== selected.student_id.toLowerCase()) {
    return NextResponse.json({ error: '受験カレンダー用のログインを発行できませんでした。' }, { status: 403 });
  }

  const anon = createClient(ready.url, ready.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const verifiedOtp = await anon.auth.verifyOtp({ token_hash: hashedToken, type: 'magiclink' });
  const session = verifiedOtp.data.session;
  if (verifiedOtp.error || !session?.access_token || !session.refresh_token) {
    return NextResponse.json({ error: '受験カレンダー用のログインを発行できませんでした。' }, { status: 503 });
  }
  if ((session.user.email || '').toLowerCase() !== email.toLowerCase()) {
    return NextResponse.json({ error: '受験カレンダー用のログインを発行できませんでした。' }, { status: 403 });
  }

  return NextResponse.json({
    session: {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at ?? null,
    },
    user: {
      id: selected.student_id,
      name: selected.name,
      role: 'student',
      classroom: selected.branch_id,
      grade: selected.grade,
      email,
    },
    actingViaLine: true,
    actingRelationType: selected.relation_type,
    siblingCount: linked.students.length,
  });
}
