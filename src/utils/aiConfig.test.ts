import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_TASK_CATALOG,
  buildGapgptClientOptions,
  createEmptyGapgptTaskModels,
  DEFAULT_GAPGPT_API_VERSION,
  DEFAULT_GAPGPT_BASE_URL,
  DEFAULT_GAPGPT_MODEL,
  getAiMissingKeyMessage,
  maskApiKey,
  normalizeAiProvider,
  normalizeAiTaskKey,
  resolveGapgptModelForTask,
  stripMarkdownCodeFence,
  validateGapgptApiVersion,
  validateGapgptBaseUrl,
  validateGapgptModel,
  validateGapgptTaskModels,
} from './aiConfig';

test('normalizeAiProvider accepts only gemini or gapgpt', () => {
  assert.equal(normalizeAiProvider('gemini'), 'gemini');
  assert.equal(normalizeAiProvider('gapgpt'), 'gapgpt');
  assert.equal(normalizeAiProvider('openai'), null);
  assert.equal(normalizeAiProvider(''), null);
  assert.equal(normalizeAiProvider(null), null);
});

test('validateGapgptBaseUrl allows https public endpoints and blocks unsafe schemes/hosts', () => {
  const def = validateGapgptBaseUrl('');
  assert.equal(def.valid, true);
  assert.equal(def.url, DEFAULT_GAPGPT_BASE_URL);

  const custom = validateGapgptBaseUrl('https://api.gapgpt.ir/');
  assert.equal(custom.valid, true);
  assert.equal(custom.url, 'https://api.gapgpt.ir');

  assert.equal(validateGapgptBaseUrl('http://api.gapgpt.ir').valid, false);
  assert.equal(validateGapgptBaseUrl('https://127.0.0.1').valid, false);
  assert.equal(validateGapgptBaseUrl('https://localhost:8080').valid, false);
  assert.equal(validateGapgptBaseUrl('https://169.254.169.254').valid, false);
  assert.equal(validateGapgptBaseUrl('not-a-url').valid, false);
});

test('validateGapgptApiVersion and validateGapgptModel validate defaults and custom values', () => {
  assert.equal(validateGapgptApiVersion('').version, DEFAULT_GAPGPT_API_VERSION);
  assert.equal(validateGapgptApiVersion('v1beta').valid, true);
  assert.equal(validateGapgptApiVersion('v1/../../etc').valid, false);

  assert.equal(validateGapgptModel('').model, DEFAULT_GAPGPT_MODEL);
  assert.equal(validateGapgptModel('gemini-2.5-pro').valid, true);
  assert.equal(validateGapgptModel('bad model with spaces').valid, false);
});

test('validateGapgptTaskModels and resolveGapgptModelForTask support per-task overrides and fallback', () => {
  assert.equal(AI_TASK_CATALOG.length, 5);
  assert.equal(normalizeAiTaskKey('transcribeAudio'), 'transcribeAudio');
  assert.equal(normalizeAiTaskKey('propertyDecisionChat'), 'propertyDecisionChat');
  assert.equal(normalizeAiTaskKey('unknownTask'), null);

  const checked = validateGapgptTaskModels({
    analyzeProject: 'gpt-4o',
    suggestCategory: 'gemini-2.5-flash',
    summarizeReport: '',
    transcribeAudio: 'gpt-4o-transcribe',
    propertyDecisionChat: 'gemini-2.5-pro',
  });
  assert.equal(checked.valid, true);
  assert.ok(checked.taskModels);

  assert.equal(
    resolveGapgptModelForTask('gemini-2.5-pro', checked.taskModels, 'analyzeProject'),
    'gpt-4o'
  );
  assert.equal(
    resolveGapgptModelForTask('gemini-2.5-pro', checked.taskModels, 'suggestCategory'),
    'gemini-2.5-flash'
  );
  assert.equal(
    resolveGapgptModelForTask('gemini-2.5-pro', checked.taskModels, 'summarizeReport'),
    'gemini-2.5-pro'
  );
  assert.equal(
    resolveGapgptModelForTask('gemini-2.5-pro', checked.taskModels, 'transcribeAudio'),
    'gpt-4o-transcribe'
  );
  assert.equal(
    resolveGapgptModelForTask('gpt-4o-mini', checked.taskModels, 'propertyDecisionChat'),
    'gemini-2.5-pro'
  );

  const invalid = validateGapgptTaskModels(
    { transcribeAudio: 'bad model!!' },
    createEmptyGapgptTaskModels()
  );
  assert.equal(invalid.valid, false);
});

test('maskApiKey never reveals full secret', () => {
  assert.equal(maskApiKey(''), '');
  assert.equal(maskApiKey('sk-1234567890abcdef'), 'sk-1••••cdef');
  assert.equal(maskApiKey('shortkey'), 'sh••••ey');
});

test('buildGapgptClientOptions matches gapgpt baseUrl and apiVersion v1 specification', () => {
  const opts = buildGapgptClientOptions({
    apiKey: '  gapgpt-secret-123  ',
    baseUrl: 'https://api.gapgpt.ir/',
    apiVersion: 'v1',
  });
  assert.equal(opts.apiKey, 'gapgpt-secret-123');
  assert.equal(opts.httpOptions.baseUrl, 'https://api.gapgpt.ir');
  assert.equal(opts.httpOptions.apiVersion, 'v1');
  assert.equal(opts.httpOptions.headers['User-Agent'], 'aistudio-build');
});

test('stripMarkdownCodeFence unwraps json code blocks cleanly', () => {
  assert.equal(
    stripMarkdownCodeFence('```json\n{"summary":"سلام"}\n```'),
    '{"summary":"سلام"}'
  );
  assert.equal(stripMarkdownCodeFence('{"ok":true}'), '{"ok":true}');
});

test('getAiMissingKeyMessage returns provider-specific guidance', () => {
  assert.match(getAiMissingKeyMessage('gapgpt'), /GapGPT/);
  assert.match(getAiMissingKeyMessage('gemini'), /GEMINI_API_KEY/);
});
