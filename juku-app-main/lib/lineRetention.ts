export const MESSAGE_ARCHIVE_DAYS = 90;
export const MESSAGE_UNARCHIVED_EXTRA_DAYS = 30;
export const MESSAGE_DELETE_UNARCHIVED_DAYS = MESSAGE_ARCHIVE_DAYS + MESSAGE_UNARCHIVED_EXTRA_DAYS;
export const BROADCAST_DELETE_MONTHS = 15;

export function cutoffIso(days: number, now = Date.now()): string {
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
}

export function cutoffMonthsIso(months: number, now = new Date()): string {
  const date = new Date(now.getTime());
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() - months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return date.toISOString();
}
