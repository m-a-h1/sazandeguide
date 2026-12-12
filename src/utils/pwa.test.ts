import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAndroidDevice,
  detectIOSDevice,
  isStandaloneDisplayMode,
  resolveInstallMode,
  shouldSwBypassPath,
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

test('shouldSwBypassPath keeps API endpoints out of service worker caches', () => {
  assert.equal(shouldSwBypassPath('/api/auth/logout'), true);
  assert.equal(shouldSwBypassPath('/api/reports'), true);
  assert.equal(shouldSwBypassPath('/_next/static/chunks/app.js'), false);
  assert.equal(shouldSwBypassPath('/'), false);
});
