import { NextRequest, NextResponse } from 'next/server';
import {
  bulkUpdateProjectSaleUnits,
  createProjectSaleUnit,
  deleteProjectSaleUnit,
  generateProjectUnitsFromSpecs,
  mapSalesRepoError,
  updateProjectSaleUnit,
} from '../../../../db/projectSalesRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات واحد ارسال نشده است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const projectId = parsePositiveIntId(String(obj.projectId ?? ''));
    if (!projectId) {
      return NextResponse.json(
        { error: 'شناسه پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    if (obj.action === 'generate_from_project') {
      const units = await generateProjectUnitsFromSpecs(
        auth.dbUserId,
        projectId,
        {
          customUnits: obj.customUnits,
          syncTotalShares: Boolean(obj.syncTotalShares),
        }
      );
      return NextResponse.json({ units }, { status: 201 });
    }

    const unit = await createProjectSaleUnit({
      builderId: auth.dbUserId,
      projectId,
      rawInput: obj,
    });
    return NextResponse.json({ unit }, { status: 201 });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'خطا در ایجاد واحد فروش.');
  }
}

export async function PUT(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات واحدها ارسال نشده است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const projectId = parsePositiveIntId(String(obj.projectId ?? ''));
    if (!projectId) {
      return NextResponse.json(
        { error: 'شناسه پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await bulkUpdateProjectSaleUnits({
      builderId: auth.dbUserId,
      projectId,
      rawUnits: obj.units,
      syncTotalShares: Boolean(obj.syncTotalShares),
    });
    return NextResponse.json(result);
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'خطا در ذخیره متراژ و مشخصات واحدها.');
  }
}

export async function PATCH(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات ویرایش واحد نامعتبر است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const projectId = parsePositiveIntId(String(obj.projectId ?? ''));
    const unitId = parsePositiveIntId(String(obj.unitId ?? ''));
    if (!projectId || !unitId) {
      return NextResponse.json(
        { error: 'شناسه پروژه یا واحد نامعتبر است.' },
        { status: 400 }
      );
    }

    const unit = await updateProjectSaleUnit({
      builderId: auth.dbUserId,
      projectId,
      unitId,
      rawInput: obj,
    });
    return NextResponse.json({ unit });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'خطا در ویرایش واحد.');
  }
}

export async function DELETE(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { error: 'اطلاعات حذف واحد نامعتبر است.' },
        { status: 400 }
      );
    }
    const obj = body as Record<string, unknown>;
    const projectId = parsePositiveIntId(String(obj.projectId ?? ''));
    const unitId = parsePositiveIntId(String(obj.unitId ?? ''));
    if (!projectId || !unitId) {
      return NextResponse.json(
        { error: 'شناسه پروژه یا واحد نامعتبر است.' },
        { status: 400 }
      );
    }

    await deleteProjectSaleUnit({
      builderId: auth.dbUserId,
      projectId,
      unitId,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'خطا در حذف واحد.');
  }
}
