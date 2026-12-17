import { NextRequest, NextResponse } from 'next/server';
import {
  deleteProjectMediaItems,
  updateProjectMediaItem,
} from '../../../../../../db/projectMediaRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../../lib/serverAuth';
import { parseJalaliDate } from '../../../../../../utils/jalali';
import { buildActorKey } from '../../../../../../utils/sharedFolders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; mediaId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media'],
  });
  if (response || !auth) return response!;

  try {
    const { projectId: rawProjectId, mediaId: rawMediaId } = await context.params;
    const projectId = parsePositiveIntId(rawProjectId);
    const mediaId = parsePositiveIntId(rawMediaId);
    if (!projectId || !mediaId) {
      return NextResponse.json({ error: 'شناسهٔ پروژه یا فایل نامعتبر است.' }, { status: 400 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'بدنهٔ درخواست نامعتبر است.' }, { status: 400 });
    }

    const updates: {
      name?: string;
      description?: string;
      dateJalali?: string;
      parentFolderId?: number | null;
      textContent?: string;
      builderName?: string;
      actorName?: string;
      actorKey?: string;
    } = {
      builderName: auth.displayName || auth.username,
      actorName: auth.displayName || auth.username,
      actorKey: buildActorKey(auth.actorType, auth.actorId),
    };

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
          return NextResponse.json({ error: 'پوشهٔ مقصد نامعتبر است.' }, { status: 400 });
        }
        updates.parentFolderId = parsedParent;
      }
    }

    if (body.textContent !== undefined) {
      if (typeof body.textContent !== 'string') {
        return NextResponse.json({ error: 'محتوای متنی نامعتبر است.' }, { status: 400 });
      }
      updates.textContent = body.textContent;
    }

    const result = await updateProjectMediaItem(
      auth.dbUserId,
      projectId,
      mediaId,
      updates
    );
    if (!result) {
      return NextResponse.json({ error: 'فایل یا پوشه یافت نشد.' }, { status: 404 });
    }
    if (result.error || !result.item) {
      return NextResponse.json(
        { error: result.error || 'خطا در ویرایش اطلاعات.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ item: result.item });
  } catch (error) {
    return handleRouteError(error, 'خطا در ویرایش مشخصات فایل.');
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; mediaId: string }> }
) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media'],
  });
  if (response || !auth) return response!;

  try {
    const { projectId: rawProjectId, mediaId: rawMediaId } = await context.params;
    const projectId = parsePositiveIntId(rawProjectId);
    const mediaId = parsePositiveIntId(rawMediaId);
    if (!projectId || !mediaId) {
      return NextResponse.json({ error: 'شناسهٔ پروژه یا فایل نامعتبر است.' }, { status: 400 });
    }

    const res = await deleteProjectMediaItems(auth.dbUserId, projectId, [mediaId], {
      actorName: auth.displayName || auth.username,
      actorKey: buildActorKey(auth.actorType, auth.actorId),
    });
    if (!res) {
      return NextResponse.json({ error: 'پروژه یافت نشد.' }, { status: 404 });
    }
    if (res.deletedIds.length === 0) {
      return NextResponse.json({ error: 'فایل یا پوشه یافت نشد.' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, deletedIds: res.deletedIds });
  } catch (error) {
    return handleRouteError(error, 'خطا در حذف فایل یا پوشه.');
  }
}
