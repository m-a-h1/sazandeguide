import crypto from 'crypto';

const ENCRYPTED_PREFIX = 'enc:v1:';
const AES_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const HKDF_SALT = 'ai-config-encryption-salt-v1';
const HKDF_INFO = 'gapgpt-api-key-aes-256-gcm-v1';
const DEFAULT_AAD = 'ai-config:gapgpt-api-key';

declare global {
  var __aiConfigEphemeralSecret: string | undefined;
}

function resolveKeyMaterial(): string {
  const dedicated = process.env.AI_CONFIG_ENCRYPTION_KEY?.trim();
  if (dedicated) {
    return dedicated;
  }

  const sessionSecret = process.env.SESSION_SECRET?.trim();
  if (sessionSecret && sessionSecret !== 'MY_SESSION_SECRET') {
    return sessionSecret;
  }

  const envSeed = [
    process.env.SUPERADMIN_PASSWORD,
    process.env.MONGODB_URI,
  ]
    .filter((v) => Boolean(v && v.trim()))
    .join('|');
  if (envSeed) {
    return envSeed;
  }

  if (!globalThis.__aiConfigEphemeralSecret) {
    globalThis.__aiConfigEphemeralSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__aiConfigEphemeralSecret;
}

function deriveAesKey(rawSecret?: string): Buffer {
  const material = rawSecret?.trim() || resolveKeyMaterial();
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(material, 'utf8'),
    Buffer.from(HKDF_SALT, 'utf8'),
    Buffer.from(HKDF_INFO, 'utf8'),
    32
  );
  return Buffer.from(derived);
}

export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_PREFIX);
}

export function encryptSecret(
  plaintext: string,
  options?: { secretOverride?: string; aad?: string }
): string {
  const clean = plaintext.trim();
  if (!clean) return '';

  const key = deriveAesKey(options?.secretOverride);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const aad = Buffer.from(options?.aad || DEFAULT_AAD, 'utf8');
  cipher.setAAD(aad);

  const encrypted = Buffer.concat([
    cipher.update(clean, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    ENCRYPTED_PREFIX.slice(0, -1), // enc:v1
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join(':');
}

export function decryptSecret(
  storedValue: string | null | undefined,
  options?: { secretOverride?: string; aad?: string }
): string {
  if (typeof storedValue !== 'string') return '';
  const trimmed = storedValue.trim();
  if (!trimmed) return '';

  if (!isEncryptedSecret(trimmed)) {
    // Backward-compatible support for legacy unencrypted records
    return trimmed;
  }

  const withoutPrefix = trimmed.slice(ENCRYPTED_PREFIX.length);
  const parts = withoutPrefix.split(':');
  if (parts.length !== 3) {
    return '';
  }

  const [ivB64, tagB64, cipherB64] = parts;
  if (!ivB64 || !tagB64 || !cipherB64) {
    return '';
  }

  try {
    const iv = Buffer.from(ivB64, 'base64url');
    const authTag = Buffer.from(tagB64, 'base64url');
    const ciphertext = Buffer.from(cipherB64, 'base64url');

    if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
      return '';
    }

    const key = deriveAesKey(options?.secretOverride);
    const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAuthTag(authTag);
    decipher.setAAD(Buffer.from(options?.aad || DEFAULT_AAD, 'utf8'));

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString('utf8').trim();
  } catch {
    return '';
  }
}
