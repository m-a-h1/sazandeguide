import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdHocAiClient, normalizeAiPurposeToTask } from './aiClient';
import { sanitizeAiRuntimeConfig } from '../db/aiConfigRepo';
import { createEmptyGapgptTaskModels } from '../utils/aiConfig';

test('createAdHocAiClient configures GapGPT client with baseUrl, apiVersion v1, and default gemini-2.5-pro model', () => {
  const missing = createAdHocAiClient({ provider: 'gapgpt', gapgptApiKey: '   ' });
  assert.equal(missing, null);

  const active = createAdHocAiClient({
    provider: 'gapgpt',
    gapgptApiKey: 'gapgpt-test-key-9999',
    gapgptBaseUrl: 'https://api.gapgpt.ir',
    gapgptApiVersion: 'v1',
  });
  assert.ok(active);
  assert.equal(active.provider, 'gapgpt');
  assert.equal(active.model, 'gemini-2.5-pro');
  assert.equal(typeof active.client.models?.generateContent, 'function');
});

test('normalizeAiPurposeToTask maps legacy and explicit task names consistently', () => {
  assert.equal(normalizeAiPurposeToTask('default'), 'analyzeProject');
  assert.equal(normalizeAiPurposeToTask('analyzeProject'), 'analyzeProject');
  assert.equal(normalizeAiPurposeToTask('fast'), 'suggestCategory');
  assert.equal(normalizeAiPurposeToTask('suggestCategory'), 'suggestCategory');
  assert.equal(normalizeAiPurposeToTask('summarizeReport'), 'summarizeReport');
  assert.equal(normalizeAiPurposeToTask('transcribe'), 'transcribeAudio');
  assert.equal(normalizeAiPurposeToTask('transcribeAudio'), 'transcribeAudio');
});

test('sanitizeAiRuntimeConfig masks GapGPT API key, exposes task models, and never includes raw secret', () => {
  const sanitized = sanitizeAiRuntimeConfig({
    provider: 'gapgpt',
    gapgptApiKey: 'ggpt-super-secret-value-9876',
    gapgptBaseUrl: 'https://api.gapgpt.ir',
    gapgptApiVersion: 'v1',
    gapgptModel: 'gemini-2.5-pro',
    gapgptTaskModels: {
      ...createEmptyGapgptTaskModels(),
      suggestCategory: 'gemini-2.5-flash',
      transcribeAudio: 'gpt-4o-transcribe',
    },
    updatedBy: 'superadmin',
    updatedAt: '2026-12-15T12:00:00.000Z',
  });

  assert.equal(sanitized.provider, 'gapgpt');
  assert.equal(sanitized.hasGapgptApiKey, true);
  assert.equal(sanitized.gapgptApiKeyMasked, 'ggpt••••9876');
  assert.equal(sanitized.gapgptTaskModels.suggestCategory, 'gemini-2.5-flash');
  assert.equal(sanitized.gapgptTaskModels.transcribeAudio, 'gpt-4o-transcribe');
  assert.equal(
    JSON.stringify(sanitized).includes('ggpt-super-secret-value-9876'),
    false
  );
});
