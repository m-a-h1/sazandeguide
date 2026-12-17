import { NextRequest, NextResponse } from 'next/server';
import {
  copyAndPasteMediaItems,
  type PasteSourceItemRequest,
} from '../../../../db/sharedFoldersRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'بدنه درخواست نامعتبر است.' },
        { status: 400 }
      );
    }

    const destKind = body.destKind === 'shared' ? 'shared' : 'project';
    if (
      destKind === 'project' &&
      !auth.isWorkspaceAdmin &&
      !auth.allowedSections.includes('media')
    ) {
      return NextResponse.json(
        { error: 'شما مجوز افزودن فایل به پوشه‌های پروژه را ندارید.' },
        { status: 403 }
      );
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items: PasteSourceItemRequest[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const sourceKind = r.sourceKind === 'shared' ? 'shared' : 'project';
      const sourceProjectId = Number(r.sourceProjectId);
      const itemId = Number(r.itemId);
      const sourceShareId =
        r.sourceShareId === null || r.sourceShareId === undefined
          ? null
          : Number(r.sourceShareId);
      if (
        !Number.isInteger(sourceProjectId) ||
        sourceProjectId <= 0 ||
        !Number.isInteger(itemId) ||
        itemId <= 0
      ) {
        continue;
      }
      if (
        sourceKind === 'shared' &&
        (!sourceShareId || !Number.isInteger(sourceShareId) || sourceShareId <= 0)
      ) {
        continue;
      }
      items.push({
        sourceKind,
        sourceProjectId,
        sourceShareId,
        itemId,
      });
    }

    const destProjectId =
      body.destProjectId === null || body.destProjectId === undefined
        ? null
        : Number(body.destProjectId);
    const destShareId =
      body.destShareId === null || body.destShareId === undefined
        ? null
        : Number(body.destShareId);
    const destParentFolderId =
      body.destParentFolderId === null || body.destParentFolderId === undefined
        ? null
        : Number(body.destParentFolderId);

    const res = await copyAndPasteMediaItems(auth, {
      items,
      destKind,
      destProjectId:
        destProjectId && Number.isInteger(destProjectId) && destProjectId > 0
          ? destProjectId
          : null,
      destShareId:
        destShareId && Number.isInteger(destShareId) && destShareId > 0
          ? destShareId
          : null,
      destParentFolderId:
        destParentFolderId &&
        Number.isInteger(destParentFolderId) &&
        destParentFolderId > 0
          ? destParentFolderId
          : null,
    });

    if (res.error || !res.createdItems) {
      return NextResponse.json(
        { error: res.error || 'خطا در چسباندن فایل‌ها.' },
        { status: res.status ?? 400 }
      );
    }

    return NextResponse.json(
      { createdItems: res.createdItems },
      { status: 201 }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در کپی و چسباندن فایل‌ها.');
  }
}
