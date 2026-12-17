import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import {
  createFolderInShare,
  createMediaFileInShare,
  deleteItemsInShare,
} from '../../../../../db/sharedFoldersRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../lib/serverAuth';
import {
  MAX_PROJECT_MEDIA_BYTES,
  sanitizeMediaFileName,
  stripFileExtension,
  validateAndClassifyUploadFile,
  validateMediaMetadataInput,
} from '../../../../../utils/projectMedia';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function parseTargetFolderId(raw: unknown): number | null | 'invalid' {
  if (raw === null || raw === undefined || raw === '' || raw === 'null') {
    return null;
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return 'invalid';
  return num;
}

export async function POST(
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

    const contentType = (request.headers.get('content-type') || '').toLowerCase();

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: 'فایلی برای بارگذاری ارسال نشده است.' },
          { status: 400 }
        );
      }
      if (file.size <= 0 || file.size > MAX_PROJECT_MEDIA_BYTES) {
        return NextResponse.json(
          { error: 'حجم فایل باید بین ۱ بایت تا ۱۲ مگابایت باشد.' },
          { status: 400 }
        );
      }

      const targetFolderId = parseTargetFolderId(formData.get('parentFolderId'));
      if (targetFolderId === 'invalid') {
        return NextResponse.json(
          { error: 'شناسه پوشه مقصد نامعتبر است.' },
          { status: 400 }
        );
      }

      const bytes = Buffer.from(await file.arrayBuffer());
      const classification = validateAndClassifyUploadFile({
        fileName: file.name || 'file',
        mimeType: file.type,
        bytes,
      });
      if (
        !classification.valid ||
        !classification.rule ||
        !classification.safeFileName
      ) {
        return NextResponse.json(
          { error: classification.error || 'فرمت فایل مجاز نیست.' },
          { status: 400 }
        );
      }

      const metaCheck = validateMediaMetadataInput({
        name: formData.get('name'),
        description: formData.get('description'),
        dateJalali: formData.get('dateJalali'),
        defaultName: stripFileExtension(classification.safeFileName),
      });
      if (!metaCheck.valid || !metaCheck.data) {
        return NextResponse.json(
          { error: metaCheck.error || 'مشخصات فایل نامعتبر است.' },
          { status: 400 }
        );
      }

      const result = await createMediaFileInShare(auth, shareId, {
        targetFolderId,
        name: metaCheck.data.name,
        description: metaCheck.data.description,
        dateJalali: metaCheck.data.dateJalali,
        fileName: classification.safeFileName,
        mimeType: classification.rule.mimeType,
        extension: classification.rule.extension,
        fileCategory: classification.rule.fileCategory,
        buffer: bytes,
      });

      if (result.error || !result.item) {
        return NextResponse.json(
          { error: result.error || 'خطا در ذخیره فایل.' },
          { status: result.status ?? 400 }
        );
      }

      return NextResponse.json({ item: result.item }, { status: 201 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { error: 'بدنه درخواست نامعتبر است.' },
        { status: 400 }
      );
    }

    const action = typeof body.action === 'string' ? body.action : 'folder';

    if (action === 'bulk_delete') {
      const ids = Array.isArray(body.ids)
        ? body.ids
            .map((v: unknown) => Number(v))
            .filter((n: number) => Number.isInteger(n) && n > 0)
        : [];
      if (ids.length === 0) {
        return NextResponse.json(
          { error: 'آیتمی برای حذف انتخاب نشده است.' },
          { status: 400 }
        );
      }
      const deleted = await deleteItemsInShare(auth, shareId, ids);
      if (deleted.error || !deleted.deletedIds) {
        return NextResponse.json(
          { error: deleted.error || 'خطا در حذف آیتم‌ها.' },
          { status: deleted.status ?? 400 }
        );
      }
      return NextResponse.json({ ok: true, deletedIds: deleted.deletedIds });
    }

    const targetFolderId = parseTargetFolderId(body.parentFolderId);
    if (targetFolderId === 'invalid') {
      return NextResponse.json(
        { error: 'شناسه پوشه مقصد نامعتبر است.' },
        { status: 400 }
      );
    }

    const metaCheck = validateMediaMetadataInput({
      name: body.name,
      description: body.description,
      dateJalali: body.dateJalali,
    });
    if (!metaCheck.valid || !metaCheck.data) {
      return NextResponse.json(
        { error: metaCheck.error || 'نام یا تاریخ نامعتبر است.' },
        { status: 400 }
      );
    }

    if (action === 'folder') {
      const result = await createFolderInShare(auth, shareId, {
        targetFolderId,
        name: metaCheck.data.name,
        description: metaCheck.data.description,
        dateJalali: metaCheck.data.dateJalali,
      });
      if (result.error || !result.item) {
        return NextResponse.json(
          { error: result.error || 'خطا در ایجاد پوشه.' },
          { status: result.status ?? 400 }
        );
      }
      return NextResponse.json({ item: result.item }, { status: 201 });
    }

    if (action === 'create_text') {
      const rawContent = typeof body.content === 'string' ? body.content : '';
      const buffer = Buffer.from(rawContent, 'utf-8');
      if (buffer.length === 0) {
        return NextResponse.json(
          { error: 'محتوای فایل متنی نمی‌تواند خالی باشد.' },
          { status: 400 }
        );
      }
      if (buffer.length > MAX_PROJECT_MEDIA_BYTES) {
        return NextResponse.json(
          { error: 'حجم متن نباید بیشتر از ۱۲ مگابایت باشد.' },
          { status: 400 }
        );
      }
      const baseSlug = sanitizeMediaFileName(
        stripFileExtension(metaCheck.data.name),
        'note'
      );
      const result = await createMediaFileInShare(auth, shareId, {
        targetFolderId,
        name: metaCheck.data.name,
        description: metaCheck.data.description,
        dateJalali: metaCheck.data.dateJalali,
        fileName: `${baseSlug}.txt`,
        mimeType: 'text/plain',
        extension: 'txt',
        fileCategory: 'document',
        buffer,
      });
      if (result.error || !result.item) {
        return NextResponse.json(
          { error: result.error || 'خطا در ایجاد فایل.' },
          { status: result.status ?? 400 }
        );
      }
      return NextResponse.json({ item: result.item }, { status: 201 });
    }

    if (action === 'create_sheet') {
      const rawRows: unknown = body.rows;
      if (!Array.isArray(rawRows) || rawRows.length === 0) {
        return NextResponse.json(
          { error: 'حداقل یک ردیف داده برای فایل اکسل وارد کنید.' },
          { status: 400 }
        );
      }
      const aoa: string[][] = rawRows
        .slice(0, 500)
        .filter((r): r is unknown[] => Array.isArray(r))
        .map((r) => r.slice(0, 25).map((cell) => String(cell ?? '').trim()));

      if (aoa.length === 0 || aoa.every((r) => r.every((c) => c === ''))) {
        return NextResponse.json(
          { error: 'داده‌های جدول خالی است.' },
          { status: 400 }
        );
      }

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!views'] = [{ rightToLeft: true }];
      XLSX.utils.book_append_sheet(wb, ws, 'داده‌ها');
      const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      const baseSlug = sanitizeMediaFileName(
        stripFileExtension(metaCheck.data.name),
        'sheet'
      );
      const result = await createMediaFileInShare(auth, shareId, {
        targetFolderId,
        name: metaCheck.data.name,
        description: metaCheck.data.description,
        dateJalali: metaCheck.data.dateJalali,
        fileName: `${baseSlug}.xlsx`,
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: 'xlsx',
        fileCategory: 'spreadsheet',
        buffer: Buffer.from(out),
      });
      if (result.error || !result.item) {
        return NextResponse.json(
          { error: result.error || 'خطا در ایجاد فایل اکسل.' },
          { status: result.status ?? 400 }
        );
      }
      return NextResponse.json({ item: result.item }, { status: 201 });
    }

    return NextResponse.json(
      { error: 'عملیات درخواستی معتبر نیست.' },
      { status: 400 }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در ثبت فایل یا پوشه در اشتراک.');
  }
}
