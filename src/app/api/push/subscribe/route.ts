import { NextRequest, NextResponse } from 'next/server';
import {
  countAdminPushSubscriptions,
  deleteAdminPushSubscriptionByEndpoint,
  hasAdminPushSubscriptionEndpoint,
  upsertAdminPushSubscription,
} from '../../../../db/pushSubscriptionsRepo';
import { isWebPushConfigured } from '../../../../lib/webPush';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';
import {
  isValidPushEndpoint,
  validatePushSubscriptionInput,
} from '../../../../utils/webPush';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, { requireAdmin: true });
  if (response || !auth) return response!;

  try {
    const endpoint = request.nextUrl.searchParams.get('endpoint')?.trim() ?? '';
    const [activeDevicesCount, isEndpointSubscribed] = await Promise.all([
      countAdminPushSubscriptions(auth.dbUserId, auth.actorId),
      endpoint && isValidPushEndpoint(endpoint)
        ? hasAdminPushSubscriptionEndpoint(auth.dbUserId, auth.actorId, endpoint)
        : Promise.resolve(false),
    ]);
    return NextResponse.json(
      {
        configured: isWebPushConfigured(),
        activeDevicesCount,
        isEndpointSubscribed,
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در بررسی وضعیت اعلان‌ها.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, { requireAdmin: true });
  if (response || !auth) return response!;

  if (auth.actorType !== 'builder_admin') {
    return NextResponse.json(
      { error: 'فعال‌سازی اعلان گزارش‌ها فقط برای مدیر اصلی مجاز است.' },
      { status: 403 }
    );
  }

  if (!isWebPushConfigured()) {
    return NextResponse.json(
      {
        error:
          'کلیدهای VAPID در تنظیمات سرور ثبت نشده‌اند. ابتدا VAPID_PUBLIC_KEY و VAPID_PRIVATE_KEY را تنظیم کنید.',
      },
      { status: 503 }
    );
  }

  try {
    const body = await request.json().catch(() => null);
    const subscriptionInput =
      body && typeof body === 'object' && 'subscription' in body
        ? (body as { subscription: unknown }).subscription
        : body;

    const check = validatePushSubscriptionInput(subscriptionInput);
    if (!check.valid || !check.data) {
      return NextResponse.json(
        { error: check.error ?? 'اطلاعات اشتراک اعلان نامعتبر است.' },
        { status: 400 }
      );
    }

    await upsertAdminPushSubscription({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
      subscription: check.data,
      userAgent: request.headers.get('user-agent') ?? '',
    });

    const activeDevicesCount = await countAdminPushSubscriptions(
      auth.dbUserId,
      auth.actorId
    );

    return NextResponse.json({
      ok: true,
      subscribed: true,
      activeDevicesCount,
    });
  } catch (error) {
    return handleRouteError(error, 'ثبت اشتراک اعلان انجام نشد.');
  }
}

export async function DELETE(request: NextRequest) {
  const { auth, response } = await requireAuth(request, { requireAdmin: true });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const endpoint =
      body && typeof body === 'object' && typeof body.endpoint === 'string'
        ? body.endpoint.trim()
        : '';

    if (!isValidPushEndpoint(endpoint)) {
      return NextResponse.json(
        { error: 'آدرس اشتراک اعلان معتبر نیست.' },
        { status: 400 }
      );
    }

    await deleteAdminPushSubscriptionByEndpoint({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
      endpoint,
    });

    const activeDevicesCount = await countAdminPushSubscriptions(
      auth.dbUserId,
      auth.actorId
    );

    return NextResponse.json({
      ok: true,
      subscribed: false,
      activeDevicesCount,
    });
  } catch (error) {
    return handleRouteError(error, 'لغو اشتراک اعلان انجام نشد.');
  }
}
