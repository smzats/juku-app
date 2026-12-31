import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { requireLineStaff } from '@/lib/lineStaffAuth';
import { LINE_MEDIA_BUCKET, LINE_MEDIA_MAX_BYTES, publicMediaUrl } from '@/lib/lineBroadcasts';

export const runtime = 'nodejs';

function detectImage(bytes: Uint8Array): { ext: 'jpg' | 'png'; mime: 'image/jpeg' | 'image/png' } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  return null;
}

export async function POST(request: Request) {
  const auth = await requireLineStaff(request);
  if ('error' in auth) return auth.error;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: '画像を読み取れませんでした。' }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: '画像ファイルを選択してください。' }, { status: 400 });
  if (file.size <= 0 || file.size > LINE_MEDIA_MAX_BYTES) {
    return NextResponse.json({ error: '画像は2MB以下のJPEGまたはPNGにしてください。' }, { status: 400 });
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  const detected = detectImage(buffer);
  if (!detected) return NextResponse.json({ error: '画像はJPEGまたはPNGだけ保存できます。' }, { status: 400 });

  const mediaPath = `${randomUUID()}.${detected.ext}`;
  const uploaded = await auth.admin.storage.from(LINE_MEDIA_BUCKET).upload(mediaPath, buffer, {
    contentType: detected.mime,
    upsert: false,
  });
  if (uploaded.error) {
    const missing = /bucket|not found|does not exist/i.test(uploaded.error.message);
    return NextResponse.json({
      error: missing ? '画像用バケットが未作成です。line_media_storage.sql を確認して実行してください。' : '画像を保存できませんでした。',
    }, { status: missing ? 503 : 500 });
  }

  return NextResponse.json({
    mediaPath,
    previewUrl: publicMediaUrl(mediaPath),
  });
}
