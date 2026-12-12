'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, RotateCcw, Square, Trash2, Upload } from 'lucide-react';
import {
  formatAudioDuration,
  mapMicrophoneErrorToPersian,
  MAX_REPORT_AUDIO_BYTES,
  sanitizeAudioMimeType,
} from '../utils/dailyReport';
import { toPersianDigits } from '../utils/jalali';

export interface RecordedAudioPayload {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  fileName: string;
}

interface VoiceRecorderFieldProps {
  value: RecordedAudioPayload | null;
  onChange: (next: RecordedAudioPayload | null) => void;
  disabled?: boolean;
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

export function VoiceRecorderField({
  value,
  onChange,
  disabled = false,
}: VoiceRecorderFieldProps) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startMsRef = useRef<number>(0);

  useEffect(() => {
    if (!value) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(value.blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopTimerAndTracks = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const startRecording = async () => {
    setMicError(null);
    if (
      typeof window !== 'undefined' &&
      window.isSecureContext === false
    ) {
      setMicError(
        'ضبط صدا فقط در اتصال امن (HTTPS یا localhost) فعال است. می‌توانید فایل صوتی آماده را بارگذاری کنید.'
      );
      return;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicError(
        'مرورگر فعلی از ضبط مستقیم صدا پشتیبانی نمی‌کند. می‌توانید فایل صوتی را بارگذاری کنید.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredMime = pickRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      chunksRef.current = [];
      startMsRef.current = Date.now();
      setElapsedSec(0);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        stopTimerAndTracks();
        setRecording(false);
        setMicError('هنگام ضبط صدا خطایی رخ داد. لطفاً دوباره امتحان کنید.');
      };

      recorder.onstop = () => {
        stopTimerAndTracks();
        setRecording(false);
        const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
        const cleanMime = sanitizeAudioMimeType(rawMime) ?? 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        chunksRef.current = [];

        if (blob.size === 0) {
          setMicError('صدایی ضبط نشد. لطفاً میکروفون را بررسی کرده و دوباره تلاش کنید.');
          return;
        }
        if (blob.size > MAX_REPORT_AUDIO_BYTES) {
          setMicError('حجم صدای ضبط‌شده از حد مجاز (۱۵ مگابایت) بیشتر است.');
          return;
        }

        const durationSec = Math.max(
          1,
          Math.round((Date.now() - startMsRef.current) / 1000)
        );
        onChange({
          blob,
          mimeType: cleanMime,
          durationSec,
          fileName: `voice-report.${cleanMime === 'audio/mp4' ? 'm4a' : cleanMime === 'audio/ogg' ? 'ogg' : 'webm'}`,
        });
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      timerRef.current = setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startMsRef.current) / 1000));
      }, 300);
    } catch (err) {
      stopTimerAndTracks();
      setRecording(false);
      let permissionState: 'granted' | 'denied' | 'prompt' | 'unknown' = 'unknown';
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
          permissionState = status.state;
        }
      } catch {
        permissionState = 'unknown';
      }
      const isInIframe =
        typeof window !== 'undefined' && window.self !== window.top;
      const errorName =
        err instanceof Error ? err.name : typeof err === 'object' && err && 'name' in err ? String((err as { name: unknown }).name) : '';
      const errorMessage =
        err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
      setMicError(
        mapMicrophoneErrorToPersian({
          errorName,
          errorMessage,
          permissionState,
          isInIframe,
        })
      );
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopTimerAndTracks();
      setRecording(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setMicError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_REPORT_AUDIO_BYTES) {
      setMicError('حجم فایل صوتی نباید بیشتر از ۱۵ مگابایت باشد.');
      return;
    }

    const cleanMime =
      sanitizeAudioMimeType(file.type) ||
      (file.name.toLowerCase().endsWith('.mp3')
        ? 'audio/mpeg'
        : file.name.toLowerCase().endsWith('.m4a')
          ? 'audio/mp4'
          : file.name.toLowerCase().endsWith('.ogg')
            ? 'audio/ogg'
            : file.name.toLowerCase().endsWith('.wav')
              ? 'audio/wav'
              : file.name.toLowerCase().endsWith('.webm')
                ? 'audio/webm'
                : null);

    if (!cleanMime) {
      setMicError(
        'فرمت فایل انتخاب‌شده پشتیبانی نمی‌شود. از WebM، MP3، M4A، OGG یا WAV استفاده کنید.'
      );
      return;
    }

    onChange({
      blob: file,
      mimeType: cleanMime,
      durationSec: 0,
      fileName: file.name,
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:p-5 space-y-3.5">
      {recording ? (
        <div className="flex flex-col items-center justify-center text-center py-2 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold text-red-700 tabular-nums">
            <span className="h-2 w-2 rounded-full bg-red-600 animate-pulse" />
            در حال ضبط · {toPersianDigits(formatAudioDuration(elapsedSec))}
          </div>

          <button
            type="button"
            onClick={stopRecording}
            disabled={disabled}
            className="group flex flex-col items-center gap-2 focus:outline-none disabled:opacity-50"
          >
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-red-600 text-white ring-4 ring-red-100 transition-transform group-hover:bg-red-700 group-active:scale-95">
              <Square className="h-7 w-7 fill-current" />
            </span>
            <span className="text-xs font-bold text-red-700">
              توقف و ذخیره ضبط
            </span>
          </button>
        </div>
      ) : value && previewUrl ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-900">
              صدای گزارش آماده ارسال است
            </div>
            {value.durationSec > 0 && (
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                مدت: {toPersianDigits(formatAudioDuration(value.durationSec))}
              </span>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <audio
              controls
              preload="metadata"
              src={previewUrl}
              className="h-10 w-full"
            />
          </div>

          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <button
              type="button"
              onClick={startRecording}
              disabled={disabled}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ضبط مجدد
            </button>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0">
              <Upload className="h-3.5 w-3.5" />
              <span>انتخاب فایل دیگر</span>
              <input
                type="file"
                accept="audio/*,.webm,.mp3,.m4a,.ogg,.wav"
                onChange={handleFileUpload}
                disabled={disabled}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={() => onChange(null)}
              disabled={disabled}
              aria-label="حذف صدای ضبط‌شده"
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              حذف صدا
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center text-center py-2 space-y-3">
          <button
            type="button"
            onClick={startRecording}
            disabled={disabled}
            className="group flex flex-col items-center gap-2.5 focus:outline-none disabled:opacity-50"
          >
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-900 text-white ring-4 ring-slate-200 transition-transform group-hover:bg-slate-800 group-active:scale-95">
              <Mic className="h-8 w-8" />
            </span>
            <span className="text-sm font-bold text-slate-900">
              شروع ضبط صدا
            </span>
          </button>

          <p className="text-[11px] text-slate-500 max-w-xs">
            برای ثبت گزارش صوتی دکمه را لمس کنید؛ متن و خلاصه به‌صورت خودکار در سرور آماده می‌شوند.
          </p>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0">
            <Upload className="h-3.5 w-3.5" />
            <span>بارگذاری فایل صوتی</span>
            <input
              type="file"
              accept="audio/*,.webm,.mp3,.m4a,.ogg,.wav"
              onChange={handleFileUpload}
              disabled={disabled}
              className="sr-only"
            />
          </label>
        </div>
      )}

      {micError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {micError}
        </div>
      )}
    </div>
  );
}

