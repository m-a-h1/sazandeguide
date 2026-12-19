import { connectToDatabase } from '../lib/mongodb';
import {
  PushSubscriptionModel,
  type PushSubscriptionDoc,
} from '../models/PushSubscription';
import type { PushSubscriptionPayload } from '../utils/webPush';

export async function upsertAdminPushSubscription(params: {
  builderId: number;
  actorId: number;
  subscription: PushSubscriptionPayload;
  userAgent?: string;
}): Promise<PushSubscriptionDoc> {
  await connectToDatabase();
  const safeUa = (params.userAgent ?? '').trim().slice(0, 300);
  const doc = await PushSubscriptionModel.findOneAndUpdate(
    { endpoint: params.subscription.endpoint },
    {
      $set: {
        builderId: params.builderId,
        actorId: params.actorId,
        actorType: 'builder_admin',
        endpoint: params.subscription.endpoint,
        keys: {
          p256dh: params.subscription.keys.p256dh,
          auth: params.subscription.keys.auth,
        },
        userAgent: safeUa,
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();
  return doc!;
}

export async function deleteAdminPushSubscriptionByEndpoint(params: {
  builderId: number;
  actorId: number;
  endpoint: string;
}): Promise<boolean> {
  await connectToDatabase();
  const res = await PushSubscriptionModel.deleteOne({
    builderId: params.builderId,
    actorId: params.actorId,
    actorType: 'builder_admin',
    endpoint: params.endpoint,
  });
  return res.deletedCount > 0;
}

export async function listAdminPushSubscriptions(
  builderId: number
): Promise<PushSubscriptionDoc[]> {
  await connectToDatabase();
  return PushSubscriptionModel.find({
    builderId,
    actorType: 'builder_admin',
  }).lean();
}

export async function countAdminPushSubscriptions(
  builderId: number,
  actorId: number
): Promise<number> {
  await connectToDatabase();
  return PushSubscriptionModel.countDocuments({
    builderId,
    actorId,
    actorType: 'builder_admin',
  });
}

export async function hasAdminPushSubscriptionEndpoint(
  builderId: number,
  actorId: number,
  endpoint: string
): Promise<boolean> {
  await connectToDatabase();
  const found = await PushSubscriptionModel.exists({
    builderId,
    actorId,
    actorType: 'builder_admin',
    endpoint,
  });
  return Boolean(found);
}

export async function removeStalePushSubscription(
  endpoint: string
): Promise<void> {
  await connectToDatabase();
  await PushSubscriptionModel.deleteOne({ endpoint }).catch(() => {});
}
