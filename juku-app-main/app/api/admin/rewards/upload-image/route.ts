import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { requireAttendanceStaff } from '@/lib/attendanceStaff';
import { detectRewardImage, rewardImageExtFromName } from '@/lib/rewardImages';
import { REWARD_IMAGE_BUCKET, REWARD_IMAGE_MAX_BYTES } from '@/lib/rewardLogic';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await requireAttendanceStaff(request);
  if ('error' in auth) return auth.error;
  if (auth.role !== 'admin') {
    return NextResponse.json({ error: '商品写真のアップロードは管理者のみできます。' }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: '画像を読み取れませんでした。' }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: '画像ファイルを選択してください。' }, { status: 400 });
  if (file.size <= 0 || file.size > REWARD_IMAGE_MAX_BYTES) {
    return NextResponse.json({ error: '画像は3MB以下のJPEG / PNG / WebPにしてください。' }, { status: 400 });
  }

  const mime = (file.type || '').toLowerCase();
  const extFromName = rewardImageExtFromName(file.name || '');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime) || !extFromName) {
    return NextResponse.json({ error: '画像はJPEG / PNG / WebPだけ保存できます。' }, { status: 400 });
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  const detected = detectRewardImage(buffer);
  if (!detected || detected.mime !== mime || detected.ext !== extFromName) {
    return NextResponse.json({ error: '画像はJPEG / PNG / WebPだけ保存できます。' }, { status: 400 });
  }

  const objectPath = `rewards/${Date.now()}-${randomUUID()}.${detected.ext}`;
  const uploaded = await auth.admin.storage.from(REWARD_IMAGE_BUCKET).upload(objectPath, buffer, {
    contentType: detected.mime,
    upsert: false,
  });
  if (uploaded.error) {
    const missing = /bucket|not found|does not exist/i.test(uploaded.error.message);
    return NextResponse.json({
      error: missing ? '商品写真用バケットが未作成です。attendance_reward_extras.sql を確認して実行してください。' : '画像を保存できませんでした。',
    }, { status: missing ? 503 : 500 });
  }

  const publicUrl = auth.admin.storage.from(REWARD_IMAGE_BUCKET).getPublicUrl(objectPath).data.publicUrl;
  return NextResponse.json({ image_url: publicUrl, path: objectPath });
}
