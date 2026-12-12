import { NextRequest, NextResponse } from 'next/server';
import { getActiveActorAuthContext } from '../../../../db/teamRepo';
import { DatabaseConfigError } from '../../../../lib/mongodb';
import { getSessionFromRequest } from '../../../../lib/serverAuth';
import {
  clearSessionCookies,
  createSessionToken,
  extractBearerToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  type SessionUser,
} from '../../../../lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
};

function didSessionClaimsChange(prev: SessionUser, next: SessionUser): boolean {
  if (
    prev.userId !== next.userId ||
    prev.username !== next.username ||
    prev.displayName !== next.displayName ||
    prev.actorType !== next.actorType ||
    prev.actorId !== next.actorId ||
    prev.isWorkspaceAdmin !== next.isWorkspaceAdmin ||
    prev.jobTitle !== next.jobTitle
  ) {
    return true;
  }
  const prevSections = prev.allowedSections ?? [];
  const nextSections = next.allowedSections ?? [];
  if (prevSections.length !== nextSections.length) return true;
  return prevSections.some((sec, i) => sec !== nextSections[i]);
}

export async function GET(request: NextRequest) {
  const hasCookie = request.cookies.getAll(SESSION_COOKIE_NAME).length > 0;
  const session = await getSessionFromRequest(request);
  if (!session) {
    const res = NextResponse.json({ user: null }, { headers: NO_STORE_HEADERS });
    if (hasCookie) {
      clearSessionCookies(res);
    }
    return res;
  }

  if (session.role === 'superadmin') {
    return NextResponse.json({ user: session }, { headers: NO_STORE_HEADERS });
  }

  try {
    const actor = await getActiveActorAuthContext(session);
    if (!actor) {
      const res = NextResponse.json({ user: null }, { headers: NO_STORE_HEADERS });
      if (hasCookie) {
        clearSessionCookies(res);
      }
      return res;
    }

    const refreshedUser: SessionUser = {
      role: 'builder',
      userId: actor.dbUserId,
      username: actor.username,
      displayName: actor.displayName,
      actorType: actor.actorType,
      actorId: actor.actorId,
      isWorkspaceAdmin: actor.isWorkspaceAdmin,
      jobTitle: actor.jobTitle,
      allowedSections: actor.allowedSections,
    };

    if (didSessionClaimsChange(session, refreshedUser)) {
      const refreshedToken = createSessionToken(refreshedUser);
      const res = NextResponse.json(
        {
          user: refreshedUser,
          token: refreshedToken,
        },
        { headers: NO_STORE_HEADERS }
      );
      if (hasCookie && !extractBearerToken(request.headers.get('authorization'))) {
        res.cookies.set({
          ...getSessionCookieOptions(request),
          value: refreshedToken,
        });
      }
      return res;
    }

    return NextResponse.json(
      { user: refreshedUser },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (error instanceof DatabaseConfigError) {
      return NextResponse.json(
        { user: null, error: error.message },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json({ user: null }, { headers: NO_STORE_HEADERS });
  }
}
