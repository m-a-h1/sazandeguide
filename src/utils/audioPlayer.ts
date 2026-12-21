export function resolveAudioDuration(
  mediaDuration: number | null | undefined,
  fallbackDurationSec: number | null | undefined
): number {
  if (
    typeof mediaDuration === 'number' &&
    Number.isFinite(mediaDuration) &&
    mediaDuration > 0
  ) {
    return mediaDuration;
  }
  if (
    typeof fallbackDurationSec === 'number' &&
    Number.isFinite(fallbackDurationSec) &&
    fallbackDurationSec > 0
  ) {
    return fallbackDurationSec;
  }
  return 0;
}

export function clampAudioTime(timeSec: number, durationSec: number): number {
  if (!Number.isFinite(timeSec) || timeSec < 0) return 0;
  if (!Number.isFinite(durationSec) || durationSec <= 0) return timeSec;
  return Math.min(durationSec, timeSec);
}

export function computeAudioProgressPercent(
  currentTimeSec: number,
  durationSec: number
): number {
  if (
    !Number.isFinite(currentTimeSec) ||
    currentTimeSec <= 0 ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return 0;
  }
  return Math.min(100, Math.max(0, (currentTimeSec / durationSec) * 100));
}
