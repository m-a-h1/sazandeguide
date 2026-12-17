import { NextRequest, NextResponse } from 'next/server';
import {
  getSharedFolderContents,
  revokeFolderShare,
} from '../../../../db/sharedFoldersRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ shareId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const { shareId: rawShareId } = await context.params;
    const shareId = parsePositiveIntId(rawShareId);
    if (!shareId) {
      return NextResponse.json(
        { error: 'شناسه اشتراک نامعتبر است.' },
        { status: 400 }
      );
    }

    const data = await getSharedFolderContents(auth, shareId);
    if (!data) {
      return NextResponse.json(
        { error: 'این پوشه اشتراکی در دسترس نیست یا اشتراک آن لغو شده است.' },
        { status: 404 }
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت محتوای پوشه اشتراکی.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ shareId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const { shareId: rawShareId } = await context.params;
    const shareId = parsePositiveIntId(rawShareId);
    if (!shareId) {
      return NextResponse.json(
        { error: 'شناسه اشتراک نامعتبر است.' },
        { status: 400 }
      );
    }

    const res = await revokeFolderShare(auth, shareId);
    if (!res.ok) {
      return NextResponse.json(
        { error: res.error || 'امکان لغو اشتراک وجود ندارد.' },
        { status: res.error?.includes('مالک') ? 403 : 404 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error, 'خطا در لغو اشتراک پوشه.');
  }
}
