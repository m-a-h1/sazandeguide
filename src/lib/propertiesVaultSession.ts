import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { isHttpsRequest } from './session';

export const PROPERTIES_VAULT_COOKIE_NAME = 'properties_vault_session';
export const PROPERTIES_VAULT_HEADER_NAME = 'x-properties-token';
export const PROPERTIES_VAULT_TTL_SECONDS = 10 * 60; // 10 minutes

interface PropertiesVaultPayload {
  scope: 'properties_vault';
  builderId: number;
  pv: number;
  iat: number;
  exp: number;
  jti: string;
}

declare global {
  var __saasPropertiesVaultSecret: string | undefined;
}

function getVaultSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit && explicit !== 'MY_SESSION_SECRET') {
    return crypto
      .createHash('sha256')
      .update(`properties-vault-v1:${explicit}`)
      .digest('hex');
  }
  if (!globalThis.__saasPropertiesVaultSecret) {
    const envSeed = [
      process.env.SUPERADMIN_PASSWORD,
      process.env.MONGODB_URI,
    ]
      .filter((v) => Boolean(v && v.trim()))
      .join('|');
    globalThis.__saasPropertiesVaultSecret = envSeed
      ? crypto
          .createHash('sha256')
          .update(`properties-vault-v1:${envSeed}`)
          .digest('hex')
      : crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__saasPropertiesVaultSecret;
}

function signEncodedPayload(encoded: string): string {
  return crypto
    .createHmac('sha256', getVaultSecret())
    .update(encoded)
    .digest('base64url');
}

export function createPropertiesVaultToken(params: {
  builderId: number;
  passwordVersion: number;
  nowMs?: number;
}): { token: string; expiresAt: number } {
  const nowMs = params.nowMs ?? Date.now();
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + PROPERTIES_VAULT_TTL_SECONDS;

  const payload: PropertiesVaultPayload = {
    scope: 'properties_vault',
    builderId: params.builderId,
    pv: params.passwordVersion,
    iat,
    exp,
    jti: crypto.randomUUID(),
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = signEncodedPayload(encoded);

  return {
    token: `${encoded}.${sig}`,
    expiresAt: exp * 1000,
  };
}

export function verifyPropertiesVaultToken(params: {
  token: string | undefined | null;
  expectedBuilderId: number;
  expectedPasswordVersion: number;
  nowMs?: number;
}):
  | { valid: true; expiresAt: number }
  | {
      valid: false;
      reason: 'missing' | 'invalid' | 'expired' | 'revoked';
    } {
  const { token, expectedBuilderId, expectedPasswordVersion } = params;
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return { valid: false, reason: 'missing' };
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: 'invalid' };
  }
  const [encoded, sig] = parts;

  const expectedSig = signEncodedPayload(encoded);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return { valid: false, reason: 'invalid' };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as Partial<PropertiesVaultPayload>;

    if (
      !parsed ||
      parsed.scope !== 'properties_vault' ||
      typeof parsed.builderId !== 'number' ||
      typeof parsed.pv !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return { valid: false, reason: 'invalid' };
    }

    if (parsed.builderId !== expectedBuilderId) {
      return { valid: false, reason: 'invalid' };
    }

    const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
    if (nowSec >= parsed.exp) {
      return { valid: false, reason: 'expired' };
    }

    if (parsed.pv !== expectedPasswordVersion) {
      return { valid: false, reason: 'revoked' };
    }

    return { valid: true, expiresAt: parsed.exp * 1000 };
  } catch {
    return { valid: false, reason: 'invalid' };
  }
}

export function extractPropertiesVaultToken(
  request: NextRequest
): string | null {
  const headerToken = request.headers.get(PROPERTIES_VAULT_HEADER_NAME)?.trim();
  if (headerToken) return headerToken;
  const cookieToken = request.cookies
    .get(PROPERTIES_VAULT_COOKIE_NAME)
    ?.value?.trim();
  return cookieToken || null;
}

export function getPropertiesVaultCookieOptions(
  request: NextRequest,
  maxAge: number = PROPERTIES_VAULT_TTL_SECONDS
) {
  const isHttps = isHttpsRequest(request);
  return {
    name: PROPERTIES_VAULT_COOKIE_NAME,
    httpOnly: true,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    secure: isHttps,
    partitioned: isHttps,
    path: '/',
    maxAge,
  };
}

export function clearPropertiesVaultCookies(response: NextResponse): void {
  const base = `${PROPERTIES_VAULT_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly`;
  for (const header of [
    `${base}; SameSite=Lax`,
    `${base}; SameSite=Lax; Secure`,
    `${base}; SameSite=None; Secure`,
    `${base}; SameSite=None; Secure; Partitioned`,
  ]) {
    response.headers.append('Set-Cookie', header);
  }
}
