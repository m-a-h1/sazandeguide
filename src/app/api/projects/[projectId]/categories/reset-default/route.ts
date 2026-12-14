import { NextRequest, NextResponse } from 'next/server';
import { resetProjectCategoriesToDefault } from '../../../../../../db/projectsRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['categories'],
  });
  if (response || !auth) return response!;

  try {
    const { projectId: rawProjectId } = await context.params;
    const projectId = parsePositiveIntId(rawProjectId);
    if (!projectId) {
      return NextResponse.json(
        { error: 'شناسهٔ پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    const result = await resetProjectCategoriesToDefault(auth.dbUserId, projectId);
    if (!result) {
      return NextResponse.json({ error: 'پروژه یافت نشد.' }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error, 'خطا در بازنشانی دسته‌بندی پیش‌فرض.');
  }
}
