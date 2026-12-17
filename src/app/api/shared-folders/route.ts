import { NextRequest, NextResponse } from 'next/server';
import {
  listSharedFoldersForActor,
  upsertFolderShare,
} from '../../../db/sharedFoldersRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const data = await listSharedFoldersForActor(auth);
    return NextResponse.json(data);
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت لیست پوشه‌های اشتراکی.');
  }
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'بدنهٔ درخواست نامعتبر است.' },
        { status: 400 }
      );
    }

    const projectId = parsePositiveIntId(String(body.projectId ?? ''));
    const folderId = parsePositiveIntId(String(body.folderId ?? ''));
    if (!projectId || !folderId) {
      return NextResponse.json(
        { error: 'شناسه پروژه یا پوشه نامعتبر است.' },
        { status: 400 }
      );
    }

    const res = await upsertFolderShare(auth, {
      projectId,
      folderId,
      recipients: body.recipients,
    });

    if (res.error || !res.share) {
      return NextResponse.json(
        { error: res.error || 'خطا در ثبت اشتراک‌گذاری.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ share: res.share }, { status: 201 });
  } catch (error) {
    return handleRouteError(error, 'خطا در اشتراک‌گذاری پوشه.');
  }
}
