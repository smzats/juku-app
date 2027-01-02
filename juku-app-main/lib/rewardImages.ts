import type { SupabaseClient } from '@supabase/supabase-js';
import { REWARD_IMAGE_BUCKET, rewardImageObjectPath } from '@/lib/rewardLogic';

export function detectRewardImage(bytes: Uint8Array): { ext: 'jpg' | 'png' | 'webp'; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (
    bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

export function rewardImageExtFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'jpg';
  if (lower.endsWith('.png')) return 'png';
  if (lower.endsWith('.webp')) return 'webp';
  return '';
}

export async function maybeRemoveUnusedRewardImage(
  admin: SupabaseClient,
  imageUrl: string | null | undefined,
  exceptItemId = '',
): Promise<void> {
  const url = (imageUrl || '').trim();
  if (!url) return;
  const path = rewardImageObjectPath(url);
  if (!path) return;
  const used = await admin.from('reward_items').select('id').eq('image_url', url).limit(5);
  if (used.error) return;
  const others = (used.data || []).filter((row) => String(row.id || '') !== exceptItemId);
  if (others.length > 0) return;
  await admin.storage.from(REWARD_IMAGE_BUCKET).remove([path]);
}
