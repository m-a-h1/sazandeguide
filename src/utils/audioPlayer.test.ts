import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampAudioTime,
  computeAudioProgressPercent,
  resolveAudioDuration,
} from './audioPlayer';

test('resolveAudioDuration falls back gracefully when MediaRecorder blob reports Infinity or NaN', () => {
  assert.equal(resolveAudioDuration(Infinity, 42), 42);
  assert.equal(resolveAudioDuration(NaN, 15.5), 15.5);
  assert.equal(resolveAudioDuration(0, 20), 20);
  assert.equal(resolveAudioDuration(38.2, 20), 38.2);
  assert.equal(resolveAudioDuration(Infinity, null), 0);
});

test('clampAudioTime bounds values safely', () => {
  assert.equal(clampAudioTime(-5, 30), 0);
  assert.equal(clampAudioTime(NaN, 30), 0);
  assert.equal(clampAudioTime(45, 30), 30);
  assert.equal(clampAudioTime(12, 30), 12);
  assert.equal(clampAudioTime(12, 0), 12);
});

test('computeAudioProgressPercent avoids NaN and clamps to 0..100', () => {
  assert.equal(computeAudioProgressPercent(0, 0), 0);
  assert.equal(computeAudioProgressPercent(10, 0), 0);
  assert.equal(computeAudioProgressPercent(15, 60), 25);
  assert.equal(computeAudioProgressPercent(90, 60), 100);
  assert.equal(computeAudioProgressPercent(-3, 60), 0);
});
