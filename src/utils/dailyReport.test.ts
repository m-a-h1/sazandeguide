import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DAILY_REPORT_TITLE,
  detectAudioMimeFromBytes,
  formatAudioDuration,
  hasAnyPendingReportAi,
  isReportAiPending,
  mapMicrophoneErrorToPersian,
  normalizeReportTitle,
  sanitizeAudioMimeType,
  validateDailyReportInput,
} from './dailyReport';

test('normalizeReportTitle falls back to default Persian daily title when blank', () => {
  assert.equal(normalizeReportTitle(''), DEFAULT_DAILY_REPORT_TITLE);
  assert.equal(normalizeReportTitle('   '), 'گزارش روزانه');
  assert.equal(normalizeReportTitle(undefined), 'گزارش روزانه');
  assert.equal(normalizeReportTitle('گزارش بتن‌ریزی'), 'گزارش بتن‌ریزی');
});

test('validateDailyReportInput requires either notes or recorded audio and normalizes Jalali date', () => {
  const emptyFail = validateDailyReportInput({
    title: '',
    reportDateJalali: '1405/09/21',
    notes: '   ',
    hasAudio: false,
  });
  assert.equal(emptyFail.valid, false);

  const audioOnlyOk = validateDailyReportInput({
    title: '',
    reportDateJalali: '۱۴۰۵/۰۹/۲۱',
    notes: '',
    hasAudio: true,
    audioDurationSec: 42.6,
  });
  assert.equal(audioOnlyOk.valid, true);
  assert.equal(audioOnlyOk.data?.title, 'گزارش روزانه');
  assert.equal(audioOnlyOk.data?.reportDateJalali, '1405/09/21');
  assert.equal(audioOnlyOk.data?.audioDurationSec, 43);

  const badDate = validateDailyReportInput({
    title: 'گزارش روزانه',
    reportDateJalali: '2026/12/12',
    notes: 'متن تست',
    hasAudio: false,
  });
  assert.equal(badDate.valid, false);
});

test('sanitizeAudioMimeType and detectAudioMimeFromBytes strip codec parameters and inspect magic headers', () => {
  assert.equal(sanitizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(sanitizeAudioMimeType('audio/mp4; codecs="mp4a.40.2"'), 'audio/mp4');
  assert.equal(sanitizeAudioMimeType('text/html'), null);

  const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);
  assert.equal(detectAudioMimeFromBytes(webmBytes), 'audio/webm');

  const oggBytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02]);
  assert.equal(detectAudioMimeFromBytes(oggBytes), 'audio/ogg');

  const wavBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
  ]);
  assert.equal(detectAudioMimeFromBytes(wavBytes), 'audio/wav');

  const htmlBytes = new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c, 0x3e]);
  assert.equal(detectAudioMimeFromBytes(htmlBytes, 'audio/webm'), null);
});

test('formatAudioDuration formats seconds cleanly as MM:SS', () => {
  assert.equal(formatAudioDuration(0), '00:00');
  assert.equal(formatAudioDuration(65), '01:05');
  assert.equal(formatAudioDuration(null), '۰۰:۰۰');
});

test('mapMicrophoneErrorToPersian maps hardware, policy, and permission errors accurately', () => {
  const notFound = mapMicrophoneErrorToPersian({ errorName: 'NotFoundError' });
  assert.match(notFound, /شناسایی نشد/);

  const busy = mapMicrophoneErrorToPersian({ errorName: 'NotReadableError' });
  assert.match(busy, /برنامه دیگری/);

  const policy = mapMicrophoneErrorToPersian({
    errorName: 'NotAllowedError',
    errorMessage: 'Permission denied by permissions policy',
    isInIframe: true,
  });
  assert.match(policy, /پیش‌نمایش/);

  const denied = mapMicrophoneErrorToPersian({
    errorName: 'NotAllowedError',
    permissionState: 'denied',
  });
  assert.match(denied, /نوار آدرس/);
});

test('isReportAiPending and hasAnyPendingReportAi detect pending/processing reports accurately', () => {
  assert.equal(isReportAiPending('pending'), true);
  assert.equal(isReportAiPending('processing'), true);
  assert.equal(isReportAiPending('completed'), false);
  assert.equal(isReportAiPending('failed'), false);
  assert.equal(isReportAiPending('none'), false);

  assert.equal(
    hasAnyPendingReportAi([
      { transcriptionStatus: 'completed' },
      { transcriptionStatus: 'processing' },
    ]),
    true
  );
  assert.equal(
    hasAnyPendingReportAi([
      { transcriptionStatus: 'completed' },
      { transcriptionStatus: 'failed' },
      { transcriptionStatus: 'none' },
    ]),
    false
  );
});


