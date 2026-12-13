import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAndroidDevice,
  detectIOSDevice,
  isDevPreviewHostname,
  isStandaloneDisplayMode,
  resolveEffectiveOnlineState,
  resolveInstallMode,
  shouldSwBypassPath,
  shouldSwBypassRequest,
  shouldSwCacheNextStatic,
} from './pwa.ts';

test('detectIOSDevice identifies iPhone, iPad, iPod, and touch MacIntel', () => {
  assert.equal(
    detectIOSDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'),
    true
  );
  assert.equal(
    detectIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5),
    true
  );
  assert.equal(
    detectIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0),
    false
  );
  assert.equal(
    detectIOSDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)'),
    false
  );
});

test('detectAndroidDevice identifies Android user agents cleanly', () => {
  assert.equal(
    detectAndroidDevice('Mozilla/5.0 (Linux; Android 14; SM-S918B)'),
    true
  );
  assert.equal(
    detectAndroidDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'),
    false
  );
});

test('isStandaloneDisplayMode checks media query and iOS navigator.standalone', () => {
  assert.equal(isStandaloneDisplayMode(true, false), true);
  assert.equal(isStandaloneDisplayMode(false, true), true);
  assert.equal(isStandaloneDisplayMode(false, false), false);
});

test('resolveInstallMode returns hidden when installed and prioritizes native prompt over guides', () => {
  assert.equal(
    resolveInstallMode({
      isInstalled: true,
      hasDeferredPrompt: true,
      isIOS: true,
      isAndroid: true,
    }),
    'hidden'
  );
  assert.equal(
    resolveInstallMode({
      isInstalled: false,
      hasDeferredPrompt: true,
      isIOS: false,
      isAndroid: true,
    }),
    'prompt'
  );
  assert.equal(
    resolveInstallMode({
      isInstalled: false,
      hasDeferredPrompt: false,
      isIOS: true,
      isAndroid: false,
    }),
    'ios_guide'
  );
  assert.equal(
    resolveInstallMode({
      isInstalled: false,
      hasDeferredPrompt: false,
      isIOS: false,
      isAndroid: true,
    }),
    'android_guide'
  );
  assert.equal(
    resolveInstallMode({
      isInstalled: false,
      hasDeferredPrompt: false,
      isIOS: false,
      isAndroid: false,
    }),
    'hidden'
  );
});

test('shouldSwBypassPath and shouldSwBypassRequest exclude API and ping probes', () => {
  assert.equal(shouldSwBypassPath('/api/auth/logout'), true);
  assert.equal(shouldSwBypassPath('/api/reports'), true);
  assert.equal(shouldSwBypassPath('/_next/static/chunks/app.js'), false);
  assert.equal(shouldSwBypassPath('/'), false);
  assert.equal(shouldSwBypassRequest('/manifest.webmanifest', '?ping=12345'), true);
  assert.equal(shouldSwBypassRequest('/manifest.webmanifest', ''), false);
});

test('resolveEffectiveOnlineState trusts network probe over false-negative navigator.onLine', () => {
  assert.equal(
    resolveEffectiveOnlineState({ navigatorOnline: false, probeSucceeded: true }),
    true
  );
  assert.equal(
    resolveEffectiveOnlineState({ navigatorOnline: false, probeSucceeded: false }),
    false
  );
  assert.equal(
    resolveEffectiveOnlineState({ navigatorOnline: true, probeSucceeded: null }),
    true
  );
});

test('shouldSwCacheNextStatic bypasses dev/preview hosts to prevent stale chunk hydration mismatches', () => {
  assert.equal(isDevPreviewHostname('localhost'), true);
  assert.equal(isDevPreviewHostname('127.0.0.1'), true);
  assert.equal(
    isDevPreviewHostname('ais-dev-tzdyfdffreeahmxq72dpwn-934084463388.us-east1.run.app'),
    true
  );
  assert.equal(isDevPreviewHostname('app.example.com'), false);

  assert.equal(
    shouldSwCacheNextStatic('/_next/static/chunks/src_components_abc.js', 'localhost'),
    false
  );
  assert.equal(
    shouldSwCacheNextStatic(
      '/_next/static/chunks/src_components_abc.js',
      'ais-dev-tzdyfdffreeahmxq72dpwn-934084463388.us-east1.run.app'
    ),
    false
  );
  assert.equal(
    shouldSwCacheNextStatic('/_next/static/chunks/main-123.js', 'app.example.com'),
    true
  );
});
