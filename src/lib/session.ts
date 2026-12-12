import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import type { ActorType, AppSection } from '../types/app';
import { ALL_BUILDER_SECTIONS, sanitizeAllowedSections } from '../utils/rbac';

export const SESSION_COOKIE_NAME = 'saas_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

export type SessionRole = 'superadmin' | 'builder';

export interface SessionUser {
  role: SessionRole;
  userId: number;
  username: string;
  displayName: string;
  actorType?: ActorType;
  actorId?: number;
  isWorkspaceAdmin?: boolean;
  jobTitle?: string;
  allowedSections?: AppSection[];
}

export interface VerifiedSessionMeta {
  user: SessionUser;
  exp: number;
  jti?: string;
}

interface SessionPayload extends SessionUser {
  exp: number;
  jti?: string;
}

declare global {
  var __saasSessionSecret: string | undefined;
}

function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit && explicit !== 'MY_SESSION_SECRET') {
    return explicit;
  }
  if (!globalThis.__saasSessionSecret) {
    const envSeed = [
      process.env.SUPERADMIN_PASSWORD,
      process.env.MONGODB_URI,
    ]
      .filter((v) => Boolean(v && v.trim()))
      .join('|');
    globalThis.__saasSessionSecret = envSeed
      ? crypto
          .createHash('sha256')
          .update(`saas-session-key:${envSeed}`)
          .digest('hex')
      : crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__saasSessionSecret;
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
}

export function createSessionToken(user: SessionUser): string {
  const payload: SessionPayload = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    jti: crypto.randomUUID(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = signPayload(encoded);
  return `${encoded}.${sig}`;
}

export function verifySessionTokenWithMeta(
  token: string | undefined | null
): VerifiedSessionMeta | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = signPayload(encoded);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;

    if (
      !parsed ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    if (parsed.role !== 'superadmin' && parsed.role !== 'builder') {
      return null;
    }

    if (
      typeof parsed.username !== 'string' ||
      typeof parsed.displayName !== 'string' ||
      typeof parsed.userId !== 'number'
    ) {
      return null;
    }

    const actorType: ActorType | undefined =
      parsed.actorType === 'superadmin' ||
      parsed.actorType === 'builder_admin' ||
      parsed.actorType === 'team_user'
        ? parsed.actorType
        : undefined;

    const result: SessionUser = {
      role: parsed.role,
      userId: parsed.userId,
      username: parsed.username,
      displayName: parsed.displayName,
    };

    if (actorType) result.actorType = actorType;
    if (typeof parsed.actorId === 'number' && Number.isInteger(parsed.actorId)) {
      result.actorId = parsed.actorId;
    }
    if (typeof parsed.isWorkspaceAdmin === 'boolean') {
      result.isWorkspaceAdmin = parsed.isWorkspaceAdmin;
    }
    if (typeof parsed.jobTitle === 'string') {
      result.jobTitle = parsed.jobTitle;
    }
    if (Array.isArray(parsed.allowedSections)) {
      result.allowedSections =
        result.isWorkspaceAdmin === true
          ? [...ALL_BUILDER_SECTIONS]
          : sanitizeAllowedSections(parsed.allowedSections, {
              allowAdminSections: false,
            });
    }

    const jti =
      typeof parsed.jti === 'string' && parsed.jti.trim()
        ? parsed.jti.trim()
        : undefined;

    return {
      user: result,
      exp: parsed.exp,
      jti,
    };
  } catch {
    return null;
  }
}

export function verifySessionToken(
  token: string | undefined | null
): SessionUser | null {
  return verifySessionTokenWithMeta(token)?.user ?? null;
}

export function getSessionRevocationKey(
  token: string | undefined | null
): { key: string; exp: number } | null {
  if (!token) return null;
  const meta = verifySessionTokenWithMeta(token);
  if (!meta) return null;
  const key = meta.jti
    ? `jti:${meta.jti}`
    : `sha256:${crypto.createHash('sha256').update(token).digest('hex')}`;
  return { key, exp: meta.exp };
}

export function extractBearerToken(
  authHeader: string | null | undefined
): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token ? token : null;
}

export function isHttpsRequest(request: NextRequest): boolean {
  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;

  const forwarded = request.headers.get('forwarded');
  if (forwarded && /proto\s*=\s*https\b/i.test(forwarded)) {
    return true;
  }

  if (request.nextUrl.protocol.replace(':', '').toLowerCase() === 'https') {
    return true;
  }

  const origin = request.headers.get('origin');
  if (origin && origin.toLowerCase().startsWith('https://')) {
    return true;
  }

  const referer = request.headers.get('referer');
  if (referer && referer.toLowerCase().startsWith('https://')) {
    return true;
  }

  return false;
}

export function getSessionCookieOptions(request: NextRequest, maxAge?: number) {
  const isHttps = isHttpsRequest(request);

  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    secure: isHttps,
    partitioned: isHttps,
    path: '/',
    maxAge: maxAge ?? SESSION_TTL_SECONDS,
  };
}

export function buildClearSessionCookieHeaders(
  cookieName: string = SESSION_COOKIE_NAME
): string[] {
  const base = `${cookieName}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly`;
  return [
    `${base}; SameSite=Lax`,
    `${base}; SameSite=Lax; Secure`,
    `${base}; SameSite=None; Secure`,
    `${base}; SameSite=None; Secure; Partitioned`,
  ];
}

export function clearSessionCookies(response: NextResponse): void {
  for (const header of buildClearSessionCookieHeaders(SESSION_COOKIE_NAME)) {
    response.headers.append('Set-Cookie', header);
  }
}
