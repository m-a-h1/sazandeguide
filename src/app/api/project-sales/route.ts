import { NextRequest, NextResponse } from 'next/server';
import {
  getProjectSalesWorkspaceData,
  mapSalesRepoError,
  updateProjectSaleInterestSettings,
  upsertProjectSaleConfig,
} from '../../../db/projectSalesRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['project_sales'],
  });
  if (response || !auth) return response!;

  try {
    const data = await getProjectSalesWorkspaceData(auth.dbUserId);
    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      },
    });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت اطلاعات فروش پروژه‌ها.');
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
        { error: 'بدنه درخواست نامعتبر است.' },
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

    const result = await upsertProjectSaleConfig({
      builderId: auth.dbUserId,
      projectId,
      rawInput: obj,
      syncAvailableUnitsFromFloorPrices: Boolean(
        obj.syncAvailableUnitsFromFloorPrices
      ),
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
    return handleRouteError(error, 'خطا در ذخیره تنظیمات فروش پروژه.');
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
        { error: 'بدنه درخواست نامعتبر است.' },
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

    const rawInterest = Number(obj.interestPercent);
    if (!Number.isFinite(rawInterest) || rawInterest < 0 || rawInterest > 1000) {
      return NextResponse.json(
        { error: 'درصد سود مورد نظر باید عددی بین ۰ تا ۱۰۰۰ درصد باشد.' },
        { status: 400 }
      );
    }

    const followLatestVersion =
      typeof obj.followLatestVersion === 'boolean'
        ? obj.followLatestVersion
        : undefined;

    const config = await updateProjectSaleInterestSettings({
      builderId: auth.dbUserId,
      projectId,
      interestPercent: rawInterest,
      followLatestVersion,
    });

    return NextResponse.json({ config });
  } catch (error) {
    const mapped = mapSalesRepoError(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return handleRouteError(error, 'خطا در به‌روزرسانی درصد سود فروش پروژه.');
  }
}
