import { NextRequest, NextResponse } from 'next/server';
import {
  deleteTreasuryImageFromS3,
  detectImageMimeFromMagicBytes,
  getTreasuryImageUrl,
  isS3Configured,
  isTreasuryKeyOwnedByBuilder,
  MAX_UPLOAD_SIZE_BYTES,
  S3ConfigError,
  uploadTreasuryImageToS3,
} from '../../../../lib/projectImages';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const url = new URL(request.url);
    if (url.searchParams.get('status') === '1') {
      return NextResponse.json({ configured: isS3Configured() });
    }

    const key = url.searchParams.get('key')?.trim() ?? '';
    if (!key || !isTreasuryKeyOwnedByBuilder(auth.dbUserId, key)) {
      return NextResponse.json(
        { error: 'شناسهٔ تصویر سند نامعتبر است.' },
        { status: 400 }
      );
    }

    return NextResponse.redirect(await getTreasuryImageUrl(auth.dbUserId, key), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    if (error instanceof S3ConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return handleRouteError(error, 'خطا در دریافت سند از فضای ذخیره‌سازی.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    if (!isS3Configured()) {
      return NextResponse.json(
        {
          error:
            'فضای ذخیره‌سازی S3 هنوز پیکربندی نشده است. متغیرهای S3_BUCKET_NAME، S3_DOMAIN، S3_ACCESS_KEY و S3_SECRET_ACCESS_KEY را در تنظیمات سرور ثبت کنید.',
        },
        { status: 503 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: 'فایل تصویر ارسال نشده است.' },
        { status: 400 }
      );
    }

    if (file.size <= 0) {
      return NextResponse.json(
        { error: 'فایل انتخاب‌شده خالی است.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'حداکثر حجم مجاز برای هر تصویر ۵ مگابایت است.' },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime) {
      return NextResponse.json(
        { error: 'فقط تصاویر استاندارد با فرمت JPG، PNG یا WebP مجاز هستند.' },
        { status: 400 }
      );
    }

    const image = await uploadTreasuryImageToS3({
      userId: auth.dbUserId,
      builderName: auth.displayName || auth.username,
      buffer,
      detectedMime,
      originalFileName: file.name || 'document',
    });

    return NextResponse.json({ image }, { status: 201 });
  } catch (error) {
    if (error instanceof S3ConfigError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    return handleRouteError(error, 'خطا در بارگذاری سند در فضای S3.');
  }
}

export async function DELETE(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['treasury'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const key = typeof body?.key === 'string' ? body.key.trim() : '';
    if (!key || !isTreasuryKeyOwnedByBuilder(auth.dbUserId, key)) {
      return NextResponse.json(
        { error: 'شناسهٔ تصویر سند نامعتبر است.' },
        { status: 400 }
      );
    }

    await deleteTreasuryImageFromS3(auth.dbUserId, key);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error, 'خطا در حذف سند از فضای S3.');
  }
}
