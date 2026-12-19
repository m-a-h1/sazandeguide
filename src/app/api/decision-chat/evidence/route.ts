import { NextRequest, NextResponse } from 'next/server';
import {
  createMarketEvidence,
  deleteMarketEvidence,
  getMarketEvidenceById,
  listMarketEvidence,
  verifyDecisionTargetOwnership,
} from '../../../../db/propertyDecisionRepo';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import { isPropertiesVaultUnlockedForRequest } from '../../../../lib/propertyDecisionTools';
import { handleRouteError, parsePositiveIntId } from '../../../../lib/serverAuth';
import type { DecisionTargetType } from '../../../../types/app';
import {
  authorizeDecisionToolCall,
  validateMarketEvidenceInput,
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
      return NextResponse.json({ error: check.reason }, { status: check.status ?? 403 });
    }

    const evidence = await listMarketEvidence(
      auth.dbUserId,
      target.targetType,
      target.targetId
    );
    return NextResponse.json({ evidence });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت شواهد بازار.');
  }
}

export async function POST(request: NextRequest) {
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
      return NextResponse.json({ error: check.reason }, { status: check.status ?? 403 });
    }

    const validated = validateMarketEvidenceInput({
      ...obj,
      currency: obj.currency || ownership.currency,
    });
    if (!validated.valid || !validated.data) {
      return NextResponse.json(
        { error: validated.error ?? 'اطلاعات شاهد بازار معتبر نیست.' },
        { status: 400 }
      );
    }

    const created = await createMarketEvidence({
      builderId: auth.dbUserId,
      targetType: target.targetType,
      targetId: target.targetId,
      data: validated.data,
    });
    return NextResponse.json({ evidence: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, 'ثبت شاهد بازار انجام نشد.');
  }
}

export async function DELETE(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const evidenceId = parsePositiveIntId(String(obj.evidenceId ?? ''));
    if (!evidenceId) {
      return NextResponse.json({ error: 'شناسه رکورد نامعتبر است.' }, { status: 400 });
    }
    const existing = await getMarketEvidenceById(auth.dbUserId, evidenceId);
    if (!existing) {
      return NextResponse.json({ error: 'رکورد مورد نظر یافت نشد.' }, { status: 404 });
    }
    if (existing.targetType === 'property_asset') {
      const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
      if (!vault.unlocked) {
        return NextResponse.json(
          {
            error:
              'برای حذف شواهد بازار املاک خزانه، ابتدا رمز عبور اختصاصی املاک را وارد کنید.',
            locked: true,
          },
          { status: 403 }
        );
      }
    }
    const deleted = await deleteMarketEvidence(auth.dbUserId, evidenceId);
    if (!deleted) {
      return NextResponse.json({ error: 'رکورد مورد نظر یافت نشد.' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return handleRouteError(error, 'حذف شاهد بازار انجام نشد.');
  }
}
