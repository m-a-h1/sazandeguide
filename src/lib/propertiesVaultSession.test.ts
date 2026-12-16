import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPropertiesVaultToken,
  PROPERTIES_VAULT_TTL_SECONDS,
  verifyPropertiesVaultToken,
} from './propertiesVaultSession';

test('propertiesVaultSession enforces strict 10-minute expiration', () => {
  const startMs = 1_750_000_000_000;
  const { token, expiresAt } = createPropertiesVaultToken({
    builderId: 42,
    passwordVersion: 1,
    nowMs: startMs,
  });

  assert.equal(PROPERTIES_VAULT_TTL_SECONDS, 600);
  assert.equal(expiresAt, startMs + 600_000);

  const validAtStart = verifyPropertiesVaultToken({
    token,
    expectedBuilderId: 42,
    expectedPasswordVersion: 1,
    nowMs: startMs,
  });
  assert.deepEqual(validAtStart, { valid: true, expiresAt });

  const validBeforeExpiry = verifyPropertiesVaultToken({
    token,
    expectedBuilderId: 42,
    expectedPasswordVersion: 1,
    nowMs: startMs + 599_000,
  });
  assert.deepEqual(validBeforeExpiry, { valid: true, expiresAt });

  const expiredAtExact = verifyPropertiesVaultToken({
    token,
    expectedBuilderId: 42,
    expectedPasswordVersion: 1,
    nowMs: startMs + 600_000,
  });
  assert.deepEqual(expiredAtExact, { valid: false, reason: 'expired' });

  const expiredAfter = verifyPropertiesVaultToken({
    token,
    expectedBuilderId: 42,
    expectedPasswordVersion: 1,
    nowMs: startMs + 601_000,
  });
  assert.deepEqual(expiredAfter, { valid: false, reason: 'expired' });
});

test('propertiesVaultSession revokes old tokens on password version bump and rejects wrong builder or tampering', () => {
  const startMs = 1_750_000_000_000;
  const { token } = createPropertiesVaultToken({
    builderId: 7,
    passwordVersion: 2,
    nowMs: startMs,
  });

  const revoked = verifyPropertiesVaultToken({
    token,
    expectedBuilderId: 7,
    expectedPasswordVersion: 3,
    nowMs: startMs + 5_000,
  });
  assert.deepEqual(revoked, { valid: false, reason: 'revoked' });

  const wrongBuilder = verifyPropertiesVaultToken({
    token,
    expectedBuilderId: 8,
    expectedPasswordVersion: 2,
    nowMs: startMs + 5_000,
  });
  assert.deepEqual(wrongBuilder, { valid: false, reason: 'invalid' });

  const [payload, sig] = token.split('.');
  const tampered = `${payload}.${sig.slice(0, -1)}${sig.endsWith('a') ? 'b' : 'a'}`;
  const invalidTamper = verifyPropertiesVaultToken({
    token: tampered,
    expectedBuilderId: 7,
    expectedPasswordVersion: 2,
    nowMs: startMs + 5_000,
  });
  assert.deepEqual(invalidTamper, { valid: false, reason: 'invalid' });

  const missing = verifyPropertiesVaultToken({
    token: null,
    expectedBuilderId: 7,
    expectedPasswordVersion: 2,
    nowMs: startMs,
  });
  assert.deepEqual(missing, { valid: false, reason: 'missing' });
});
