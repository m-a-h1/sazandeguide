import { NextRequest, NextResponse } from 'next/server';
import {
  getOrCreateAiConfigDoc,
  sanitizeAiRuntimeConfig,
  updateAiConfigRecord,
} from '../../../../db/aiConfigRepo';
import { handleRouteError, requireSuperAdmin } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { admin, response } = await requireSuperAdmin(request);
  if (response || !admin) return response!;

  try {
    const runtimeConfig = await getOrCreateAiConfigDoc();
    return NextResponse.json(
      { config: sanitizeAiRuntimeConfig(runtimeConfig) },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت تنظیمات هوش مصنوعی.');
  }
}

export async function PATCH(request: NextRequest) {
  const { admin, response } = await requireSuperAdmin(request);
  if (response || !admin) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'بدنهٔ درخواست نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await updateAiConfigRecord(body, admin.username);
    if (result.error || !result.config) {
      return NextResponse.json(
        { error: result.error || 'ذخیرهٔ تنظیمات هوش مصنوعی انجام نشد.' },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { config: result.config },
      { headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در ذخیرهٔ تنظیمات هوش مصنوعی.');
  }
}
