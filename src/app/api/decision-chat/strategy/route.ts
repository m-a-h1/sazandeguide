import { NextRequest, NextResponse } from 'next/server';
import {
  resolvePendingChatUpdate,
  verifyDecisionTargetOwnership,
} from '../../../../db/propertyDecisionRepo';
import {
  getStrategySettings,
  upsertStrategySettings,
} from '../../../../db/strategicAdviserRepo';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import { isPropertiesVaultUnlockedForRequest } from '../../../../lib/propertyDecisionTools';
import { loadStrategicPortfolioBundle } from '../../../../lib/strategicAdviserTools';
import { handleRouteError, parsePositiveIntId } from '../../../../lib/serverAuth';
import type { DecisionTargetType } from '../../../../types/app';
import {
  authorizeAdviserScope,
  validateStrategySettingsPatch,
} from '../../../../utils/strategicAdviser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseScope(
  targetTypeRaw: string | null,
  targetIdRaw: string | null
): { targetType: DecisionTargetType; targetId: number } {
  if (targetTypeRaw === 'project') {
    const id = parsePositiveIntId(String(targetIdRaw ?? ''));
    if (id) return { targetType: 'project', targetId: id };
  }
  if (targetTypeRaw === 'property_asset') {
    const id = parsePositiveIntId(String(targetIdRaw ?? ''));
    if (id) return { targetType: 'property_asset', targetId: id };
  }
  return { targetType: 'portfolio', targetId: 0 };
}

export async function GET(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const scope = parseScope(
      request.nextUrl.searchParams.get('targetType'),
      request.nextUrl.searchParams.get('targetId')
    );
    const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
    const ownership = await verifyDecisionTargetOwnership(
      auth.dbUserId,
      scope.targetType,
      scope.targetId
    );
    const check = authorizeAdviserScope({
      actorType: auth.actorType,
      builderId: auth.dbUserId,
      vaultUnlocked: vault.unlocked,
      targetType: scope.targetType,
      targetId: scope.targetId,
      recordOwnerBuilderId: ownership.ownerBuilderId,
    });
    if (!check.allowed) {
      return NextResponse.json(
        {
          error: check.reason,
          locked: scope.targetType === 'property_asset' && !vault.unlocked,
        },
        { status: check.status ?? 403 }
      );
    }

    const bundle = await loadStrategicPortfolioBundle({
      builderId: auth.dbUserId,
      targetType: scope.targetType,
      targetId: scope.targetId,
      vaultUnlocked: vault.unlocked,
    });

    return NextResponse.json(
      {
        settings: bundle.settings,
        snapshot: bundle,
        vaultConfigured: vault.configured,
        vaultUnlocked: vault.unlocked,
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت تحلیل نقدینگی، زمان فروش و تورم.');
  }
}

export async function PUT(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'اطلاعات ارسال نشده است.' }, { status: 400 });
    }
    const obj = body as Record<string, unknown>;

    if (obj.action === 'reject_chat_update') {
      const threadId = parsePositiveIntId(String(obj.threadId ?? ''));
      const messageId = typeof obj.messageId === 'string' ? obj.messageId.trim() : '';
      if (!threadId || !messageId) {
        return NextResponse.json({ error: 'شناسه پیام نامعتبر است.' }, { status: 400 });
      }
      const thread = await resolvePendingChatUpdate({
        builderId: auth.dbUserId,
        actorId: auth.actorId,
        threadId,
        messageId,
        status: 'rejected',
      });
      return NextResponse.json({ ok: true, thread });
    }

    const patchSource =
      obj.patch && typeof obj.patch === 'object' && !Array.isArray(obj.patch)
        ? (obj.patch as Record<string, unknown>)
        : obj;

    const validated = validateStrategySettingsPatch(patchSource);
    if (!validated.valid || !validated.data) {
      return NextResponse.json(
        { error: validated.error ?? 'مقادیر تنظیمات راهبردی نامعتبر است.' },
        { status: 400 }
      );
    }

    const settings = await upsertStrategySettings({
      builderId: auth.dbUserId,
      patch: validated.data,
      updatedBy: auth.username,
    });

    let updatedThread = null;
    if (obj.threadId && typeof obj.messageId === 'string' && obj.messageId.trim()) {
      const threadId = parsePositiveIntId(String(obj.threadId));
      if (threadId) {
        updatedThread = await resolvePendingChatUpdate({
          builderId: auth.dbUserId,
          actorId: auth.actorId,
          threadId,
          messageId: obj.messageId.trim(),
          status: 'confirmed',
        });
      }
    }

    // Re-read fresh snapshot for immediate UI update
    const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
    const scope = parseScope(
      typeof obj.targetType === 'string' ? obj.targetType : null,
      obj.targetId !== undefined ? String(obj.targetId) : null
    );
    const snapshot = await loadStrategicPortfolioBundle({
      builderId: auth.dbUserId,
      targetType: scope.targetType,
      targetId: scope.targetId,
      vaultUnlocked: vault.unlocked,
    });

    return NextResponse.json({
      settings: settings ?? (await getStrategySettings(auth.dbUserId)),
      snapshot,
      thread: updatedThread,
    });
  } catch (error) {
    return handleRouteError(error, 'ذخیره تنظیمات راهبردی انجام نشد.');
  }
}
