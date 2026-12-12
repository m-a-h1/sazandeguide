import { NextRequest, NextResponse } from 'next/server';
import { revokeSessionToken } from '../../../../db/revokedSessionsRepo';
import {
  clearSessionCookies,
  extractBearerToken,
  SESSION_COOKIE_NAME,
} from '../../../../lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const cookieTokens = request.cookies
    .getAll(SESSION_COOKIE_NAME)
    .map((cookie) => cookie.value);
  const bearerToken = extractBearerToken(request.headers.get('authorization'));
  const tokensToRevoke = Array.from(
    new Set(
      [...cookieTokens, bearerToken].filter(
        (t): t is string => typeof t === 'string' && t.trim().length > 0
      )
    )
  );

  await Promise.all(tokensToRevoke.map((token) => revokeSessionToken(token)));

  const res = NextResponse.json(
    { ok: true },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      },
    }
  );
  clearSessionCookies(res);
  return res;
}
