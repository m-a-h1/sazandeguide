import { NextRequest, NextResponse } from 'next/server';
import {
  resolveActiveSessionFromTokens,
  verifyActiveSessionToken,
} from '../db/revokedSessionsRepo';
import { getActiveActorAuthContext } from '../db/teamRepo';
import type { ActorType, AppSection } from '../types/app';
import { hasAnySectionAccess } from '../utils/rbac';
import { DatabaseConfigError } from './mongodb';
import {
  extractBearerToken,
  SESSION_COOKIE_NAME,
  type SessionUser,
} from './session';

export interface VerifiedAuthContext {
  role: 'builder';
  actorType: ActorType;
  actorId: number;
  username: string;
  displayName: string;
  jobTitle: string;
  dbUserId: number;
  isWorkspaceAdmin: boolean;
  allowedSections: AppSection[];
}

export interface RequireAuthOptions {
  requireAdmin?: boolean;
  anyOfSections?: AppSection[];
}

export interface RequireAuthResult {
  auth: VerifiedAuthContext | null;
  response: NextResponse | null;
}

export interface RequireSuperAdminResult {
  admin: SessionUser | null;
  response: NextResponse | null;
}

export async function getSessionFromRequest(
  request: NextRequest
): Promise<SessionUser | null> {
  const authHeader = request.headers.get('authorization');
  if (authHeader) {
    const bearer = extractBearerToken(authHeader);
    return verifyActiveSessionToken(bearer);
  }
  const cookieTokens = request.cookies
    .getAll(SESSION_COOKIE_NAME)
    .map((cookie) => cookie.value);
  const resolved = await resolveActiveSessionFromTokens(cookieTokens);
  return resolved?.user ?? null;
}

function isSameOriginCookieMutation(request: NextRequest): boolean {
  if (
    request.method === 'GET' ||
    request.method === 'HEAD' ||
    request.method === 'OPTIONS'
  ) {
    return true;
  }
  if (extractBearerToken(request.headers.get('authorization'))) {
    return true;
  }
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const rawHost =
    request.headers.get('x-forwarded-host') || request.headers.get('host');
  const host = rawHost?.split(',')[0]?.trim().toLowerCase();
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

export async function requireAuth(
  request: NextRequest,
  options?: RequireAuthOptions
): Promise<RequireAuthResult> {
  if (!isSameOriginCookieMutation(request)) {
    return {
      auth: null,
      response: NextResponse.json(
        { error: 'درخواست نامعتبر است.' },
        { status: 403 }
      ),
    };
  }

  const session = await getSessionFromRequest(request);
  if (!session) {
    return {
      auth: null,
      response: NextResponse.json(
        { error: 'احراز هویت انجام نشده است. لطفاً ابتدا وارد حساب کاربری شوید.' },
        { status: 401 }
      ),
    };
  }

  if (session.role !== 'builder') {
    return {
      auth: null,
      response: NextResponse.json(
        { error: 'این بخش فقط مخصوص حساب‌های سازندگان است.' },
        { status: 401 }
      ),
    };
  }

  try {
    const actor = await getActiveActorAuthContext(session);
    if (!actor) {
      return {
        auth: null,
        response: NextResponse.json(
          { error: 'حساب کاربری شما غیرفعال شده یا در دسترس نیست.' },
          { status: 401 }
        ),
      };
    }

    if (options?.requireAdmin && !actor.isWorkspaceAdmin) {
      return {
        auth: null,
        response: NextResponse.json(
          { error: 'این بخش فقط مخصوص مدیر اصلی مجموعه است.' },
          { status: 403 }
        ),
      };
    }

    if (
      options?.anyOfSections &&
      options.anyOfSections.length > 0 &&
      !actor.isWorkspaceAdmin &&
      !hasAnySectionAccess(actor.allowedSections, options.anyOfSections)
    ) {
      return {
        auth: null,
        response: NextResponse.json(
          { error: 'شما مجوز دسترسی به این بخش را ندارید.' },
          { status: 403 }
        ),
      };
    }

    return {
      auth: actor,
      response: null,
    };
  } catch (error) {
    if (error instanceof DatabaseConfigError) {
      return {
        auth: null,
        response: NextResponse.json({ error: error.message }, { status: 500 }),
      };
    }
    const message =
      error instanceof Error ? error.message : 'خطا در اتصال به پایگاه داده.';
    return {
      auth: null,
      response: NextResponse.json({ error: message }, { status: 500 }),
    };
  }
}

export async function requireSuperAdmin(
  request: NextRequest
): Promise<RequireSuperAdminResult> {
  if (!isSameOriginCookieMutation(request)) {
    return {
      admin: null,
      response: NextResponse.json(
        { error: 'درخواست نامعتبر است.' },
        { status: 403 }
      ),
    };
  }

  const session = await getSessionFromRequest(request);
  if (!session) {
    return {
      admin: null,
      response: NextResponse.json(
        { error: 'احراز هویت انجام نشده است. لطفاً ابتدا وارد شوید.' },
        { status: 401 }
      ),
    };
  }

  if (session.role !== 'superadmin') {
    return {
      admin: null,
      response: NextResponse.json(
        { error: 'دسترسی غیرمجاز؛ این عملیات فقط برای مدیر کل مجاز است.' },
        { status: 401 }
      ),
    };
  }

  return { admin: session, response: null };
}

export async function requireAnySession(
  request: NextRequest
): Promise<{ session: SessionUser | null; response: NextResponse | null }> {
  if (!isSameOriginCookieMutation(request)) {
    return {
      session: null,
      response: NextResponse.json(
        { error: 'درخواست نامعتبر است.' },
        { status: 403 }
      ),
    };
  }

  const session = await getSessionFromRequest(request);
  if (!session) {
    return {
      session: null,
      response: NextResponse.json(
        { error: 'احراز هویت انجام نشده است.' },
        { status: 401 }
      ),
    };
  }
  return { session, response: null };
}

export function handleRouteError(error: unknown, fallbackMessage: string) {
  if (error instanceof DatabaseConfigError) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const message = error instanceof Error ? error.message : fallbackMessage;
  return NextResponse.json({ error: message }, { status: 500 });
}

export function parsePositiveIntId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}
