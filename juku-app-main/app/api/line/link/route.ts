import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { shouldPromoteLinkedStatus } from '@/lib/lineContactMeta';
import { getLineProfile, sendLinePushMessage, verifyLiffIdToken } from '@/lib/lineMessaging';
import {
  assertLinkAllowed,
  authEmailForStudent,
  clearLinkFailures,
  ensureContact,
  findStudentForLink,
  lineService,
  listLinkedStudents,
  recordLinkFailure,
  schemaMissing,
  unavailable,
} from '@/lib/lineContacts';
import { ensureGuardianAccount } from '@/lib/guardianAuth';

export const runtime = 'nodejs';

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export async function POST(request: Request) {
  const ready = lineService();
  if (!ready) return unavailable();

  let body: { idToken?: unknown; loginId?: unknown; password?: unknown; relationType?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const verified = await verifyLiffIdToken(text(body.idToken));
  if ('error' in verified) return NextResponse.json({ error: verified.error }, { status: verified.status });

  const loginId = text(body.loginId);
  const password = text(body.password);
  const relationType = text(body.relationType) === 'guardian' ? 'guardian' : text(body.relationType) === 'student' ? 'student' : '';
  if (!loginId || !password || !relationType || loginId.length > 200 || password.length > 200) {
    return NextResponse.json({ error: '独自ID・パスワード・区分を確認してください。' }, { status: 400 });
  }

  const allowed = await assertLinkAllowed(ready.admin, verified.lineUserId);
  if ('error' in allowed) return allowed.error;

  const directory = await findStudentForLink(ready.admin, loginId);
  if ('error' in directory) {
    if (directory.status !== 401) return NextResponse.json({ error: directory.error }, { status: directory.status });
    await recordLinkFailure(ready.admin, verified.lineUserId);
    return NextResponse.json({ error: 'IDまたはパスワードが違います。' }, { status: 401 });
  }

  const anon = createClient(ready.url, ready.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const studentId = text(directory.student.id);
  const email = authEmailForStudent(studentId);
  const signed = await anon.auth.signInWithPassword({ email, password });
  const signedEmail = text(signed.data.session?.user.email).toLowerCase();
  if (signed.error || !signed.data.session || signedEmail !== email.toLowerCase()) {
    await recordLinkFailure(ready.admin, verified.lineUserId);
    return NextResponse.json({ error: 'IDまたはパスワードが違います。' }, { status: 401 });
  }
  await anon.auth.signOut();
  await clearLinkFailures(ready.admin, verified.lineUserId);

  const profile = await getLineProfile(verified.lineUserId);
  const displayNameFetched = Boolean(text(profile?.displayName));
  const contact = await ensureContact(ready.admin, verified.lineUserId, profile);
  if ('error' in contact) {
    const status = schemaMissing(contact.error) ? 503 : 500;
    return NextResponse.json({ error: status === 503 ? 'LINE連携のテーブルが未作成です。' : contact.error }, { status });
  }

  const existingLink = await ready.admin
    .from('line_student_links')
    .select('id')
    .eq('line_contact_id', contact.id)
    .eq('student_id', studentId)
    .limit(1);
  if (existingLink.error) {
    const status = schemaMissing(existingLink.error.message) ? 503 : 500;
    return NextResponse.json({ error: status === 503 ? 'LINE連携のテーブルが未作成です。' : existingLink.error.message }, { status });
  }
  const isNewLink = !existingLink.data?.[0];

  const linked = await ready.admin.from('line_student_links').upsert({
    line_contact_id: contact.id,
    student_id: studentId,
    relation_type: relationType,
    verified_at: new Date().toISOString(),
  }, { onConflict: 'line_contact_id,student_id' });
  if (linked.error) return NextResponse.json({ error: linked.error.message }, { status: 500 });

  const currentContact = await ready.admin.from('line_contacts').select('status').eq('id', contact.id).limit(1);
  const contactPatch: Record<string, unknown> = { contact_type: 'linked' };
  if (shouldPromoteLinkedStatus(currentContact.data?.[0]?.status)) contactPatch.status = '塾生';
  await ready.admin.from('line_contacts').update(contactPatch).eq('id', contact.id);

  let pushSent = !isNewLink;
  let pushError: string | null = null;
  if (isNewLink) {
    const studentName = text(directory.student.name);
    const message = studentName ? `${studentName}さんのY-Log連携が完了しました！` : 'Y-Log連携が完了しました！';
    try {
      const pushed = await sendLinePushMessage(verified.lineUserId, message);
      pushSent = pushed.ok;
      pushError = pushed.ok ? null : (pushed.error || 'LINEへの送信に失敗しました。');
      if (!pushed.ok) console.error(`linkPush ${pushError}`);
      if (pushed.ok) {
        const inserted = await ready.admin.from('line_messages').insert({
          line_contact_id: contact.id,
          direction: 'outbound',
          message_type: 'text',
          body: message,
        });
        if (inserted.error) console.error(`linkPushHistory ${inserted.error.message}`);
      }
    } catch (pushFailure) {
      pushSent = false;
      pushError = pushFailure instanceof Error ? pushFailure.message : 'LINEへの送信に失敗しました。';
      console.error(`linkPush ${pushError}`);
    }
  }

  let guardianCode = '';
  if (relationType === 'guardian') {
    const ensured = await ensureGuardianAccount(ready.admin, contact.id, studentId);
    if (!('error' in ensured)) guardianCode = ensured.account.guardian_code;
  }

  const students = await listLinkedStudents(ready.admin, verified.lineUserId);
  if ('error' in students) return NextResponse.json({ error: students.error }, { status: 500 });
  return NextResponse.json({
    students: students.students,
    guardian_code: guardianCode || undefined,
    pushSent,
    pushError,
    displayNameFetched,
  });
}
