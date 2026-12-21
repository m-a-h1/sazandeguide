'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import {
  clampAudioTime,
  computeAudioProgressPercent,
  resolveAudioDuration,
} from '../utils/audioPlayer';
import { formatAudioDuration } from '../utils/dailyReport';
import { toPersianDigits } from '../utils/jalali';

const AUDIO_PLAY_EVENT = 'sazande:report-audio-play';

interface ReportAudioPlayerProps {
  src: string;
  fallbackDurationSec?: number | null;
  autoPlay?: boolean;
  onPlayStateChange?: (playing: boolean) => void;
  className?: string;
}

/**
 * Custom cross-platform audio player built specifically so phones (iOS Safari,
 * Android Chrome, WebViews) always show large, reliable Play/Pause and Stop
 * controls even when native <audio controls> collapses or hides inside flex layouts.
 */
export function ReportAudioPlayer({
  src,
  fallbackDurationSec = null,
  autoPlay = false,
  onPlayStateChange,
  className = '',
}: ReportAudioPlayerProps) {
  const playerId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const autoPlayAttemptedRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const duration = resolveAudioDuration(mediaDuration, fallbackDurationSec);
  const progressPercent = computeAudioProgressPercent(currentTime, duration);

  const pauseAudio = useCallback(() => {
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
    }
    setIsPlaying(false);
    onPlayStateChange?.(false);
  }, [onPlayStateChange]);

  const stopAudio = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        // Ignore seek errors before metadata is ready
      }
    }
    setCurrentTime(0);
    setIsPlaying(false);
    onPlayStateChange?.(false);
  }, [onPlayStateChange]);

  const togglePlayPause = useCallback(async () => {
    const el = audioRef.current;
    if (!el) return;
    setPlaybackError(null);

    if (!el.paused) {
      pauseAudio();
      return;
    }

    try {
      window.dispatchEvent(
        new CustomEvent(AUDIO_PLAY_EVENT, { detail: { playerId } })
      );
      await el.play();
      setIsPlaying(true);
      onPlayStateChange?.(true);
    } catch {
      setIsPlaying(false);
      onPlayStateChange?.(false);
      setPlaybackError('پخش صدا در این مرورگر انجام نشد؛ دوباره دکمه پخش را بزنید.');
    }
  }, [pauseAudio, onPlayStateChange, playerId]);

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = audioRef.current;
    const nextTime = clampAudioTime(Number(e.target.value), duration);
    setCurrentTime(nextTime);
    if (el && Number.isFinite(nextTime)) {
      try {
        el.currentTime = nextTime;
      } catch {
        // Ignore seek errors on unseekable streams
      }
    }
  };

  // Pause automatically if another report audio starts playing on the same page
  useEffect(() => {
    const onOtherPlay = (e: Event) => {
      const detail = (e as CustomEvent<{ playerId?: string }>).detail;
      if (detail?.playerId && detail.playerId !== playerId) {
        pauseAudio();
      }
    };
    window.addEventListener(AUDIO_PLAY_EVENT, onOtherPlay);
    return () => {
      window.removeEventListener(AUDIO_PLAY_EVENT, onOtherPlay);
    };
  }, [pauseAudio, playerId]);

  // Reset state whenever src changes & pause safely on unmount
  useEffect(() => {
    autoPlayAttemptedRef.current = false;
    setCurrentTime(0);
    setMediaDuration(0);
    setIsPlaying(false);
    setPlaybackError(null);

    const el = audioRef.current;
    if (autoPlay && el && !autoPlayAttemptedRef.current) {
      autoPlayAttemptedRef.current = true;
      window.dispatchEvent(
        new CustomEvent(AUDIO_PLAY_EVENT, { detail: { playerId } })
      );
      el.play()
        .then(() => {
          setIsPlaying(true);
          onPlayStateChange?.(true);
        })
        .catch(() => {
          // Mobile Safari may block delayed autoplay after async fetch; keep Play button visible.
          setIsPlaying(false);
        });
    }

    return () => {
      if (el) {
        el.pause();
      }
    };
  }, [src, autoPlay, onPlayStateChange, playerId]);

  return (
    <div
      className={`rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 ${className}`}
    >
      {/* Hidden native audio element driven strictly by our explicit cross-platform controls */}
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        playsInline
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setMediaDuration(d);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setMediaDuration(d);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onPlay={() => {
          setIsPlaying(true);
          onPlayStateChange?.(true);
        }}
        onPause={() => {
          setIsPlaying(false);
          onPlayStateChange?.(false);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          onPlayStateChange?.(false);
        }}
        onError={() => {
          setIsPlaying(false);
          setPlaybackError('خطا در پخش فایل صوتی.');
        }}
        className="hidden"
      />

      <div className="flex items-center gap-2.5" dir="ltr">
        {/* Primary Play / Pause button (always visible, large touch target) */}
        <button
          type="button"
          onClick={togglePlayPause}
          aria-label={isPlaying ? 'توقف موقت پخش صدا' : 'پخش صدا'}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-sky-600/40 ${
            isPlaying
              ? 'bg-sky-700 text-white hover:bg-sky-800'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          {isPlaying ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 fill-current ml-0.5" />
          )}
        </button>

        {/* Dedicated Stop button */}
        <button
          type="button"
          onClick={stopAudio}
          aria-label="توقف کامل پخش صدا"
          title="توقف کامل"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-red-50 hover:border-red-200 hover:text-red-700 focus:outline-none"
        >
          <Square className="h-3.5 w-3.5 fill-current" />
        </button>

        {/* Scrubber & Time Readout */}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="relative flex h-5 items-center">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-sky-700 transition-[width] duration-75"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.1}
              value={duration > 0 ? clampAudioTime(currentTime, duration) : 0}
              disabled={duration <= 0}
              onChange={handleSeek}
              aria-label="نوار زمان پخش صدا"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 tabular-nums">
            <span>{toPersianDigits(formatAudioDuration(currentTime))}</span>
            <span>
              {duration > 0
                ? toPersianDigits(formatAudioDuration(duration))
                : '--:--'}
            </span>
          </div>
        </div>
      </div>

      {playbackError && (
        <p className="mt-1.5 text-[11px] font-medium text-red-700" dir="rtl">
          {playbackError}
        </p>
      )}
    </div>
  );
}
