import { sendNotification, setVapidDetails } from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';

export const PUSH_ENDPOINT_MAX = 2048;
export const PUSH_KEY_MAX = 255;
export const PUSH_TEST_COOLDOWN_MS = 15_000;
export const PUSH_SEND_TIMEOUT_MS = 5000;

export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
};

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

export type NotifySummary = {
  skipped: boolean;
  sent: number;
  failed: number;
  cleaned: number;
};

type StoredSubscription = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

const testCooldown = new Map<string, number>();

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    text(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)
    && text(process.env.VAPID_PRIVATE_KEY)
    && text(process.env.VAPID_SUBJECT),
  );
}

export function vapidPublicKey(): string {
  return isWebPushConfigured() ? text(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) : '';
}

export function pushSchemaMissing(message: string): boolean {
  return /push_subscriptions|schema cache|does not exist/i.test(message);
}

export function validatePushEndpoint(value: unknown): { ok: true; endpoint: string } | { ok: false; error: string } {
  const endpoint = text(value);
  if (!endpoint) return { ok: false, error: '通知先が指定されていません。' };
  if (endpoint.length > PUSH_ENDPOINT_MAX) return { ok: false, error: '通知先が長すぎます。' };
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return { ok: false, error: '通知先の形式が正しくありません。' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, error: '通知先は https のみ受け付けます。' };
  return { ok: true, endpoint };
}

export function validatePushKeys(keys: unknown): { ok: true; p256dh: string; auth: string } | { ok: false; error: string } {
  const record = keys && typeof keys === 'object' ? keys as { p256dh?: unknown; auth?: unknown } : {};
  const p256dh = text(record.p256dh);
  const auth = text(record.auth);
  if (!p256dh || !auth) return { ok: false, error: '通知キーが不足しています。' };
  if (p256dh.length > PUSH_KEY_MAX || auth.length > PUSH_KEY_MAX) return { ok: false, error: '通知キーが長すぎます。' };
  return { ok: true, p256dh, auth };
}

export function attendancePushPayload(input: {
  studentId: string;
  studentName: string;
  branchName: string;
  eventType: 'in' | 'out';
  scannedAt: string;
}): PushPayload {
  const time = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(input.scannedAt));
  const entered = input.eventType !== 'out';
  return {
    title: entered ? 'Y-Log 入室通知' : 'Y-Log 退室通知',
    body: `${input.studentName}さんが${entered ? '入室' : '退室'}しました（${time} JST・${input.branchName}）`,
    url: '/guardian',
    tag: `attendance-${input.studentId}-${input.eventType}`,
  };
}

export function testPushPayload(): PushPayload {
  return {
    title: 'Y-Log 通知テスト',
    body: '出退通知は正常に届きます。',
    url: '/guardian',
    tag: 'ylog-push-test',
  };
}

export function payloadHasSensitiveFields(payload: PushPayload): boolean {
  const blob = `${payload.title} ${payload.body}`;
  return /ポイント|残高|受験|志望|pt\b/i.test(blob);
}

function configureWebPush(): boolean {
  if (!isWebPushConfigured()) return false;
  setVapidDetails(
    text(process.env.VAPID_SUBJECT),
    text(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY),
    text(process.env.VAPID_PRIVATE_KEY),
  );
  return true;
}

function statusCodeOf(error: unknown): number {
  if (error && typeof error === 'object' && 'statusCode' in error) {
    return Number((error as { statusCode?: unknown }).statusCode || 0);
  }
  return 0;
}

async function deactivateSubscription(admin: SupabaseClient, id: string): Promise<void> {
  await admin.from('push_subscriptions').update({ is_active: false }).eq('id', id);
}

export async function sendPushPayload(
  admin: SupabaseClient,
  subscription: StoredSubscription,
  payload: PushPayload,
): Promise<'sent' | 'failed' | 'cleaned'> {
  if (!configureWebPush()) return 'failed';
  try {
    await sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      },
      JSON.stringify(payload),
      { timeout: PUSH_SEND_TIMEOUT_MS },
    );
    await admin.from('push_subscriptions').update({ last_sent_at: new Date().toISOString() }).eq('id', subscription.id);
    return 'sent';
  } catch (error) {
    const status = statusCodeOf(error);
    if (status === 404 || status === 410) {
      await deactivateSubscription(admin, subscription.id);
      return 'cleaned';
    }
    return 'failed';
  }
}

