import { NextResponse } from 'next/server';
import { requireStaff, textValue } from '@/lib/adminVideoAuth';

export const runtime = 'nodejs';

type VimeoMeta = {
  input: string;
  vimeo_id: string;
  vimeo_url: string;
  title: string;
  thumbnail_url: string;
  error: string;
};

function parseVimeoInput(raw: string): { vimeo_id: string; vimeo_url: string } | null {
  const input = raw.trim();
  if (!input) return null;
  if (/^\d{6,}$/.test(input)) return { vimeo_id: input, vimeo_url: `https://vimeo.com/${input}` };
  const matched = input.match(/vimeo\.com\/(?:.*\/)?(\d{6,})/i);
  if (!matched) return null;
  const vimeoId = matched[1];
  const url = /^https?:\/\//i.test(input) ? input : `https://vimeo.com/${vimeoId}`;
  return { vimeo_id: vimeoId, vimeo_url: url };
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const payload = await response.json();
    return payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function thumbnailFromVimeoApi(payload: Record<string, unknown>): string {
  const pictures = payload.pictures && typeof payload.pictures === 'object' ? payload.pictures as { sizes?: Array<{ link?: string; width?: number }> } : null;
  const sizes = Array.isArray(pictures?.sizes) ? pictures.sizes : [];
  const sorted = [...sizes].sort((a, b) => (b.width || 0) - (a.width || 0));
  return textValue(sorted[0]?.link);
}

async function fetchWithToken(vimeoId: string, token: string): Promise<{ title: string; thumbnail_url: string; error: string }> {
  const response = await fetch(`https://api.vimeo.com/videos/${vimeoId}?fields=name,pictures`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.vimeo.*+json;version=3.4' },
  });
  const payload = await readJson(response);
  if (!response.ok) {
    const detail = textValue(payload.error) || textValue(payload.developer_message) || `HTTP ${response.status}`;
    return { title: '', thumbnail_url: '', error: `Vimeo APIで取得できませんでした。${detail}` };
  }
  return { title: textValue(payload.name), thumbnail_url: thumbnailFromVimeoApi(payload), error: '' };
}

async function fetchWithOembed(vimeoUrl: string): Promise<{ title: string; thumbnail_url: string; error: string }> {
  const response = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(vimeoUrl)}`);
  const payload = await readJson(response);
  if (!response.ok) {
    return { title: '', thumbnail_url: '', error: `Vimeoの公開情報を取得できませんでした。HTTP ${response.status}` };
  }
  const title = textValue(payload.title);
  if (!title) return { title: '', thumbnail_url: textValue(payload.thumbnail_url), error: 'Vimeoからタイトルを取得できませんでした。' };
  return { title, thumbnail_url: textValue(payload.thumbnail_url), error: '' };
}

async function resolveMeta(input: string): Promise<VimeoMeta> {
  const parsed = parseVimeoInput(input);
  if (!parsed) {
    return { input, vimeo_id: '', vimeo_url: '', title: '', thumbnail_url: '', error: 'VimeoのURLまたは動画IDを読み取れませんでした。' };
  }
  const token = process.env.VIMEO_ACCESS_TOKEN || '';
  try {
    if (token) {
      const viaApi = await fetchWithToken(parsed.vimeo_id, token);
      if (!viaApi.error && viaApi.title) {
        return { input, ...parsed, title: viaApi.title, thumbnail_url: viaApi.thumbnail_url, error: '' };
      }
      const viaOembed = await fetchWithOembed(parsed.vimeo_url);
      if (!viaOembed.error && viaOembed.title) {
        return { input, ...parsed, title: viaOembed.title, thumbnail_url: viaOembed.thumbnail_url, error: '' };
      }
      return {
        input,
        ...parsed,
        title: viaOembed.title || viaApi.title,
        thumbnail_url: viaOembed.thumbnail_url || viaApi.thumbnail_url,
        error: [viaApi.error, viaOembed.error].filter(Boolean).join(' / '),
      };
    }
    const viaOembed = await fetchWithOembed(parsed.vimeo_url);
    return { input, ...parsed, title: viaOembed.title, thumbnail_url: viaOembed.thumbnail_url, error: viaOembed.error };
  } catch (error) {
    const message = error instanceof Error ? error.message : '通信に失敗しました。';
    return { input, ...parsed, title: '', thumbnail_url: '', error: `Vimeo情報の取得に失敗しました。${message}` };
  }
}

export async function POST(request: Request) {
  const auth = await requireStaff(request);
  if ('error' in auth) return auth.error;

  let body: { urls?: unknown; url?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'リクエストを読み取れませんでした。' }, { status: 400 });
  }

  const lines = Array.isArray(body.urls)
    ? body.urls.map((item) => textValue(item)).filter(Boolean)
    : textValue(body.url).split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
  if (lines.length === 0) return NextResponse.json({ error: 'VimeoのURLを入力してください。' }, { status: 400 });
  if (lines.length > 50) return NextResponse.json({ error: '一度に取得できるURLは50件までです。' }, { status: 400 });

  const items: VimeoMeta[] = [];
  for (const line of lines) items.push(await resolveMeta(line));
  return NextResponse.json({ items, source: process.env.VIMEO_ACCESS_TOKEN ? 'vimeo_api' : 'oembed' });
}
