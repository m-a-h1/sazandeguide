import { NextRequest, NextResponse } from 'next/server';
import { ProjectModel } from '../../../../models/Project';
import { PropertyAssetModel } from '../../../../models/PropertyAsset';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import { isPropertiesVaultUnlockedForRequest } from '../../../../lib/propertyDecisionTools';
import { connectToDatabase } from '../../../../lib/mongodb';
import { handleRouteError } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    await connectToDatabase();
    const vault = await isPropertiesVaultUnlockedForRequest(
      request,
      auth.dbUserId
    );
    const projects = await ProjectModel.find({ userId: auth.dbUserId })
      .sort({ id: 1 })
      .select({ id: 1, name: 1, status: 1, currency: 1, floors: 1, units: 1, usefulAreaSqm: 1, areaSqm: 1 })
      .lean();

    const assets = vault.unlocked
      ? await PropertyAssetModel.find({ builderId: auth.dbUserId })
          .sort({ id: -1 })
          .select({ id: 1, title: 1, type: 1, estimatedTotalValue: 1, areaSqm: 1 })
          .lean()
      : [];

    return NextResponse.json(
      {
        vaultConfigured: vault.configured,
        vaultUnlocked: vault.unlocked,
        projects,
        assets,
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت فهرست پروژه‌ها و املاک.');
  }
}
