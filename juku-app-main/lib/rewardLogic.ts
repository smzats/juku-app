export const REWARD_STATUSES = ['requested', 'ordered', 'delivered'] as const;
export type RewardStatus = (typeof REWARD_STATUSES)[number];

export const REWARD_STATUS_LABELS: Record<RewardStatus, string> = {
  requested: '申請中',
  ordered: '発注済',
  delivered: '渡し済',
};

export const REWARD_CSV_HEADERS = [
  '対象月',
  '申請日時(JST)',
  '校舎',
  '学年',
  '独自ID',
  '氏名',
  '商品コード',
  '商品名',
  '消費pt',
  'ステータス',
  '生徒メモ',
  '教師メモ',
] as const;

export const STUDENT_NOTE_MAX = 200;
export const TEACHER_NOTE_MAX = 500;
export const ITEM_CODE_MAX = 32;
export const REWARD_IMAGE_BUCKET = 'reward-images';
export const REWARD_IMAGE_MAX_BYTES = 3 * 1024 * 1024;

export function isRewardStatus(value: unknown): value is RewardStatus {
  return value === 'requested' || value === 'ordered' || value === 'delivered';
}

export function rewardStatusLabel(value: unknown): string {
  return isRewardStatus(value) ? REWARD_STATUS_LABELS[value] : '';
}

export function isTargetMonth(value: string): boolean {
  return /^[0-9]{4}-[0-9]{2}$/.test(value);
}

export function rewardSchemaMissing(message: string): boolean {
  return /reward_items|reward_redemptions|request_reward_redemption|schema cache|does not exist/i.test(message);
}

export function rewardExtrasMissing(message: string): boolean {
  return /item_code|image_url|item_code_snapshot/i.test(message);
}

export function normalizeItemCode(value: unknown): string | null {
  const text = value == null ? '' : String(value).trim();
  if (!text) return null;
  return text.slice(0, ITEM_CODE_MAX);
}

export function isSafeRewardImageUrl(value: unknown): boolean {
  const raw = value == null ? '' : String(value).trim();
  if (!raw) return true;
  const lower = raw.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:') || lower.startsWith('file:')) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  if (supabaseUrl) {
    try {
      const base = new URL(supabaseUrl);
      if (parsed.origin === base.origin) {
        return parsed.pathname.startsWith('/storage/v1/object/public/reward-images/');
      }
    } catch {
      // Fall through to generic https check.
    }
  }
  return true;
}

export function normalizeImageUrl(value: unknown): { ok: true; url: string | null } | { ok: false; error: string } {
  const raw = value == null ? '' : String(value).trim();
  if (!raw) return { ok: true, url: null };
  if (!isSafeRewardImageUrl(raw)) return { ok: false, error: '商品写真のURLが正しくありません。' };
  return { ok: true, url: raw };
}

export function rewardImageObjectPath(imageUrl: string): string | null {
  try {
    const parsed = new URL(imageUrl);
    const marker = '/storage/v1/object/public/reward-images/';
    const index = parsed.pathname.indexOf(marker);
    if (index < 0) return null;
    const path = decodeURIComponent(parsed.pathname.slice(index + marker.length));
    return path && !path.includes('..') ? path : null;
  } catch {
    return null;
  }
}

export function duplicateItemCodeError(message: string, code?: string): boolean {
  return code === '23505' || /reward_items_item_code_uidx|duplicate key/i.test(message);
}

export function mapRewardRpcError(message: string): { error: string; status: number } {
  if (/insufficient points/i.test(message)) return { error: 'ポイントが足りません。', status: 400 };
  if (/reward item is closed/i.test(message)) return { error: 'この商品はいま受付していません。', status: 409 };
  if (/reward item not found/i.test(message)) return { error: '商品が見つかりません。', status: 404 };
  if (/student is pending delete/i.test(message)) return { error: 'このアカウントでは交換申請できません。', status: 403 };
  if (/student not found/i.test(message)) return { error: '生徒が見つかりません。', status: 404 };
  if (/target_month must be YYYY-MM/i.test(message)) return { error: '対象月の形式が正しくありません。', status: 400 };
  if (/student_id is required/i.test(message)) return { error: '生徒が指定されていません。', status: 400 };
  if (rewardSchemaMissing(message)) return { error: '商品交換用テーブルが未作成です。SQLを実行してください。', status: 503 };
  return { error: message || '交換申請できませんでした。', status: 500 };
}

export function formatJstDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

export function clipNote(value: unknown, max: number): string {
  const text = value == null ? '' : String(value).trim();
  return text.slice(0, max);
}
