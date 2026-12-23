import { NextRequest, NextResponse } from 'next/server';
import {
  deleteProjectMaterialRequirement,
  updateProjectMaterialRequirement,
} from '../../../../../db/warehousingRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';
import type { MaterialRequirementStatus } from '../../../../../utils/warehousing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set<MaterialRequirementStatus>([
  'needed',
  'partially_allocated',
  'allocated',
  'ordered',
  'consumed',
  'cancelled',
]);

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ reqId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const { reqId: rawId } = await context.params;
    const requirementId = parsePositiveIntId(rawId);
    if (!requirementId) {
      return NextResponse.json({ error: 'شناسه ردیف نامعتبر است.' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'اطلاعات نامعتبر است.' }, { status: 400 });
    }

    const status =
      typeof body.status === 'string' && VALID_STATUSES.has(body.status as MaterialRequirementStatus)
        ? (body.status as MaterialRequirementStatus)
        : undefined;

    const materialId =
      body.materialId === undefined
        ? undefined
        : body.materialId === null || body.materialId === ''
          ? null
          : parsePositiveIntId(String(body.materialId));

    const result = await updateProjectMaterialRequirement({
      builderId: auth.dbUserId,
      requirementId,
      materialId,
      materialName:
        typeof body.materialName === 'string' ? body.materialName : undefined,
      category: typeof body.category === 'string' ? body.category : undefined,
      unit: typeof body.unit === 'string' ? body.unit : undefined,
      requiredQuantity:
        body.requiredQuantity !== undefined
          ? Number(body.requiredQuantity)
          : undefined,
      allocatedQuantity:
        body.allocatedQuantity !== undefined
          ? Number(body.allocatedQuantity)
          : undefined,
      processStepKey:
        body.processStepKey === undefined
          ? undefined
          : typeof body.processStepKey === 'string' && body.processStepKey.trim()
            ? body.processStepKey.trim()
            : null,
      processStepTitle:
        typeof body.processStepTitle === 'string'
          ? body.processStepTitle
          : undefined,
      neededByDateJalali:
        typeof body.neededByDateJalali === 'string'
          ? body.neededByDateJalali
          : undefined,
      alarmLeadDays:
        body.alarmLeadDays !== undefined && body.alarmLeadDays !== ''
          ? Number(body.alarmLeadDays)
          : undefined,
      status,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ ok: true, item: result.item });
  } catch (error) {
    return handleRouteError(error, 'ویرایش نیاز یا تخصیص مصالح انجام نشد.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ reqId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const { reqId: rawId } = await context.params;
    const requirementId = parsePositiveIntId(rawId);
    if (!requirementId) {
      return NextResponse.json({ error: 'شناسه ردیف نامعتبر است.' }, { status: 400 });
    }

    const result = await deleteProjectMaterialRequirement({
      builderId: auth.dbUserId,
      requirementId,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error, 'حذف ردیف نیاز مصالح انجام نشد.');
  }
}
