import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import {
  decryptSecret,
  encryptSecret,
  isEncryptedSecret,
} from '../lib/secretCrypto';
import { AiConfigModel, type AiConfigDoc } from '../models/AiConfig';
import {
  createEmptyGapgptTaskModels,
  DEFAULT_GAPGPT_API_VERSION,
  DEFAULT_GAPGPT_BASE_URL,
  DEFAULT_GAPGPT_MODEL,
  type GapgptTaskModels,
  maskApiKey,
  normalizeAiProvider,
  normalizeGapgptTaskModels,
  type AiConfigPatchInput,
  type AiProvider,
  type SanitizedAiConfig,
  validateGapgptApiVersion,
  validateGapgptBaseUrl,
  validateGapgptModel,
  validateGapgptTaskModels,
} from '../utils/aiConfig';

export interface ResolvedAiRuntimeConfig {
  provider: AiProvider;
  gapgptApiKey: string;
  gapgptBaseUrl: string;
  gapgptApiVersion: string;
  gapgptModel: string;
  gapgptTaskModels: GapgptTaskModels;
  updatedBy: string;
  updatedAt: string;
}

const CACHE_TTL_MS = 15_000;
let runtimeCache: {
  expiresAt: number;
  value: ResolvedAiRuntimeConfig;
} | null = null;

export function invalidateAiConfigCache(): void {
  runtimeCache = null;
}

function docToRuntime(doc: Partial<AiConfigDoc> | null): ResolvedAiRuntimeConfig {
  const provider = normalizeAiProvider(doc?.provider) ?? 'gemini';
  return {
    provider,
    gapgptApiKey: decryptSecret(
      typeof doc?.gapgptApiKey === 'string' ? doc.gapgptApiKey : ''
    ),
    gapgptBaseUrl:
      typeof doc?.gapgptBaseUrl === 'string' && doc.gapgptBaseUrl.trim()
        ? doc.gapgptBaseUrl.trim()
        : DEFAULT_GAPGPT_BASE_URL,
    gapgptApiVersion:
      typeof doc?.gapgptApiVersion === 'string' && doc.gapgptApiVersion.trim()
        ? doc.gapgptApiVersion.trim()
        : DEFAULT_GAPGPT_API_VERSION,
    gapgptModel:
      typeof doc?.gapgptModel === 'string' && doc.gapgptModel.trim()
        ? doc.gapgptModel.trim()
        : DEFAULT_GAPGPT_MODEL,
    gapgptTaskModels: normalizeGapgptTaskModels(doc?.gapgptTaskModels),
    updatedBy: typeof doc?.updatedBy === 'string' ? doc.updatedBy : '',
    updatedAt: doc?.updatedAt ? new Date(doc.updatedAt).toISOString() : '',
  };
}

export function sanitizeAiRuntimeConfig(
  runtime: ResolvedAiRuntimeConfig
): SanitizedAiConfig {
  return {
    provider: runtime.provider,
    hasGeminiEnvKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    hasGapgptApiKey: Boolean(runtime.gapgptApiKey),
    gapgptApiKeyMasked: maskApiKey(runtime.gapgptApiKey),
    gapgptBaseUrl: runtime.gapgptBaseUrl,
    gapgptApiVersion: runtime.gapgptApiVersion,
    gapgptModel: runtime.gapgptModel,
    gapgptTaskModels: { ...runtime.gapgptTaskModels },
    updatedBy: runtime.updatedBy,
    updatedAt: runtime.updatedAt,
  };
}

export async function getOrCreateAiConfigDoc(): Promise<ResolvedAiRuntimeConfig> {
  try {
    await connectToDatabase();
    let doc = await AiConfigModel.findOne({ key: 'default' }).lean();
    if (!doc) {
      const created = await AiConfigModel.findOneAndUpdate(
        { key: 'default' },
        {
          $setOnInsert: {
            key: 'default',
            provider: 'gemini',
            gapgptApiKey: '',
            gapgptBaseUrl: DEFAULT_GAPGPT_BASE_URL,
            gapgptApiVersion: DEFAULT_GAPGPT_API_VERSION,
            gapgptModel: DEFAULT_GAPGPT_MODEL,
            gapgptTaskModels: createEmptyGapgptTaskModels(),
            updatedBy: '',
          },
        },
        { upsert: true, returnDocument: 'after' }
      ).lean();
      doc = created;
    }
    if (
      doc &&
      typeof doc.gapgptApiKey === 'string' &&
      doc.gapgptApiKey.trim() &&
      !isEncryptedSecret(doc.gapgptApiKey.trim())
    ) {
      const upgraded = encryptSecret(doc.gapgptApiKey.trim());
      if (upgraded) {
        await AiConfigModel.updateOne(
          { key: 'default', gapgptApiKey: doc.gapgptApiKey },
          { $set: { gapgptApiKey: upgraded } }
        ).catch(() => {});
      }
    }
    const runtime = docToRuntime(doc);
    runtimeCache = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      value: runtime,
    };
    return runtime;
  } catch (error) {
    if (error instanceof DatabaseConfigError) throw error;
    throw new Error('خطا در خواندن تنظیمات هوش مصنوعی از پایگاه داده.', {
      cause: error,
    });
  }
}

