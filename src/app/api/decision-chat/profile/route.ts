import { NextRequest, NextResponse } from 'next/server';
import {
  getDecisionProfile,
  listMarketEvidence,
  resolvePendingChatUpdate,
  upsertDecisionProfile,
  verifyDecisionTargetOwnership,
} from '../../../../db/propertyDecisionRepo';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import {
  buildRawCashFlowEntriesFromBundle,
  isPropertiesVaultUnlockedForRequest,
  loadDecisionDataBundle,
} from '../../../../lib/propertyDecisionTools';
import { handleRouteError, parsePositiveIntId } from '../../../../lib/serverAuth';
import type { DecisionTargetType } from '../../../../types/app';
import { getTodayJalali } from '../../../../utils/jalali';
import {
  authorizeDecisionToolCall,
  buildSellVsHoldComparison,
  validateDecisionProfilePatch,
} from '../../../../utils/propertyDecision';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseTarget(
  targetTypeRaw: unknown,
  targetIdRaw: unknown
): { targetType: DecisionTargetType; targetId: number } | null {
  if (targetTypeRaw !== 'project' && targetTypeRaw !== 'property_asset') {
    return null;
  }
  const targetId = parsePositiveIntId(String(targetIdRaw ?? ''));
  if (!targetId) return null;
  return { targetType: targetTypeRaw, targetId };
}

export async function GET(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  const target = parseTarget(
    request.nextUrl.searchParams.get('targetType'),
    request.nextUrl.searchParams.get('targetId')
  );
  if (!target) {
    return NextResponse.json(
      { error: 'شناسه یا نوع ملک/پروژه نامعتبر است.' },
      { status: 400 }
    );
  }

  try {
    const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
    const ownership = await verifyDecisionTargetOwnership(
      auth.dbUserId,
      target.targetType,
      target.targetId
    );
    const check = authorizeDecisionToolCall({
      actorType: auth.actorType,
      builderId: auth.dbUserId,
      vaultUnlocked: vault.unlocked,
      targetType: target.targetType,
      targetId: target.targetId,
      recordOwnerBuilderId: ownership.ownerBuilderId,
    });
    if (!check.allowed) {
      return NextResponse.json(
        { error: check.reason, locked: target.targetType === 'property_asset' && !vault.unlocked },
        { status: check.status ?? 403 }
      );
    }

    const [profile, evidence, bundle] = await Promise.all([
      getDecisionProfile(auth.dbUserId, target.targetType, target.targetId),
      listMarketEvidence(auth.dbUserId, target.targetType, target.targetId),
      loadDecisionDataBundle({
        builderId: auth.dbUserId,
        targetType: target.targetType,
        targetId: target.targetId,
      }),
    ]);

    const rawEntries = buildRawCashFlowEntriesFromBundle(
      bundle,
      target.targetType,
      target.targetId
    );
    const latestOffer = evidence.find((e) => e.kind === 'formal_offer') ?? null;
    const comparison = buildSellVsHoldComparison({
      asOfDateJalali: getTodayJalali(),
      currency: bundle.currency,
      evidenceCurrency: latestOffer?.currency ?? null,
      availableCash: bundle.liquidCashTotal,
      committedCashAmount: profile?.committedCashAmount ?? null,
      offerGrossAmount: latestOffer?.priceTotal ?? null,
      sellingCostPercent: profile?.sellingCostPercent ?? null,
      offerPaymentSteps: latestOffer?.paymentSteps,
      monthlyRentIncome: profile?.monthlyRentIncome ?? null,
      monthlyHoldingCost: profile?.monthlyHoldingCost ?? null,
      remainingConstructionCost: profile?.remainingConstructionCost ?? null,
      holdingHorizonMonths: profile?.holdingHorizonMonths ?? null,
      annualDiscountRatePercent: profile?.annualDiscountRatePercent ?? null,
      expectedAnnualAppreciationPercent:
        profile?.expectedAnnualAppreciationPercent ?? null,
      datedObligations: rawEntries.filter((e) => e.direction === 'outflow'),
      datedExpectedReceipts: rawEntries.filter((e) => e.direction === 'inflow'),
    });

    return NextResponse.json(
      {
        profile,
        currency: bundle.currency,
        targetTitle: ownership.title,
        liquidCashTotal: bundle.liquidCashTotal,
        comparison,
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت پروفایل تصمیم‌گیری.');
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
    const target = parseTarget(obj.targetType, obj.targetId);
    if (!target) {
      return NextResponse.json(
        { error: 'شناسه یا نوع ملک/پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
    const ownership = await verifyDecisionTargetOwnership(
      auth.dbUserId,
      target.targetType,
      target.targetId
    );
    const check = authorizeDecisionToolCall({
      actorType: auth.actorType,
      builderId: auth.dbUserId,
      vaultUnlocked: vault.unlocked,
      targetType: target.targetType,
      targetId: target.targetId,
      recordOwnerBuilderId: ownership.ownerBuilderId,
    });
    if (!check.allowed) {
      return NextResponse.json(
        { error: check.reason },
        { status: check.status ?? 403 }
      );
    }

    // Optional: mark a pending AI update message as rejected without changing DB profile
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

    const validated = validateDecisionProfilePatch(patchSource);
    if (!validated.valid || !validated.data) {
      return NextResponse.json(
        { error: validated.error ?? 'مقادیر پروفایل تصمیم‌گیری نامعتبر است.' },
        { status: 400 }
      );
    }

    const profile = await upsertDecisionProfile({
      builderId: auth.dbUserId,
      targetType: target.targetType,
      targetId: target.targetId,
      patch: validated.data as Record<string, unknown>,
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

    return NextResponse.json({ profile, thread: updatedThread });
  } catch (error) {
    return handleRouteError(error, 'ذخیره پروفایل تصمیم‌گیری انجام نشد.');
  }
}
