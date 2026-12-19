import { NextRequest, NextResponse } from 'next/server';
import { sendTestPushToAdmin } from '../../../../lib/webPush';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, { requireAdmin: true });
  if (response || !auth) return response!;

  try {
    const result = await sendTestPushToAdmin(auth.dbUserId);
    if (!result.configured) {
      return NextResponse.json(
        {
          error:
            'کلیدهای VAPID در تنظیمات سرور ثبت نشده‌اند. ابتدا VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY را تنظیم کنید.',
        },
        { status: 503 }
      );
    }
    if (result.totalSubscriptions === 0) {
      return NextResponse.json(
        { error: 'هنوز هیچ دستگاهی برای دریافت اعلان فعال نشده است.' },
        { status: 400 }
      );
    }
    if (result.sent === 0) {
      return NextResponse.json(
        {
          error:
            'ارسال اعلان آزمایشی به دستگاه‌های ثبت‌شده ناموفق بود. لطفاً اعلان را مجدداً فعال کنید.',
          result,
        },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    return handleRouteError(error, 'ارسال اعلان آزمایشی انجام نشد.');
  }
}
