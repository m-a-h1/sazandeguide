import { NextRequest, NextResponse } from 'next/server';
import {
  createDecisionChatThread,
  listDecisionChatThreads,
  verifyDecisionTargetOwnership,
} from '../../../../db/propertyDecisionRepo';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import { isPropertiesVaultUnlockedForRequest } from '../../../../lib/propertyDecisionTools';
import { handleRouteError, parsePositiveIntId } from '../../../../lib/serverAuth';
import type { DecisionTargetType } from '../../../../types/app';
import { authorizeAdviserScope } from '../../../../utils/strategicAdviser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseTarget(
  targetTypeRaw: unknown,
  targetIdRaw: unknown
): { targetType: DecisionTargetType; targetId: number } | null {
  if (targetTypeRaw === 'portfolio') {
    const raw = String(targetIdRaw ?? '0');
    const targetId = Number(raw);
    if (targetId !== 0) return null;
    return { targetType: 'portfolio', targetId: 0 };
  }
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

  try {
    const rawType = request.nextUrl.searchParams.get('targetType');
    const rawId = request.nextUrl.searchParams.get('targetId');
    const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);

    if (rawType || rawId) {
      const target = parseTarget(rawType, rawId);
      if (!target) {
        return NextResponse.json(
          { error: 'شناسه یا نوع ملک/پروژه نامعتبر است.' },
          { status: 400 }
        );
      }
      const ownership = await verifyDecisionTargetOwnership(
        auth.dbUserId,
        target.targetType,
        target.targetId
      );
      const check = authorizeAdviserScope({
        actorType: auth.actorType,
        builderId: auth.dbUserId,
        vaultUnlocked: vault.unlocked,
        targetType: target.targetType,
        targetId: target.targetId,
        recordOwnerBuilderId: ownership.ownerBuilderId,
      });
      if (!check.allowed) {
        return NextResponse.json(
          {
            error: check.reason,
            locked: target.targetType === 'property_asset' && !vault.unlocked,
          },
          { status: check.status ?? 403 }
        );
      }
      const threads = await listDecisionChatThreads({
        builderId: auth.dbUserId,
        actorId: auth.actorId,
        targetType: target.targetType,
        targetId: target.targetId,
      });
      return NextResponse.json(
        { threads },
        { headers: { 'Cache-Control': 'no-store, private' } }
      );
    }

    const allThreads = await listDecisionChatThreads({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
    });
    const threads = vault.unlocked
      ? allThreads
      : allThreads.filter(
          (t) => t.targetType === 'portfolio' || t.targetType === 'project'
        );

    return NextResponse.json(
      { threads },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت فهرست گفت‌وگوها.');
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
    const check = authorizeAdviserScope({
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

    const rawTitle =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 120)
        : undefined;

    const thread = await createDecisionChatThread({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
      targetType: target.targetType,
      targetId: target.targetId,
      targetTitle: ownership.title,
      title: rawTitle,
    });

    return NextResponse.json({ thread }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, 'ایجاد گفت‌وگوی جدید انجام نشد.');
  }
}
