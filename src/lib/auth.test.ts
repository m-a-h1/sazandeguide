import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { hashPassword, safeCompareStrings, verifyPassword } from './password.ts';
import {
  buildClearSessionCookieHeaders,
  createSessionToken,
  extractBearerToken,
  getSessionCookieOptions,
  getSessionRevocationKey,
  isHttpsRequest,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  verifySessionToken,
  verifySessionTokenWithMeta,
} from './session.ts';

test('scrypt password hashing verifies valid passwords and rejects wrong passwords', async () => {
  const hash1 = await hashPassword('secret123');
  const hash2 = await hashPassword('secret123');

  assert.notEqual(hash1, hash2, 'Each hash uses a unique random salt');
  assert.equal(await verifyPassword('secret123', hash1), true);
  assert.equal(await verifyPassword('wrongpass', hash1), false);
  assert.equal(await verifyPassword('secret123', 'malformed'), false);
});

test('safeCompareStrings handles equal and different lengths safely', () => {
  assert.equal(safeCompareStrings('admin', 'admin'), true);
  assert.equal(safeCompareStrings('admin', 'admi'), false);
  assert.equal(safeCompareStrings('admin', 'admin123'), false);
});

test('HMAC session token uses 30-day TTL, unique jti, verifies, and rejects tampered tokens', () => {
  assert.equal(SESSION_TTL_SECONDS, 60 * 60 * 24 * 30);

  const before = Math.floor(Date.now() / 1000);
  const token1 = createSessionToken({
    role: 'builder',
    userId: 42,
    username: 'ali_builder',
    displayName: 'علی سازنده',
  });
  const token2 = createSessionToken({
    role: 'builder',
    userId: 42,
    username: 'ali_builder',
    displayName: 'علی سازنده',
  });

  assert.notEqual(token1, token2, 'Each issued token has a distinct jti');

  const [payloadPart, sigPart] = token1.split('.');
  const decodedPayload = JSON.parse(
    Buffer.from(payloadPart, 'base64url').toString('utf8')
  ) as { exp: number; jti?: string };

  assert.ok(decodedPayload.jti && decodedPayload.jti.length > 10);
  assert.ok(
    decodedPayload.exp >= before + SESSION_TTL_SECONDS - 2 &&
      decodedPayload.exp <= before + SESSION_TTL_SECONDS + 5,
    'Token expiration must be 30 days ahead'
  );

  const meta = verifySessionTokenWithMeta(token1);
  assert.ok(meta);
  assert.equal(meta.jti, decodedPayload.jti);

  const verified = verifySessionToken(token1);
  assert.ok(verified);
  assert.equal(verified.role, 'builder');
  assert.equal(verified.userId, 42);
  assert.equal(verified.username, 'ali_builder');

  const revKey = getSessionRevocationKey(token1);
  assert.ok(revKey);
  assert.equal(revKey.key, `jti:${decodedPayload.jti}`);

  const revKey2 = getSessionRevocationKey(token2);
  assert.ok(revKey2);
  assert.notEqual(revKey.key, revKey2.key);

  const tamperedPayload = Buffer.from(
    JSON.stringify({
      role: 'superadmin',
      userId: 0,
      username: 'hacker',
      displayName: 'hack',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
    'utf8'
  ).toString('base64url');

  assert.equal(verifySessionToken(`${tamperedPayload}.${sigPart}`), null);
  assert.equal(verifySessionToken(`${payloadPart}.invalidsig`), null);
  assert.equal(getSessionRevocationKey(`${payloadPart}.invalidsig`), null);
});

test('extractBearerToken extracts bearer tokens case-insensitively', () => {
  assert.equal(extractBearerToken('Bearer abc.def'), 'abc.def');
  assert.equal(extractBearerToken('bearer   token_123  '), 'token_123');
  assert.equal(extractBearerToken('Basic abc'), null);
  assert.equal(extractBearerToken('Bearer   '), null);
  assert.equal(extractBearerToken(null), null);
});

test('getSessionCookieOptions sets Secure, SameSite=None, and Partitioned for HTTPS proxies', () => {
  const makeReq = (headers: Record<string, string>, protocol = 'http:') =>
    ({
      headers: new Headers(headers),
      nextUrl: { protocol },
    }) as unknown as Parameters<typeof getSessionCookieOptions>[0];

  const proxiedHttps = getSessionCookieOptions(
    makeReq({ 'x-forwarded-proto': 'https, http' })
  );
  assert.equal(proxiedHttps.secure, true);
  assert.equal(proxiedHttps.sameSite, 'none');
  assert.equal(proxiedHttps.partitioned, true);
  assert.equal(proxiedHttps.httpOnly, true);

  const originHttps = getSessionCookieOptions(
    makeReq({ origin: 'https://example.run.app' })
  );
  assert.equal(originHttps.secure, true);
  assert.equal(originHttps.sameSite, 'none');
  assert.equal(originHttps.partitioned, true);

  const localHttp = getSessionCookieOptions(makeReq({}));
  assert.equal(isHttpsRequest(makeReq({})), false);
  assert.equal(localHttp.secure, false);
  assert.equal(localHttp.sameSite, 'lax');
  assert.equal(localHttp.partitioned, false);
});

test('buildClearSessionCookieHeaders clears Lax, Secure, None, and Partitioned cookie variants', () => {
  const headers = buildClearSessionCookieHeaders();
  assert.equal(headers.length, 4);
  for (const h of headers) {
    assert.ok(h.startsWith(`${SESSION_COOKIE_NAME}=;`));
    assert.ok(h.includes('Path=/'));
    assert.ok(h.includes('Max-Age=0'));
    assert.ok(h.includes('Expires=Thu, 01 Jan 1970 00:00:00 GMT'));
    assert.ok(h.includes('HttpOnly'));
  }
  assert.ok(headers.some((h) => h.endsWith('SameSite=Lax')));
  assert.ok(headers.some((h) => h.includes('SameSite=Lax; Secure')));
  assert.ok(headers.some((h) => h.endsWith('SameSite=None; Secure')));
  assert.ok(headers.some((h) => h.includes('SameSite=None; Secure; Partitioned')));

  // Touch crypto usage check sanity (no unused import warning)
  assert.equal(typeof crypto.randomUUID, 'function');
});
