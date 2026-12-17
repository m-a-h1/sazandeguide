import { NextRequest, NextResponse } from 'next/server';
import { getFileContentInShare } from '../../../../../../../db/sharedFoldersRepo';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../../../../lib/serverAuth';
import {
  isInlinePreviewAllowedForMime,
  sanitizeMediaFileName,
} from '../../../../../../../utils/projectMedia';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function buildContentDisposition(
  dispositionType: 'inline' | 'attachment',
  fileName: string,
  fallbackExt: string
): string {
  const safeName = sanitizeMediaFileName(
    fileName,
    `file.${fallbackExt || 'bin'}`
  );
  const asciiFallback =
    safeName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') ||
    `file.${fallbackExt || 'bin'}`;
  const encoded = encodeURIComponent(safeName);
  return `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export async function GET(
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
        { error: 'شناسه فایل اشتراکی نامعتبر است.' },
        { status: 400 }
      );
    }

    const loaded = await getFileContentInShare(auth, shareId, mediaId);
    if (!loaded) {
      return NextResponse.json(
        { error: 'فایل درخواستی یافت نشد یا اجازه دسترسی ندارید.' },
        { status: 404 }
      );
    }

    const { item, buffer } = loaded;
    const totalLength = buffer.length;
    const mimeType =
      item.mimeType === 'text/plain'
        ? 'text/plain; charset=utf-8'
        : item.mimeType || 'application/octet-stream';

    const forceDownload = request.nextUrl.searchParams.get('download') === '1';
    const allowInline =
      !forceDownload &&
      isInlinePreviewAllowedForMime(item.mimeType, item.extension);
    const disposition = buildContentDisposition(
      allowInline ? 'inline' : 'attachment',
      item.fileName || `${item.name}.${item.extension || 'bin'}`,
      item.extension
    );

    const baseHeaders: Record<string, string> = {
      'Content-Type': mimeType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-cache, must-revalidate',
      'Content-Disposition': disposition,
      'Accept-Ranges': 'bytes',
    };

    const rangeHeader = request.headers.get('range');
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2]
          ? Math.min(Number(match[2]), totalLength - 1)
          : totalLength - 1;
        if (
          Number.isInteger(start) &&
          Number.isInteger(end) &&
          start >= 0 &&
          start <= end &&
          end < totalLength
        ) {
          const chunk = buffer.subarray(start, end + 1);
          return new NextResponse(new Uint8Array(chunk), {
            status: 206,
            headers: {
              ...baseHeaders,
              'Content-Length': String(chunk.length),
              'Content-Range': `bytes ${start}-${end}/${totalLength}`,
            },
          });
        }
      }
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': String(totalLength),
      },
    });
  } catch (error) {
    return handleRouteError(error, 'خطا در دریافت محتوای فایل اشتراکی.');
  }
}
