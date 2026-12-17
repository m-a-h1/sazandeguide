import { NextRequest, NextResponse } from 'next/server';
import { lookupShareUserByUsername } from '../../../../db/sharedFoldersRepo';
import { handleRouteError, requireAuth } from '../../../../lib/serverAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { auth, response } = await requireAuth(request, {
    anyOfSections: ['media', 'shared_folders'],
  });
  if (response || !auth) return response!;

  try {
    const username = request.nextUrl.searchParams.get('username') ?? '';
    const clean = username.trim();
    if (clean.length < 2 || clean.length > 64) {
      return NextResponse.json(
        { error: 'نام کاربری واردشده معتبر نیست.' },
        { status: 400 }
      );
    }

    const user = await lookupShareUserByUsername(auth, clean);
    if (!user) {
      return NextResponse.json(
        { error: 'کاربر فعالی با این نام کاربری یافت نشد.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ user });
  } catch (error) {
    return handleRouteError(error, 'خطا در جستجوی کاربر.');
  }
}