export async function getResolvedAiRuntimeConfig(): Promise<ResolvedAiRuntimeConfig> {
  if (runtimeCache && runtimeCache.expiresAt > Date.now()) {
    return runtimeCache.value;
  }
  try {
    return await getOrCreateAiConfigDoc();
  } catch (error) {
    // If DB is temporarily unavailable on a non-admin AI check, avoid crashing env fallback
    if (error instanceof DatabaseConfigError) {
      return docToRuntime(null);
    }
    throw error;
  }
}

export async function updateAiConfigRecord(
  input: AiConfigPatchInput,
  updatedBy: string
): Promise<{ config?: SanitizedAiConfig; error?: string }> {
  await connectToDatabase();
  const current = await getOrCreateAiConfigDoc();

  let nextProvider: AiProvider = current.provider;
  if (input.provider !== undefined) {
    const parsedProvider = normalizeAiProvider(input.provider);
    if (!parsedProvider) {
      return { error: 'روش اتصال انتخاب‌شده معتبر نیست.' };
    }
    nextProvider = parsedProvider;
  }

  let nextBaseUrl = current.gapgptBaseUrl;
  if (input.gapgptBaseUrl !== undefined) {
    const urlCheck = validateGapgptBaseUrl(input.gapgptBaseUrl);
    if (!urlCheck.valid || !urlCheck.url) {
      return { error: urlCheck.error || 'آدرس سرویس GapGPT معتبر نیست.' };
    }
    nextBaseUrl = urlCheck.url;
  }

  let nextVersion = current.gapgptApiVersion;
  if (input.gapgptApiVersion !== undefined) {
    const versionCheck = validateGapgptApiVersion(input.gapgptApiVersion);
    if (!versionCheck.valid || !versionCheck.version) {
      return { error: versionCheck.error || 'نسخه API معتبر نیست.' };
    }
    nextVersion = versionCheck.version;
  }

  let nextModel = current.gapgptModel;
  if (input.gapgptModel !== undefined) {
    const modelCheck = validateGapgptModel(input.gapgptModel);
    if (!modelCheck.valid || !modelCheck.model) {
      return { error: modelCheck.error || 'نام مدل معتبر نیست.' };
    }
    nextModel = modelCheck.model;
  }

  let nextTaskModels = current.gapgptTaskModels;
  if (input.gapgptTaskModels !== undefined) {
    const taskModelsCheck = validateGapgptTaskModels(
      input.gapgptTaskModels,
      current.gapgptTaskModels
    );
    if (!taskModelsCheck.valid || !taskModelsCheck.taskModels) {
      return {
        error: taskModelsCheck.error || 'تنظیمات مدل‌های وظایف معتبر نیست.',
      };
    }
    nextTaskModels = taskModelsCheck.taskModels;
  }

  let nextGapgptKey = current.gapgptApiKey;
  if (input.clearGapgptApiKey === true) {
    nextGapgptKey = '';
  } else if (typeof input.gapgptApiKey === 'string' && input.gapgptApiKey.trim()) {
    const trimmedKey = input.gapgptApiKey.trim();
    if (trimmedKey.length < 8 || trimmedKey.length > 500) {
      return { error: 'فرمت کلید API گپ‌جی‌پی‌تی معتبر نیست.' };
    }
    nextGapgptKey = trimmedKey;
  }

  if (nextProvider === 'gapgpt' && !nextGapgptKey) {
    return {
      error: 'برای فعال‌سازی سرویس GapGPT ابتدا کلید API آن را وارد کنید.',
    };
  }

  const encryptedGapgptKey = nextGapgptKey ? encryptSecret(nextGapgptKey) : '';

  const updated = await AiConfigModel.findOneAndUpdate(
    { key: 'default' },
    {
      $set: {
        provider: nextProvider,
        gapgptApiKey: encryptedGapgptKey,
        gapgptBaseUrl: nextBaseUrl,
        gapgptApiVersion: nextVersion,
        gapgptModel: nextModel,
        gapgptTaskModels: nextTaskModels,
        updatedBy,
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  const runtime = docToRuntime(updated);
  runtimeCache = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    value: runtime,
  };

  return { config: sanitizeAiRuntimeConfig(runtime) };
}
