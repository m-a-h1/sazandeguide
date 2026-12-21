import * as webPush from 'web-push';
import {
  listActorPushSubscriptions,
  listAdminPushSubscriptions,
  removeStalePushSubscription,
  type PushActorType,
} from '../db/pushSubscriptionsRepo';
import type { PushSubscriptionDoc } from '../models/PushSubscription';
import {
  buildNewReportPushPayload,
  buildTestPushPayload,
  type ReportPushNotificationPayload,
} from '../utils/webPush';

let configuredSignature = '';

function readVapidEnv(): {
  publicKey: string;
  privateKey: string;
  subject: string;
} {
  const publicKey = (process.env.VAPID_PUBLIC_KEY ?? '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY ?? '').trim();
  const rawSubject = (process.env.VAPID_SUBJECT ?? '').trim();
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : 'mailto:admin@example.com';
  return { publicKey, privateKey, subject };
}

export function isWebPushConfigured(): boolean {
  const { publicKey, privateKey } = readVapidEnv();
  return Boolean(publicKey && privateKey);
}

export function getPublicVapidKey(): string | null {
  const { publicKey, privateKey } = readVapidEnv();
  if (!publicKey || !privateKey) return null;
  return publicKey;
}

function ensureVapidConfigured(): boolean {
  const { publicKey, privateKey, subject } = readVapidEnv();
  if (!publicKey || !privateKey) return false;
  const sig = `${subject}|${publicKey}`;
  if (configuredSignature !== sig) {
    webPush.setVapidDetails(subject, publicKey, privateKey);
    configuredSignature = sig;
  }
  return true;
}

async function deliverToSubscriptions(
  subscriptions: PushSubscriptionDoc[],
  payload: ReportPushNotificationPayload
): Promise<{
  configured: boolean;
  totalSubscriptions: number;
  sent: number;
  failed: number;
  removedStale: number;
}> {
  if (!ensureVapidConfigured()) {
    return {
      configured: false,
      totalSubscriptions: 0,
      sent: 0,
      failed: 0,
      removedStale: 0,
    };
  }

  if (subscriptions.length === 0) {
    return {
      configured: true,
      totalSubscriptions: 0,
      sent: 0,
      failed: 0,
      removedStale: 0,
    };
  }

  const serialized = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  let removedStale = 0;

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.keys.p256dh,
              auth: sub.keys.auth,
            },
          },
          serialized,
          { TTL: 60 * 60 * 24 }
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          removedStale += 1;
          await removeStalePushSubscription(sub.endpoint);
        } else {
          failed += 1;
        }
      }
    })
  );

  return {
    configured: true,
    totalSubscriptions: subscriptions.length,
    sent,
    failed,
    removedStale,
  };
}

export async function sendPushPayloadToActor(params: {
  builderId: number;
  actorType: PushActorType;
  actorId: number;
  payload: ReportPushNotificationPayload;
}) {
  if (!ensureVapidConfigured()) {
    return {
      configured: false,
      totalSubscriptions: 0,
      sent: 0,
      failed: 0,
      removedStale: 0,
    };
  }
  const subscriptions = await listActorPushSubscriptions({
    builderId: params.builderId,
    actorType: params.actorType,
    actorId: params.actorId,
  });
  return deliverToSubscriptions(subscriptions, params.payload);
}

export async function sendPushPayloadToAdmins(
  builderId: number,
  payload: ReportPushNotificationPayload
) {
  if (!ensureVapidConfigured()) {
    return {
      configured: false,
      totalSubscriptions: 0,
      sent: 0,
      failed: 0,
      removedStale: 0,
    };
  }
  const subscriptions = await listAdminPushSubscriptions(builderId);
  return deliverToSubscriptions(subscriptions, payload);
}

export async function sendNewReportPushToAdmin(params: {
  builderId: number;
  reportId: number;
  senderName: string;
  reportTitle: string;
  reportDateJalali?: string;
}): Promise<void> {
  try {
    const payload = buildNewReportPushPayload(params);
    await sendPushPayloadToAdmins(params.builderId, payload);
  } catch {
    // Non-blocking: push delivery failure must never fail report creation
  }
}

export async function sendTestPushToActor(params: {
  builderId: number;
  actorType: PushActorType;
  actorId: number;
}) {
  return sendPushPayloadToActor({
    ...params,
    payload: buildTestPushPayload(),
  });
}

export async function sendTestPushToAdmin(builderId: number) {
  return sendPushPayloadToAdmins(builderId, buildTestPushPayload());
}
