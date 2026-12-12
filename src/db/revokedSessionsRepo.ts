import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import {
  getSessionRevocationKey,
  verifySessionTokenWithMeta,
  type SessionUser,
} from '../lib/session';
import { RevokedSessionModel } from '../models/RevokedSession';

declare global {
  var __revokedSessionKeys: Map<string, number> | undefined;
}

function getRevokedMemoryCache(): Map<string, number> {
  if (!globalThis.__revokedSessionKeys) {
    globalThis.__revokedSessionKeys = new Map<string, number>();
  }
  return globalThis.__revokedSessionKeys;
}

function pruneExpiredCache(cache: Map<string, number>, nowSec: number): void {
  if (cache.size <= 1000) return;
  for (const [k, exp] of cache.entries()) {
    if (exp < nowSec) {
      cache.delete(k);
    }
  }
}

export async function revokeSessionToken(
  token: string | undefined | null
): Promise<void> {
  const revocation = getSessionRevocationKey(token);
  if (!revocation) return;

  const cache = getRevokedMemoryCache();
  const nowSec = Math.floor(Date.now() / 1000);
  pruneExpiredCache(cache, nowSec);
  cache.set(revocation.key, revocation.exp);

  try {
    await connectToDatabase();
    await RevokedSessionModel.updateOne(
      { tokenKey: revocation.key },
      {
        $setOnInsert: {
          tokenKey: revocation.key,
          expiresAt: new Date(revocation.exp * 1000),
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (error instanceof DatabaseConfigError) {
      return;
    }
    console.warn('Failed to persist revoked session token:', error);
  }
}

export async function isSessionTokenRevoked(
  token: string | undefined | null
): Promise<boolean> {
  const revocation = getSessionRevocationKey(token);
  if (!revocation) return false;

  const cache = getRevokedMemoryCache();
  const nowSec = Math.floor(Date.now() / 1000);
  const cachedExp = cache.get(revocation.key);
  if (typeof cachedExp === 'number' && cachedExp >= nowSec) {
    return true;
  }

  try {
    await connectToDatabase();
    const exists = await RevokedSessionModel.exists({
      tokenKey: revocation.key,
    });
    if (exists) {
      pruneExpiredCache(cache, nowSec);
      cache.set(revocation.key, revocation.exp);
      return true;
    }
    return false;
  } catch (error) {
    if (error instanceof DatabaseConfigError) {
      return false;
    }
    return false;
  }
}

export async function verifyActiveSessionToken(
  token: string | undefined | null
): Promise<SessionUser | null> {
  const meta = verifySessionTokenWithMeta(token);
  if (!meta) return null;
  if (await isSessionTokenRevoked(token)) {
    return null;
  }
  return meta.user;
}

export async function resolveActiveSessionFromTokens(
  tokens: Array<string | undefined | null>
): Promise<{ user: SessionUser; token: string } | null> {
  const uniqueTokens = Array.from(
    new Set(
      tokens
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim())
    )
  );
  if (uniqueTokens.length === 0) return null;

  for (const token of uniqueTokens) {
    const user = await verifyActiveSessionToken(token);
    if (user) {
      return { user, token };
    }
  }
  return null;
}
