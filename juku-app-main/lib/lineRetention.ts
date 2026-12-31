export const MESSAGE_ARCHIVE_DAYS = 90;
export const MESSAGE_UNARCHIVED_EXTRA_DAYS = 30;
export const MESSAGE_DELETE_UNARCHIVED_DAYS = MESSAGE_ARCHIVE_DAYS + MESSAGE_UNARCHIVED_EXTRA_DAYS;
export const BROADCAST_DELETE_DAYS = 365;

export function cutoffIso(days: number, now = Date.now()): string {
  return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
}
