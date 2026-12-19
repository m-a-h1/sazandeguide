import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNewReportPushPayload,
  detectEmbeddedFrame,
  isValidPushEndpoint,
  resolvePushUiState,
  shouldAutoOpenPushModal,
  validatePushSubscriptionInput,
} from './webPush';

test('isValidPushEndpoint accepts public HTTPS endpoints and blocks unsafe URLs', () => {
  assert.equal(
    isValidPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123'),
    true
  );
  assert.equal(
    isValidPushEndpoint('http://fcm.googleapis.com/fcm/send/abc123'),
    false
  );
  assert.equal(isValidPushEndpoint('https://localhost/push'), false);
  assert.equal(isValidPushEndpoint('https://127.0.0.1/push'), false);
  assert.equal(isValidPushEndpoint('https://169.254.169.254/latest'), false);
  assert.equal(isValidPushEndpoint('https://192.168.1.10/push'), false);
  assert.equal(isValidPushEndpoint('not-a-url'), false);
});

test('validatePushSubscriptionInput validates endpoint and crypto keys strictly', () => {
  const valid = validatePushSubscriptionInput({
    endpoint: 'https://fcm.googleapis.com/fcm/send/token-xyz',
    keys: {
      p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
      auth: 'tBHItJI5svbpez7KI4CCXg',
    },
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.data?.endpoint, 'https://fcm.googleapis.com/fcm/send/token-xyz');

  const missingKeys = validatePushSubscriptionInput({
    endpoint: 'https://fcm.googleapis.com/fcm/send/token-xyz',
    keys: { p256dh: 'short', auth: 'x' },
  });
  assert.equal(missingKeys.valid, false);

  const badEndpoint = validatePushSubscriptionInput({
    endpoint: 'http://10.0.0.1/push',
    keys: {
      p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
      auth: 'tBHItJI5svbpez7KI4CCXg',
    },
  });
  assert.equal(badEndpoint.valid, false);
});

test('buildNewReportPushPayload includes sender name, report title, and admin_reports URL', () => {
  const payload = buildNewReportPushPayload({
    reportId: 42,
    senderName: 'علی رضایی',
    reportDateJalali: '1405/09/27',
    reportTitle: 'گزارش پیشرفت سقف سوم',
  });
  assert.equal(payload.title, 'گزارش جدید از علی رضایی');
  assert.match(payload.body, /گزارش پیشرفت سقف سوم/);
  assert.match(payload.body, /1405\/09\/27/);
  assert.equal(payload.url, '/dashboard?section=admin_reports');
  assert.equal(payload.tag, 'daily-report-42');
  assert.equal(payload.senderName, 'علی رضایی');
});

test('detectEmbeddedFrame distinguishes top-level window, iframe, and cross-origin access error', () => {
  const same = {};
  assert.equal(detectEmbeddedFrame({ self: same, top: same }), false);
  assert.equal(detectEmbeddedFrame({ self: {}, top: {} }), true);
  assert.equal(detectEmbeddedFrame(null), false);

  const throwingWin = {
    self: {},
    get top(): unknown {
      throw new Error('SecurityError');
    },
  };
  assert.equal(detectEmbeddedFrame(throwingWin), true);
});

test('resolvePushUiState prioritizes embedded preview iframe over denied permission', () => {
  const base = {
    loading: false,
    configured: true,
    supported: true,
    isSecure: true,
    isSubscribed: false,
    permission: 'denied' as NotificationPermission,
    isEmbedded: true,
  };
  assert.equal(resolvePushUiState(base), 'embedded');
  assert.equal(resolvePushUiState({ ...base, isEmbedded: false }), 'denied');
  assert.equal(
    resolvePushUiState({ ...base, isEmbedded: false, permission: 'default' }),
    'ready'
  );
  assert.equal(resolvePushUiState({ ...base, isSubscribed: true }), 'subscribed');
  assert.equal(resolvePushUiState({ ...base, configured: false }), 'unconfigured');
  assert.equal(resolvePushUiState({ ...base, supported: false }), 'unsupported');
  assert.equal(resolvePushUiState({ ...base, loading: true }), 'loading');
});

test('shouldAutoOpenPushModal opens for unsubscribed admins in default or embedded state until dismissed', () => {
  const base = {
    isAdmin: true,
    loading: false,
    configured: true,
    supported: true,
    isSecure: true,
    isSubscribed: false,
    permission: 'default' as NotificationPermission,
    isEmbedded: false,
    dismissed: false,
  };
  assert.equal(shouldAutoOpenPushModal(base), true);
  assert.equal(
    shouldAutoOpenPushModal({ ...base, permission: 'denied', isEmbedded: true }),
    true
  );
  assert.equal(
    shouldAutoOpenPushModal({ ...base, permission: 'denied', isEmbedded: false }),
    false
  );
  assert.equal(shouldAutoOpenPushModal({ ...base, dismissed: true }), false);
  assert.equal(shouldAutoOpenPushModal({ ...base, isSubscribed: true }), false);
  assert.equal(shouldAutoOpenPushModal({ ...base, isAdmin: false }), false);
  assert.equal(shouldAutoOpenPushModal({ ...base, configured: false }), false);
});

