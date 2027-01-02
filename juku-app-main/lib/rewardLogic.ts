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
  '商品名',
  '消費pt',
  'ステータス',
  '生徒メモ',
  '教師メモ',
] as const;

export const STUDENT_NOTE_MAX = 200;
export const TEACHER_NOTE_MAX = 500;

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
