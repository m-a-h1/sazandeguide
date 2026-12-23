import { NextRequest, NextResponse } from 'next/server';
import { createProjectMaterialRequirement } from '../../../../db/warehousingRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import type { MaterialRequirementStatus } from '../../../../utils/warehousing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['warehousing'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'اطلاعات نامعتبر است.' }, { status: 400 });
    }

    const projectId = parsePositiveIntId(String(body.projectId ?? ''));
    if (!projectId) {
      return NextResponse.json(
        { error: 'انتخاب پروژه الزامی است.' },
        { status: 400 }
      );
    }

    const materialName =
      typeof body.materialName === 'string' ? body.materialName.trim() : '';
    if (materialName.length < 2 || materialName.length > 140) {
      return NextResponse.json(
        { error: 'نام مصالح باید بین ۲ تا ۱۴۰ کاراکتر باشد.' },
        { status: 400 }
      );
    }

    const requiredQuantity = Number(body.requiredQuantity);
    if (!Number.isFinite(requiredQuantity) || requiredQuantity <= 0) {
      return NextResponse.json(
        { error: 'مقدار نیاز باید عددی بزرگ‌تر از صفر باشد.' },
        { status: 400 }
      );
    }

    const materialId =
      body.materialId === null || body.materialId === undefined || body.materialId === ''
        ? null
        : parsePositiveIntId(String(body.materialId));

    const allocatedQuantity =
      body.allocatedQuantity !== undefined && body.allocatedQuantity !== ''
        ? Number(body.allocatedQuantity)
        : 0;

    const alarmLeadDays =
      body.alarmLeadDays !== undefined && body.alarmLeadDays !== ''
        ? Number(body.alarmLeadDays)
        : 5;

    const result = await createProjectMaterialRequirement({
      builderId: auth.dbUserId,
      projectId,
      materialId,
      materialName,
      category: typeof body.category === 'string' ? body.category : 'سایر مصالح',
      unit: typeof body.unit === 'string' ? body.unit : 'عدد',
      requiredQuantity,
      allocatedQuantity: Number.isFinite(allocatedQuantity) ? allocatedQuantity : 0,
      processStepKey:
        typeof body.processStepKey === 'string' && body.processStepKey.trim()
          ? body.processStepKey.trim()
          : null,
      processStepTitle:
        typeof body.processStepTitle === 'string' ? body.processStepTitle : '',
      neededByDateJalali:
        typeof body.neededByDateJalali === 'string' ? body.neededByDateJalali : '',
      alarmLeadDays: Number.isFinite(alarmLeadDays) ? alarmLeadDays : 5,
      status:
        typeof body.status === 'string'
          ? (body.status as MaterialRequirementStatus)
          : undefined,
      source: 'manual',
      notes: typeof body.notes === 'string' ? body.notes : '',
      createdByName: auth.displayName || auth.username,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ ok: true, item: result.item }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, 'ثبت نیاز مصالح پروژه انجام نشد.');
  }
}