async function listGuardianPushTargets(
  admin: SupabaseClient,
  studentId: string,
): Promise<StoredSubscription[]> {
  const links = await admin
    .from('line_student_links')
    .select('line_contact_id')
    .eq('student_id', studentId)
    .eq('relation_type', 'guardian');
  if (links.error) throw new Error(links.error.message);
  const contactIds: string[] = [];
  for (const row of links.data || []) {
    const id = text(row.line_contact_id);
    if (id && !contactIds.includes(id)) contactIds.push(id);
  }
  if (contactIds.length === 0) return [];

  const accounts = await admin
    .from('guardian_accounts')
    .select('id')
    .in('line_contact_id', contactIds);
  if (accounts.error) throw new Error(accounts.error.message);
  const accountIds: string[] = [];
  for (const row of accounts.data || []) {
    const id = text(row.id);
    if (id && !accountIds.includes(id)) accountIds.push(id);
  }
  if (accountIds.length === 0) return [];

  const listed = await admin
    .from('push_subscriptions')
    .select('id,endpoint,p256dh,auth')
    .in('guardian_account_id', accountIds)
    .eq('is_active', true);
  if (listed.error) throw new Error(listed.error.message);

  const seen: string[] = [];
  const rows: StoredSubscription[] = [];
  for (const row of listed.data || []) {
    const endpoint = text(row.endpoint);
    if (!endpoint || seen.includes(endpoint)) continue;
    seen.push(endpoint);
    rows.push({
      id: text(row.id),
      endpoint,
      p256dh: text(row.p256dh),
      auth: text(row.auth),
    });
  }
  return rows;
}

export async function notifyGuardiansOfAttendance(
  admin: SupabaseClient,
  input: {
    studentId: string;
    studentName: string;
    branchName: string;
    eventType: 'in' | 'out';
    scannedAt: string;
  },
): Promise<NotifySummary> {
  const empty: NotifySummary = { skipped: true, sent: 0, failed: 0, cleaned: 0 };
  try {
    if (!isWebPushConfigured()) return empty;
    const payload = attendancePushPayload(input);
    const targets = await listGuardianPushTargets(admin, input.studentId);
    const results = await Promise.allSettled(targets.map((row) => sendPushPayload(admin, row, payload)));
    const summary: NotifySummary = { skipped: false, sent: 0, failed: 0, cleaned: 0 };
    for (const result of results) {
      if (result.status !== 'fulfilled') {
        summary.failed += 1;
        continue;
      }
      if (result.value === 'sent') summary.sent += 1;
      else if (result.value === 'cleaned') summary.cleaned += 1;
      else summary.failed += 1;
    }
    return summary;
  } catch {
    return { skipped: false, sent: 0, failed: 1, cleaned: 0 };
  }
}

export async function listActiveGuardianSubscriptions(
  admin: SupabaseClient,
  guardianAccountId: string,
  endpoint = '',
): Promise<{ rows: StoredSubscription[]; error: string | null }> {
  let query = admin
    .from('push_subscriptions')
    .select('id,endpoint,p256dh,auth')
    .eq('guardian_account_id', guardianAccountId)
    .eq('is_active', true);
  if (endpoint) query = query.eq('endpoint', endpoint);
  const listed = await query;
  if (listed.error) return { rows: [], error: listed.error.message };
  return {
    rows: (listed.data || []).map((row) => ({
      id: text(row.id),
      endpoint: text(row.endpoint),
      p256dh: text(row.p256dh),
      auth: text(row.auth),
    })),
    error: null,
  };
}

export function consumeTestCooldown(guardianAccountId: string, now = Date.now()): { ok: true } | { ok: false; retryAfterMs: number } {
  const last = testCooldown.get(guardianAccountId) || 0;
  const wait = PUSH_TEST_COOLDOWN_MS - (now - last);
  if (wait > 0) return { ok: false, retryAfterMs: wait };
  testCooldown.set(guardianAccountId, now);
  return { ok: true };
}

export async function sendGuardianTestPush(
  admin: SupabaseClient,
  guardianAccountId: string,
  endpoint = '',
): Promise<NotifySummary | { error: string; status: number }> {
  if (!isWebPushConfigured()) {
    return { skipped: true, sent: 0, failed: 0, cleaned: 0 };
  }
  const listed = await listActiveGuardianSubscriptions(admin, guardianAccountId, endpoint);
  if (listed.error) {
    return { error: pushSchemaMissing(listed.error) ? '通知用テーブルが未作成です。SQLを実行してください。' : listed.error, status: pushSchemaMissing(listed.error) ? 503 : 500 };
  }
  const payload = testPushPayload();
  const results = await Promise.allSettled(listed.rows.map((row) => sendPushPayload(admin, row, payload)));
  const summary: NotifySummary = { skipped: false, sent: 0, failed: 0, cleaned: 0 };
  for (const result of results) {
    if (result.status !== 'fulfilled') {
      summary.failed += 1;
      continue;
    }
    if (result.value === 'sent') summary.sent += 1;
    else if (result.value === 'cleaned') summary.cleaned += 1;
    else summary.failed += 1;
  }
  return summary;
}
