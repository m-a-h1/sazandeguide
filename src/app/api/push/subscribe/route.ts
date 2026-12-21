import { NextRequest, NextResponse } from 'next/server';
import {
  countActorPushSubscriptions,
  deleteActorPushSubscriptionByEndpoint,
  hasActorPushSubscriptionEndpoint,
  upsertActorPushSubscription,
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
  const { auth, response } = await requireAuth(request);
  if (response || !auth) return response!;
  if (auth.actorType === 'superadmin') {
    return NextResponse.json(
      { configured: false, activeDevicesCount: 0, isEndpointSubscribed: false },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  }

  try {
    const endpoint = request.nextUrl.searchParams.get('endpoint')?.trim() ?? '';
    const [activeDevicesCount, isEndpointSubscribed] = await Promise.all([
      countActorPushSubscriptions({
        builderId: auth.dbUserId,
        actorType: auth.actorType,
        actorId: auth.actorId,
      }),
      endpoint && isValidPushEndpoint(endpoint)
        ? hasActorPushSubscriptionEndpoint({
            builderId: auth.dbUserId,
            actorType: auth.actorType,
            actorId: auth.actorId,
            endpoint,
          })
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
  const { auth, response } = await requireAuth(request);
  if (response || !auth) return response!;
  if (auth.actorType === 'superadmin') {
    return NextResponse.json(
      { error: 'فعال‌سازی اعلان فقط برای کاربران مجموعه مجاز است.' },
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

    await upsertActorPushSubscription({
      builderId: auth.dbUserId,
      actorType: auth.actorType,
      actorId: auth.actorId,
      subscription: check.data,
      userAgent: request.headers.get('user-agent') ?? '',
    });

    const activeDevicesCount = await countActorPushSubscriptions({
      builderId: auth.dbUserId,
      actorType: auth.actorType,
      actorId: auth.actorId,
    });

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
  const { auth, response } = await requireAuth(request);
  if (response || !auth) return response!;
  if (auth.actorType === 'superadmin') {
    return NextResponse.json({ ok: true, subscribed: false, activeDevicesCount: 0 });
  }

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

    await deleteActorPushSubscriptionByEndpoint({
      builderId: auth.dbUserId,
      actorType: auth.actorType,
      actorId: auth.actorId,
      endpoint,
    });

    const activeDevicesCount = await countActorPushSubscriptions({
      builderId: auth.dbUserId,
      actorType: auth.actorType,
      actorId: auth.actorId,
    });

    return NextResponse.json({
      ok: true,
      subscribed: false,
      activeDevicesCount,
    });
  } catch (error) {
    return handleRouteError(error, 'لغو اشتراک اعلان انجام نشد.');
  }
}
