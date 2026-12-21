import { GoogleGenAI } from '@google/genai';
import { getResolvedAiRuntimeConfig } from '../db/aiConfigRepo';
import {
  buildGapgptClientOptions,
  getAiMissingKeyMessage,
  resolveGapgptModelForTask,
  type AiProvider,
  type AiTaskKey,
} from '../utils/aiConfig';

export type AiPurpose = AiTaskKey | 'default' | 'transcribe' | 'fast';

export interface ActiveAiClient {
  client: GoogleGenAI;
  model: string;
  provider: AiProvider;
}

export function normalizeAiPurposeToTask(purpose: AiPurpose): AiTaskKey {
  if (purpose === 'transcribe' || purpose === 'transcribeAudio') {
    return 'transcribeAudio';
  }
  if (purpose === 'fast' || purpose === 'suggestCategory') {
    return 'suggestCategory';
  }
  if (purpose === 'summarizeReport') {
    return 'summarizeReport';
  }
  if (purpose === 'propertyDecisionChat') {
    return 'propertyDecisionChat';
  }
  if (purpose === 'executiveAssistant') {
    return 'executiveAssistant';
  }
  return 'analyzeProject';
}

export async function isActiveAiConfigured(): Promise<{
  configured: boolean;
  provider: AiProvider;
  missingMessage: string;
}> {
  const runtime = await getResolvedAiRuntimeConfig();
  if (runtime.provider === 'gapgpt') {
    const configured = Boolean(runtime.gapgptApiKey);
    return {
      configured,
      provider: 'gapgpt',
      missingMessage: configured ? '' : getAiMissingKeyMessage('gapgpt'),
    };
  }
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  return {
    configured,
    provider: 'gemini',
    missingMessage: configured ? '' : getAiMissingKeyMessage('gemini'),
  };
}

export async function getActiveAiClient(
  purpose: AiPurpose = 'analyzeProject'
): Promise<ActiveAiClient | null> {
  const runtime = await getResolvedAiRuntimeConfig();
  const task = normalizeAiPurposeToTask(purpose);

  if (runtime.provider === 'gapgpt') {
    if (!runtime.gapgptApiKey) return null;
    const client = new GoogleGenAI(
      buildGapgptClientOptions({
        apiKey: runtime.gapgptApiKey,
        baseUrl: runtime.gapgptBaseUrl,
        apiVersion: runtime.gapgptApiVersion,
      })
    );
    return {
      client,
      model: resolveGapgptModelForTask(
        runtime.gapgptModel,
        runtime.gapgptTaskModels,
        task
      ),
      provider: 'gapgpt',
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  if (task === 'transcribeAudio') {
    return {
      client: new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
      model: 'gemini-3.5-transcribe',
      provider: 'gemini',
    };
  }

  if (task === 'suggestCategory') {
    return {
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
      model: 'gemini-3.1-flash-lite',
      provider: 'gemini',
    };
  }

  return {
    client: new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
    model: 'gemini-4-hydrogen',
    provider: 'gemini',
  };
}

export function createAdHocAiClient(params: {
  provider: AiProvider;
  gapgptApiKey?: string;
  gapgptBaseUrl?: string;
  gapgptApiVersion?: string;
  gapgptModel?: string;
}): ActiveAiClient | null {
  if (params.provider === 'gapgpt') {
    const key = (params.gapgptApiKey ?? '').trim();
    if (!key) return null;
    return {
      client: new GoogleGenAI(
        buildGapgptClientOptions({
          apiKey: key,
          baseUrl: params.gapgptBaseUrl,
          apiVersion: params.gapgptApiVersion,
        })
      ),
      model: (params.gapgptModel ?? '').trim() || 'gemini-2.5-pro',
      provider: 'gapgpt',
    };
  }

  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (!envKey) return null;
  return {
    client: new GoogleGenAI({
      apiKey: envKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
    model: 'gemini-4-hydrogen',
    provider: 'gemini',
  };
}
