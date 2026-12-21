import { connectToDatabase } from '../lib/mongodb';
import {
  PushSubscriptionModel,
  type PushSubscriptionDoc,
} from '../models/PushSubscription';
import type { PushSubscriptionPayload } from '../utils/webPush';

export type PushActorType = 'builder_admin' | 'team_user';

export async function upsertActorPushSubscription(params: {
  builderId: number;
  actorType: PushActorType;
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
        actorType: params.actorType,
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

export async function deleteActorPushSubscriptionByEndpoint(params: {
  builderId: number;
  actorType: PushActorType;
  actorId: number;
  endpoint: string;
}): Promise<boolean> {
  await connectToDatabase();
  const res = await PushSubscriptionModel.deleteOne({
    builderId: params.builderId,
    actorId: params.actorId,
    actorType: params.actorType,
    endpoint: params.endpoint,
  });
  return res.deletedCount > 0;
}

export async function listActorPushSubscriptions(params: {
  builderId: number;
  actorType: PushActorType;
  actorId: number;
}): Promise<PushSubscriptionDoc[]> {
  await connectToDatabase();
  return PushSubscriptionModel.find({
    builderId: params.builderId,
    actorType: params.actorType,
    actorId: params.actorId,
  }).lean();
}

export async function countActorPushSubscriptions(params: {
  builderId: number;
  actorType: PushActorType;
  actorId: number;
}): Promise<number> {
  await connectToDatabase();
  return PushSubscriptionModel.countDocuments({
    builderId: params.builderId,
    actorId: params.actorId,
    actorType: params.actorType,
  });
}

export async function hasActorPushSubscriptionEndpoint(params: {
  builderId: number;
  actorType: PushActorType;
  actorId: number;
  endpoint: string;
}): Promise<boolean> {
  await connectToDatabase();
  const found = await PushSubscriptionModel.exists({
    builderId: params.builderId,
    actorId: params.actorId,
    actorType: params.actorType,
    endpoint: params.endpoint,
  });
  return Boolean(found);
}

// Legacy admin wrappers preserved for existing callers
export async function upsertAdminPushSubscription(params: {
  builderId: number;
  actorId: number;
  subscription: PushSubscriptionPayload;
  userAgent?: string;
}): Promise<PushSubscriptionDoc> {
  return upsertActorPushSubscription({
    ...params,
    actorType: 'builder_admin',
  });
}

export async function deleteAdminPushSubscriptionByEndpoint(params: {
  builderId: number;
  actorId: number;
  endpoint: string;
}): Promise<boolean> {
  return deleteActorPushSubscriptionByEndpoint({
    ...params,
    actorType: 'builder_admin',
  });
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
  return countActorPushSubscriptions({
    builderId,
    actorType: 'builder_admin',
    actorId,
  });
}

export async function hasAdminPushSubscriptionEndpoint(
  builderId: number,
  actorId: number,
  endpoint: string
): Promise<boolean> {
  return hasActorPushSubscriptionEndpoint({
    builderId,
    actorType: 'builder_admin',
    actorId,
    endpoint,
  });
}

export async function removeStalePushSubscription(
  endpoint: string
): Promise<void> {
  await connectToDatabase();
  await PushSubscriptionModel.deleteOne({ endpoint }).catch(() => {});
}
