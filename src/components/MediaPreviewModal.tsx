'use client';

import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  HardDrive,
  ImageOff,
  Loader2,
  Save,
  Share2,
  X,
} from 'lucide-react';
import type { ProjectMediaItem } from '../types/app';
import { formatJalaliDisplay } from '../utils/jalali';
import { formatNumberFa } from '../utils/pricing';
import { formatFileSizeFa, getMediaCategoryLabel } from '../utils/projectMedia';

interface MediaPreviewModalProps {
  open: boolean;
  item: ProjectMediaItem | null;
  previewSiblings: ProjectMediaItem[];
  onSelectSibling: (item: ProjectMediaItem) => void;
  onClose: () => void;
  onDownload: (item: ProjectMediaItem) => void;
  onShare: (item: ProjectMediaItem) => void;
  onEditMetadata: (item: ProjectMediaItem) => void;
  onSaveTextContent: (
    item: ProjectMediaItem,
    nextContent: string
  ) => Promise<boolean>;
  buildFileUrl?: (item: ProjectMediaItem) => string;
  authHeaders?: Record<string, string>;
  canEdit?: boolean;
  showShareButton?: boolean;
}

interface ParsedSheetData {
  name: string;
  rows: string[][];
}

export function MediaPreviewModal({
  open,
  item,
  previewSiblings,
  onSelectSibling,
  onClose,
  onDownload,
  onShare,
  onEditMetadata,
  onSaveTextContent,
  buildFileUrl,
  authHeaders,
  canEdit = true,
  showShareButton = true,
}: MediaPreviewModalProps) {
  const [loadingContent, setLoadingContent] = useState(false);
  const [contentError, setContentError] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);

  // Excel preview state
  const [sheets, setSheets] = useState<ParsedSheetData[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);

  // Text preview & inline edit state
  const [textContent, setTextContent] = useState('');
  const [editingText, setEditingText] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [savingText, setSavingText] = useState(false);

  const fileUrl = item
    ? buildFileUrl
      ? buildFileUrl(item)
      : `/api/projects/${item.projectId}/media/${item.id}/file`
    : '';

  const currentIdx = useMemo(() => {
    if (!item) return -1;
    return previewSiblings.findIndex((s) => s.id === item.id);
  }, [item, previewSiblings]);

  useEffect(() => {
    if (!open || !item || item.kind !== 'file') return;

    setImageError(false);
    setContentError(null);
    setSheets([]);
    setActiveSheetIdx(0);
    setTextContent('');
    setEditingText(false);
    setDraftText('');

    const controller = new AbortController();

    const loadStructuredContent = async () => {
      if (item.fileCategory === 'spreadsheet') {
        setLoadingContent(true);
        try {
          const res = await fetch(fileUrl, {
            credentials: 'include',
            cache: 'no-store',
            headers: authHeaders,
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error('خطا در بارگذاری فایل اکسل برای پیش‌نمایش.');
          }
          const arrayBuffer = await res.arrayBuffer();
          const wb = XLSX.read(arrayBuffer, { type: 'array', raw: false });
          const parsedSheets: ParsedSheetData[] = wb.SheetNames.map((name) => {
            const sheet = wb.Sheets[name];
            const rawMatrix = sheet
              ? XLSX.utils.sheet_to_json<unknown[]>(sheet, {
                  header: 1,
                  defval: '',
                  raw: false,
                })
              : [];
            const rows = rawMatrix
              .slice(0, 300)
              .map((row) =>
                Array.isArray(row)
                  ? row.slice(0, 30).map((cell) => String(cell ?? ''))
                  : []
              );
            return { name, rows };
          });
          setSheets(parsedSheets);
          setActiveSheetIdx(0);
        } catch (err) {
          if (!controller.signal.aborted) {
            setContentError(
              err instanceof Error
                ? err.message
                : 'امکان خواندن این فایل جدول وجود ندارد.'
            );
          }
        } finally {
          if (!controller.signal.aborted) {
            setLoadingContent(false);
          }
        }
      } else if (item.extension === 'txt') {
        setLoadingContent(true);
        try {
          const res = await fetch(fileUrl, {
            credentials: 'include',
            cache: 'no-store',
            headers: authHeaders,
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error('خطا در بارگذاری محتوای متنی فایل.');
          }
          const txt = await res.text();
          setTextContent(txt);
          setDraftText(txt);
        } catch (err) {
          if (!controller.signal.aborted) {
            setContentError(
              err instanceof Error
                ? err.message
                : 'خواندن محتوای متنی با خطا روبه‌رو شد.'
            );
          }
        } finally {
          if (!controller.signal.aborted) {
            setLoadingContent(false);
          }
        }
      }
    };

    void loadStructuredContent();
    return () => controller.abort();
  }, [open, item, fileUrl, authHeaders]);

  useEffect(() => {
    if (!open || !item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (
        e.key === 'ArrowRight' &&
        previewSiblings.length > 1 &&
        currentIdx >= 0 &&
        !editingText
      ) {
        const prev =
          previewSiblings[
            (currentIdx - 1 + previewSiblings.length) % previewSiblings.length
          ];
        if (prev) onSelectSibling(prev);
      } else if (
        e.key === 'ArrowLeft' &&
        previewSiblings.length > 1 &&
        currentIdx >= 0 &&
        !editingText
      ) {
        const next =
          previewSiblings[(currentIdx + 1) % previewSiblings.length];
        if (next) onSelectSibling(next);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, item, previewSiblings, currentIdx, editingText, onClose, onSelectSibling]);

  if (!open || !item) return null;

  const activeSheet = sheets[activeSheetIdx] ?? null;

  const handleSaveText = async () => {
    setSavingText(true);
    setContentError(null);
    const ok = await onSaveTextContent(item, draftText);
    setSavingText(false);
    if (ok) {
      setTextContent(draftText);
      setEditingText(false);
    } else {
      setContentError('ذخیره تغییرات متن با خطا روبه‌رو شد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center overflow-hidden bg-slate-950/75 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-preview-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[calc(100dvh-1rem)] sm:max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-3.5 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <h2
              id="media-preview-title"
              className="truncate text-sm font-bold text-slate-900 sm:text-base"
            >
              {item.name}
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
              <span>{getMediaCategoryLabel(item.fileCategory)}</span>
              {item.extension && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="uppercase">{item.extension}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatFileSizeFa(item.sizeBytes)}</span>
              <span aria-hidden="true">·</span>
              <span>{formatJalaliDisplay(item.dateJalali)}</span>
              {item.uploadedByName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{item.uploadedByName}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canEdit && (
              <button
                type="button"
                onClick={() => onEditMetadata(item)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ویرایش</span>
              </button>
            )}
            {showShareButton && (
              <button
                type="button"
                onClick={() => onShare(item)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">اشتراک‌گذاری</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onDownload(item)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>دانلود</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن پیش‌نمایش"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Optional Description Banner */}
        {item.description && (
          <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs leading-5 text-slate-700 sm:px-5">
            {item.description}
          </div>
        )}

        {/* Preview Canvas */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain bg-slate-100/80 p-3 sm:p-5">
          {loadingContent ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-slate-600">
              <Loader2 className="h-7 w-7 animate-spin text-slate-700" />
              <span className="text-xs font-medium">
                در حال آماده‌سازی پیش‌نمایش فایل...
              </span>
            </div>
          ) : contentError ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-14 text-center">
              <div className="text-sm font-semibold text-red-700">
                {contentError}
              </div>
              <button
                type="button"
                onClick={() => onDownload(item)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Download className="h-4 w-4" />
                دانلود مستقیم فایل
              </button>
            </div>
          ) : item.fileCategory === 'image' ? (
            <div className="flex flex-1 items-center justify-center">
              {imageError ? (
                <div className="flex flex-col items-center gap-2 text-slate-500">
                  <ImageOff className="h-10 w-10" />
                  <span className="text-xs font-medium">
                    بارگذاری تصویر با خطا روبه‌رو شد.
                  </span>
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={fileUrl}
                  alt={item.name}
                  onError={() => setImageError(true)}
                  className="max-h-[58dvh] sm:max-h-[64dvh] max-w-full rounded-xl border border-slate-200 bg-white object-contain shadow-sm"
                />
              )}
            </div>
          ) : item.fileCategory === 'pdf' ? (
            <div className="flex flex-1 flex-col gap-2">
              <iframe
                title={item.name}
                src={fileUrl}
                className="h-[56dvh] sm:h-[62dvh] w-full rounded-xl border border-slate-200 bg-white"
              />
            </div>
          ) : item.fileCategory === 'spreadsheet' ? (
            <div className="flex flex-1 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {sheets.map((s, idx) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => setActiveSheetIdx(idx)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        idx === activeSheetIdx
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {s.name}
                    </button>
                  ))}
                </div>
                {activeSheet && (
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    نمایش {formatNumberFa(activeSheet.rows.length)} ردیف
                  </span>
                )}
              </div>

              {!activeSheet || activeSheet.rows.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  این برگه داده‌ای ندارد.
                </div>
              ) : (
                <div className="max-h-[54vh] overflow-auto rounded-lg border border-slate-200">
                  <table className="min-w-full border-collapse text-right text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-100 text-slate-800">
                      <tr>
                        <th className="w-10 border-b border-l border-slate-200 px-2.5 py-2 text-center font-semibold text-slate-500 tabular-nums">
                          #
                        </th>
                        {activeSheet.rows[0].map((cell, cIdx) => (
                          <th
                            key={cIdx}
                            className="border-b border-l border-slate-200 px-3 py-2 font-bold whitespace-nowrap"
                          >
                            {cell || `ستون ${formatNumberFa(cIdx + 1)}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeSheet.rows.slice(1).map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50/80">
                          <td className="border-l border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-center text-slate-400 tabular-nums">
                            {formatNumberFa(rIdx + 1)}
                          </td>
                          {activeSheet.rows[0].map((_, cIdx) => (
                            <td
                              key={cIdx}
                              className="border-l border-slate-100 px-3 py-1.5 text-slate-800 whitespace-nowrap tabular-nums"
                            >
                              {row[cIdx] ?? ''}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : item.extension === 'txt' ? (
            <div className="flex flex-1 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <FileText className="h-4 w-4 text-sky-700" />
                  <span>محتوای فایل متنی ({item.fileName})</span>
                </div>
                {canEdit &&
                  (editingText ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftText(textContent);
                          setEditingText(false);
                        }}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        انصراف
                      </button>
                      <button
                        type="button"
                        disabled={savingText}
                        onClick={handleSaveText}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Save className="h-3.5 w-3.5" />
                        {savingText ? 'در حال ذخیره...' : 'ذخیره تغییرات'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftText(textContent);
                        setEditingText(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      ویرایش متن
                    </button>
                  ))}
              </div>

              {editingText ? (
                <textarea
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  rows={14}
                  className="w-full flex-1 rounded-lg border border-slate-300 p-3 text-sm leading-6 text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              ) : (
                <pre className="max-h-[54vh] flex-1 overflow-auto whitespace-pre-wrap break-words font-sans text-sm leading-7 text-slate-800">
                  {textContent || '—'}
                </pre>
              )}
            </div>
          ) : item.fileCategory === 'audio' ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-xl border border-slate-200 bg-white p-8">
              <div className="text-sm font-semibold text-slate-800">
                {item.fileName}
              </div>
              <audio controls src={fileUrl} className="w-full max-w-lg" />
            </div>
          ) : item.fileCategory === 'video' ? (
            <div className="flex flex-1 items-center justify-center">
              <video
                controls
                src={fileUrl}
                className="max-h-[62vh] w-full rounded-xl bg-black"
              />
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white p-8 text-center">
              <HardDrive className="h-10 w-10 text-slate-400" />
              <div className="text-sm font-bold text-slate-900">
                {item.fileName || item.name}
              </div>
              <p className="max-w-md text-xs leading-6 text-slate-500">
                پیش‌نمایش مستقیم در مرورگر برای این فرمت (.{item.extension || 'file'}) پشتیبانی نمی‌شود. می‌توانید فایل را دانلود کنید یا با دیگران به اشتراک بگذارید.
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onDownload(item)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-4 w-4" />
                  دانلود فایل
                </button>
                {showShareButton && (
                  <button
                    type="button"
                    onClick={() => onShare(item)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Share2 className="h-4 w-4" />
                    اشتراک‌گذاری
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer navigation across files */}
        {previewSiblings.length > 1 && currentIdx >= 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 sm:px-5">
            <button
              type="button"
              onClick={() => {
                const prev =
                  previewSiblings[
                    (currentIdx - 1 + previewSiblings.length) %
                      previewSiblings.length
                  ];
                if (prev) onSelectSibling(prev);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
              فایل قبلی
            </button>
            <span className="tabular-nums">
              {formatNumberFa(currentIdx + 1)} از{' '}
              {formatNumberFa(previewSiblings.length)}
            </span>
            <button
              type="button"
              onClick={() => {
                const next =
                  previewSiblings[(currentIdx + 1) % previewSiblings.length];
                if (next) onSelectSibling(next);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
            >
              فایل بعدی
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
