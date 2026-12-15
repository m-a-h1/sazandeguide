import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from './secretCrypto';

const SECRET_A = 'unit-test-encryption-secret-alpha-32bytes';
const SECRET_B = 'unit-test-encryption-secret-beta-32bytes';

test('encryptSecret produces versioned AES-GCM ciphertext without leaking plaintext and decrypts round-trip', () => {
  const plaintext = 'sk-gapgpt-live-9876543210-secret';
  const encryptedA = encryptSecret(plaintext, { secretOverride: SECRET_A });
  const encryptedB = encryptSecret(plaintext, { secretOverride: SECRET_A });

  assert.equal(isEncryptedSecret(encryptedA), true);
  assert.ok(encryptedA.startsWith('enc:v1:'));
  assert.equal(encryptedA.includes(plaintext), false);
  assert.notEqual(encryptedA, encryptedB);

  const decrypted = decryptSecret(encryptedA, { secretOverride: SECRET_A });
  assert.equal(decrypted, plaintext);
});

test('decryptSecret fails closed on wrong secret, tampered ciphertext, or malformed payload', () => {
  const encrypted = encryptSecret('sk-gapgpt-top-secret', {
    secretOverride: SECRET_A,
  });

  assert.equal(decryptSecret(encrypted, { secretOverride: SECRET_B }), '');

  const parts = encrypted.split(':');
  // Flip first byte of ciphertext payload deterministically
  const cipherBuf = Buffer.from(parts[4], 'base64url');
  cipherBuf[0] ^= 0xff;
  const tampered = [...parts.slice(0, 4), cipherBuf.toString('base64url')].join(':');
  assert.equal(decryptSecret(tampered, { secretOverride: SECRET_A }), '');

  assert.equal(decryptSecret('enc:v1:bad', { secretOverride: SECRET_A }), '');
  assert.equal(decryptSecret('', { secretOverride: SECRET_A }), '');
});

test('decryptSecret preserves legacy plaintext values while flagging them as unencrypted', () => {
  const legacyPlain = 'sk-legacy-plaintext-key-1234';
  assert.equal(isEncryptedSecret(legacyPlain), false);
  assert.equal(
    decryptSecret(legacyPlain, { secretOverride: SECRET_A }),
    legacyPlain
  );
});
