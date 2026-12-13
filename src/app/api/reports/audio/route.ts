import { NextRequest, NextResponse } from 'next/server';
import { getDailyReportById } from '../../../../db/reportsRepo';
import { loadReportAudioBuffer } from '../../../../lib/reportAudio';
import {
  handleRouteError,
  parsePositiveIntId,
  requireAuth,
} from '../../../../lib/serverAuth';
import {
  getAudioExtensionForMime,
  sanitizeAudioMimeType,
} from '../../../../utils/dailyReport';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['reports', 'admin_reports'],
  });
  if (response || !auth) return response!;

  try {
    const reportIdParam = request.nextUrl.searchParams.get('reportId') ?? '';
    const reportId = parsePositiveIntId(reportIdParam);
    if (!reportId) {
      return NextResponse.json({ error: 'شناسه فایل صوتی معتبر نیست.' }, { status: 400 });
    }

    const report = await getDailyReportById(auth.dbUserId, reportId);
    if (!report || !report.hasAudio) {
      return NextResponse.json({ error: 'فایل صوتی یافت نشد.' }, { status: 404 });
    }

    const authorKey = `${auth.actorType === 'team_user' ? 'team_user' : 'builder_admin'}:${auth.actorId}`;
    if (!auth.isWorkspaceAdmin && report.authorKey !== authorKey) {
      return NextResponse.json(
        { error: 'شما مجوز شنیدن فایل صوتی این گزارش را ندارید.' },
        { status: 403 }
      );
    }

    const loaded = await loadReportAudioBuffer(report);
    if (!loaded) {
      return NextResponse.json({ error: 'فایل صوتی یافت نشد.' }, { status: 404 });
    }

    const buf = loaded.buffer;
    const totalLength = buf.length;
    const mimeType = report.audioMimeType || loaded.mimeType || 'audio/webm';
    const sanitizedMime = sanitizeAudioMimeType(mimeType);
    const ext = sanitizedMime ? getAudioExtensionForMime(sanitizedMime) : 'webm';
    const isDownload = request.nextUrl.searchParams.get('download') === '1';
    const dispositionHeaders: Record<string, string> = isDownload
      ? {
          'Content-Disposition': `attachment; filename="voice-report-${report.id}.${ext}"`,
        }
      : {};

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
          const chunk = buf.subarray(start, end + 1);
          return new NextResponse(new Uint8Array(chunk), {
            status: 206,
            headers: {
              'Content-Type': mimeType,
              'Content-Length': String(chunk.length),
              'Content-Range': `bytes ${start}-${end}/${totalLength}`,
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'private, max-age=300',
              ...dispositionHeaders,
            },
          });
        }
      }
    }

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(totalLength),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=300',
        ...dispositionHeaders,
      },
    });
  } catch (error) {
    return handleRouteError(error, 'خطا در پخش فایل صوتی گزارش.');
  }
}
