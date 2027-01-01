import { createHmac, timingSafeEqual } from 'crypto';

export type LineProfile = {
  displayName: string;
  pictureUrl: string;
};

export type LinePushResult = {
  ok: boolean;
  error: string | null;
};

function channelAccessToken(): string {
  return process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
}

function channelSecret(): string {
  return process.env.LINE_CHANNEL_SECRET || '';
}

export function lineEnvStatus(): { secret: boolean; accessToken: boolean; liffId: boolean; loginChannelId: boolean } {
  return {
    secret: Boolean(channelSecret()),
    accessToken: Boolean(channelAccessToken()),
    liffId: Boolean(process.env.NEXT_PUBLIC_LINE_LIFF_ID),
    loginChannelId: Boolean(process.env.LINE_LOGIN_CHANNEL_ID),
  };
}

function summarizeLineError(raw: string): string {
  const compact = raw.replace(/\s+/g, ' ').trim();
  let summary = compact.slice(0, 300);
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const parts = ['message', 'error', 'error_description', 'details']
      .map((key) => parsed[key])
      .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
    if (parts.length > 0) summary = parts.join(': ').slice(0, 300);
  } catch {
    summary = compact.slice(0, 300);
  }
  return summary
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/(access_token|id_token|client_secret|channel_secret)=([^&\s]+)/gi, '$1=[redacted]');
}

function logLineHttpError(name: string, status: number, raw: string): string {
  const detail = summarizeLineError(raw) || 'empty body';
  console.error(`${name} HTTP ${status} ${detail}`);
  return detail;
}

export function verifyLineSignature(rawBody: string, signature: string | null): boolean {
  const secret = channelSecret();
  if (!secret || !signature) return false;
  const digest = createHmac('sha256', secret).update(rawBody).digest('base64');
  const expected = Buffer.from(digest);
  const incoming = Buffer.from(signature);
  if (expected.length !== incoming.length) return false;
  return timingSafeEqual(expected, incoming);
}

export async function verifyLiffIdToken(idToken: string): Promise<{ lineUserId: string } | { error: string; status: number }> {
  const clientId = process.env.LINE_LOGIN_CHANNEL_ID || '';
  if (!clientId) return { error: 'LINEログインの設定が不足しています。', status: 503 };
  if (!idToken) return { error: 'LINEのログインを確認できませんでした。', status: 401 };

  const body = new URLSearchParams();
  body.set('id_token', idToken);
  body.set('client_id', clientId);
  const response = await fetch('https://api.line.me/oauth2/v2.1/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const raw = await response.text().catch(() => '');
  if (!response.ok) {
    logLineHttpError('verifyLiffIdToken', response.status, raw);
    return { error: 'LINEのログインを確認できませんでした。', status: 401 };
  }
  let payload: { iss?: unknown; sub?: unknown; aud?: unknown; exp?: unknown } = {};
  try {
    payload = JSON.parse(raw || '{}') as { iss?: unknown; sub?: unknown; aud?: unknown; exp?: unknown };
  } catch {
    return { error: 'LINEのログインを確認できませんでした。', status: 401 };
  }
  const lineUserId = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const audience = typeof payload.aud === 'string' ? payload.aud.trim() : '';
  const issuer = typeof payload.iss === 'string' ? payload.iss.trim() : '';
  const expiresAt = typeof payload.exp === 'number' ? payload.exp : Number(payload.exp);
  if (
    !response.ok
    || !lineUserId
    || audience !== clientId
    || issuer !== 'https://access.line.me'
    || !Number.isFinite(expiresAt)
    || expiresAt * 1000 <= Date.now()
  ) {
    return { error: 'LINEのログインを確認できませんでした。', status: 401 };
  }
  return { lineUserId };
}

export async function getLineProfile(lineUserId: string): Promise<LineProfile | null> {
  const token = channelAccessToken();
  if (!token || !lineUserId) return null;
  try {
    const response = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(lineUserId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const raw = await response.text().catch(() => '');
    if (!response.ok) {
      logLineHttpError('getLineProfile', response.status, raw);
      return null;
    }
    let payload: { displayName?: unknown; pictureUrl?: unknown } = {};
    try {
      payload = JSON.parse(raw || '{}') as { displayName?: unknown; pictureUrl?: unknown };
    } catch {
      return null;
    }
    return {
      displayName: typeof payload.displayName === 'string' ? payload.displayName : '',
      pictureUrl: typeof payload.pictureUrl === 'string' ? payload.pictureUrl : '',
    };
  } catch {
    return null;
  }
}

async function postLineMessage(path: string, body: unknown): Promise<LinePushResult> {
  const token = channelAccessToken();
  if (!token) return { ok: false, error: 'LINEの送信設定が不足しています。' };
  const response = await fetch(`https://api.line.me${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (response.ok) return { ok: true, error: null };
  const raw = await response.text().catch(() => '');
  const detail = logLineHttpError('postLineMessage', response.status, raw);
  return { ok: false, error: `LINEへの送信に失敗しました。（${response.status} ${detail}）` };
}

export function sendLinePushMessage(lineUserId: string, text: string): Promise<LinePushResult> {
  return postLineMessage('/v2/bot/message/push', {
    to: lineUserId,
    messages: [{ type: 'text', text }],
  });
}

export function sendLineReplyMessage(replyToken: string, text: string): Promise<LinePushResult> {
  return postLineMessage('/v2/bot/message/reply', {
    replyToken,
    messages: [{ type: 'text', text }],
  });
}

export function sendLineMulticast(lineUserIds: string[], messages: Array<Record<string, string>>): Promise<LinePushResult> {
  return postLineMessage('/v2/bot/message/multicast', {
    to: lineUserIds,
    messages,
  });
}
