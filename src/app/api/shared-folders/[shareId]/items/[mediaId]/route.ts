import { NextRequest, NextResponse } from 'next/server';
import {
  deleteItemsInShare,
  updateItemInShare,
} from '../../../../../../db/sharedFoldersRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../../lib/serverAuth';
import { parseJalaliDate } from '../../../../../../utils/jalali';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ shareId: string; mediaId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const { shareId: rawShareId, mediaId: rawMediaId } = await context.params;
    const shareId = parsePositiveIntId(rawShareId);
    const mediaId = parsePositiveIntId(rawMediaId);
    if (!shareId || !mediaId) {
      return NextResponse.json(
        { error: 'شناسه اشتراک یا فایل نامعتبر است.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'بدنه درخواست نامعتبر است.' },
        { status: 400 }
      );
    }

    const updates: {
      name?: string;
      description?: string;
      dateJalali?: string;
      parentFolderId?: number | null;
      textContent?: string;
    } = {};

    if (body.name !== undefined) {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || name.length > 140) {
        return NextResponse.json(
          { error: 'نام فایل یا پوشه باید بین ۱ تا ۱۴۰ کاراکتر باشد.' },
          { status: 400 }
        );
      }
      updates.name = name;
    }

    if (body.description !== undefined) {
      updates.description =
        typeof body.description === 'string'
          ? body.description.trim().slice(0, 1000)
          : '';
    }

    if (body.dateJalali !== undefined) {
      const check = parseJalaliDate(
        typeof body.dateJalali === 'string' ? body.dateJalali : ''
      );
      if (!check.valid || !check.normalized) {
        return NextResponse.json(
          { error: check.error ?? 'تاریخ واردشده معتبر نیست.' },
          { status: 400 }
        );
      }
      updates.dateJalali = check.normalized;
    }

    if (body.parentFolderId !== undefined) {
      if (body.parentFolderId === null || body.parentFolderId === '') {
        updates.parentFolderId = null;
      } else {
        const parsedParent = Number(body.parentFolderId);
        if (!Number.isInteger(parsedParent) || parsedParent <= 0) {
          return NextResponse.json(
            { error: 'پوشه مقصد نامعتبر است.' },
            { status: 400 }
          );
        }
        updates.parentFolderId = parsedParent;
      }
    }

    if (body.textContent !== undefined) {
      if (typeof body.textContent !== 'string') {
        return NextResponse.json(
          { error: 'محتوای متنی نامعتبر است.' },
          { status: 400 }
        );
      }
      updates.textContent = body.textContent;
    }

    const result = await updateItemInShare(auth, shareId, mediaId, updates);
    if (result.error || !result.item) {
      return NextResponse.json(
        { error: result.error || 'خطا در ویرایش اطلاعات.' },
        { status: result.status ?? 400 }
      );
    }

    return NextResponse.json({ item: result.item });
  } catch (error) {
    return handleRouteError(error, 'خطا در ویرایش آیتم اشتراکی.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ shareId: string; mediaId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const { shareId: rawShareId, mediaId: rawMediaId } = await context.params;
    const shareId = parsePositiveIntId(rawShareId);
    const mediaId = parsePositiveIntId(rawMediaId);
    if (!shareId || !mediaId) {
      return NextResponse.json(
        { error: 'شناسه اشتراک یا فایل نامعتبر است.' },
        { status: 400 }
      );
    }

    const res = await deleteItemsInShare(auth, shareId, [mediaId]);
    if (res.error || !res.deletedIds) {
      return NextResponse.json(
        { error: res.error || 'خطا در حذف آیتم.' },
        { status: res.status ?? 400 }
      );
    }

    return NextResponse.json({ ok: true, deletedIds: res.deletedIds });
  } catch (error) {
    return handleRouteError(error, 'خطا در حذف آیتم اشتراکی.');
  }
}
