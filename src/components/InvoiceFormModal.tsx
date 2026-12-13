'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ImageOff, Loader2, Trash2, Upload, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { InvoiceFormPayload } from '../context/WorkspaceContext';
import type {
  Counterparty,
  ExpenseImageAttachment,
  Project,
  ProjectCurrency,
  TreasuryInvoice,
} from '../types/app';
import { getTodayJalali, normalizeDigits } from '../utils/jalali';
import {
  formatCurrencyValue,
  formatNumberFa,
  parseStrictNumericInput,
} from '../utils/pricing';
import {
  CONSTRUCTION_STAGE_OPTIONS,
  validateInvoiceInput,
} from '../utils/treasury';

interface InvoiceFormModalProps {
  open: boolean;
  projects?: Project[];
  counterparties?: Counterparty[];
  currency: ProjectCurrency;
  initialInvoice?: TreasuryInvoice | null;
  onClose: () => void;
  onSave: (payload: InvoiceFormPayload) => Promise<boolean>;
}

const MAX_IMAGES = 8;

export function InvoiceFormModal({
  open,
  projects = [],
  counterparties = [],
  currency,
  initialInvoice,
  onClose,
  onSave,
}: InvoiceFormModalProps) {
  const safeProjects = Array.isArray(projects) ? projects : [];
  const safeCounterparties = Array.isArray(counterparties) ? counterparties : [];
  const { getAuthHeaders } = useAuth();
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [title, setTitle] = useState('');
  const [supplierSelectionRaw, setSupplierSelectionRaw] = useState('');
  const [totalAmountRaw, setTotalAmountRaw] = useState('');
  const [issueDateJalali, setIssueDateJalali] = useState('');
  const [dueDateJalali, setDueDateJalali] = useState('');
  const [projectIdRaw, setProjectIdRaw] = useState('');
  const [constructionStage, setConstructionStage] = useState('');
  const [description, setDescription] = useState('');
  const [images, setImages] = useState<ExpenseImageAttachment[]>([]);

  const [s3Configured, setS3Configured] = useState<boolean | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedThumbKeys, setFailedThumbKeys] = useState<Record<string, boolean>>(
    {}
  );

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sessionUploadedKeysRef = useRef<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    sessionUploadedKeysRef.current = [];
    setFailedThumbKeys({});
    setUploadError(null);
    setError(null);
    const today = getTodayJalali();

    if (initialInvoice) {
      setInvoiceNumber(initialInvoice.invoiceNumber);
      setTitle(initialInvoice.title);
      if (initialInvoice.supplierId !== null) {
        setSupplierSelectionRaw(String(initialInvoice.supplierId));
      } else if (initialInvoice.supplierName) {
        const matched = safeCounterparties.find(
          (cp) => cp.fullName === initialInvoice.supplierName
        );
        setSupplierSelectionRaw(matched ? String(matched.id) : '__legacy__');
      } else {
        setSupplierSelectionRaw('');
      }
      setTotalAmountRaw(String(initialInvoice.totalAmount));
      setIssueDateJalali(initialInvoice.issueDateJalali);
      setDueDateJalali(initialInvoice.dueDateJalali);
      setProjectIdRaw(
        initialInvoice.projectId !== null
          ? String(initialInvoice.projectId)
          : ''
      );
      setConstructionStage(initialInvoice.constructionStage);
      setDescription(initialInvoice.description);
      setImages(
        Array.isArray(initialInvoice.images) ? initialInvoice.images : []
      );
    } else {
      setInvoiceNumber('');
      setTitle('');
      setSupplierSelectionRaw('');
      setTotalAmountRaw('');
      setIssueDateJalali(today);
      setDueDateJalali(today);
      setProjectIdRaw('');
      setConstructionStage('');
      setDescription('');
      setImages([]);
    }
  }, [open, initialInvoice, counterparties]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch('/api/treasury/uploads?status=1', {
      credentials: 'include',
      headers: getAuthHeaders(),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.configured === 'boolean') {
          setS3Configured(data.configured);
        }
      })
      .catch(() => {
        if (!cancelled) setS3Configured(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, getAuthHeaders]);

  if (!open) return null;

  const parsedAmount = totalAmountRaw.trim()
    ? parseStrictNumericInput(totalAmountRaw)
    : null;

  const handleCloseWithCleanup = () => {
    const unsavedKeys = [...sessionUploadedKeysRef.current];
    sessionUploadedKeysRef.current = [];
    if (unsavedKeys.length > 0) {
      unsavedKeys.forEach((key) => {
        fetch('/api/treasury/uploads', {
          method: 'DELETE',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          body: JSON.stringify({ key }),
        }).catch(() => {});
      });
    }
    onClose();
  };

  const handleFilesSelected = async (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    setUploadError(null);

    const remainingSlots = MAX_IMAGES - images.length;
    if (remainingSlots <= 0) {
      setUploadError(
        `حداکثر ${formatNumberFa(MAX_IMAGES)} سند تصویری برای هر فاکتور مجاز است.`
      );
      return;
    }

    const files = Array.from(filesList).slice(0, remainingSlots);
    setUploading(true);

    try {
      for (const file of files) {
        if (file.size > 5 * 1024 * 1024) {
          setUploadError(`حجم فایل «${file.name}» بیش از ۵ مگابایت است.`);
          continue;
        }
        const formData = new FormData();
        formData.append('file', file);

        const res = await fetch('/api/treasury/uploads', {
          method: 'POST',
          credentials: 'include',
          headers: getAuthHeaders(),
          body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setUploadError(data.error || 'بارگذاری سند در فضای S3 انجام نشد.');
          if (res.status === 503) {
            setS3Configured(false);
            break;
          }
          continue;
        }
        if (data.image) {
          const uploaded = data.image as ExpenseImageAttachment;
          sessionUploadedKeysRef.current.push(uploaded.key);
          setImages((prev) => [...prev, uploaded]);
        }
      }
    } catch {
      setUploadError('خطا در برقراری ارتباط برای بارگذاری سند.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleRemoveImage = (targetKey: string) => {
    setImages((prev) => prev.filter((img) => img.key !== targetKey));
    const idx = sessionUploadedKeysRef.current.indexOf(targetKey);
    if (idx >= 0) {
      sessionUploadedKeysRef.current.splice(idx, 1);
      fetch('/api/treasury/uploads', {
        method: 'DELETE',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ key: targetKey }),
      }).catch(() => {});
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (parsedAmount === null) {
      setError('مبلغ کل فاکتور یا قرارداد را به‌صورت عددی معتبر وارد کنید.');
      return;
    }

    let supplierId: number | null = null;
    let supplierName = '';
    if (
      supplierSelectionRaw === '__legacy__' &&
      initialInvoice?.supplierName
    ) {
      supplierName = initialInvoice.supplierName;
    } else if (supplierSelectionRaw) {
      const matched = safeCounterparties.find(
        (cp) => String(cp.id) === supplierSelectionRaw
      );
      if (matched) {
        supplierId = matched.id;
        supplierName = matched.fullName;
      }
    }

    const validation = validateInvoiceInput({
      invoiceNumber,
      title,
      supplierId,
      supplierName,
      totalAmount: parsedAmount,
      issueDateJalali,
      dueDateJalali,
      projectId: projectIdRaw ? Number(projectIdRaw) : null,
      constructionStage,
      description,
      images,
    });

    if (!validation.valid || !validation.data) {
      setError(validation.error || 'اطلاعات فاکتور معتبر نیست.');
      return;
    }

    setSaving(true);
    const ok = await onSave(validation.data);
    setSaving(false);

    if (ok) {
      sessionUploadedKeysRef.current = [];
      onClose();
    } else {
      setError('ذخیرهٔ فاکتور یا قرارداد انجام نشد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-form-modal-title"
    >
      <div className="my-6 w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h2
              id="invoice-form-modal-title"
              className="text-lg font-bold text-slate-900"
            >
              {initialInvoice
                ? 'ویرایش فاکتور / قرارداد پرداخت مرحله‌ای'
                : 'ثبت فاکتور یا قرارداد جدید'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              پس از ثبت فاکتور، می‌توانید پرداخت‌های مرحله‌ای (نقدی، حواله از حساب بانکی یا چک) را روی آن ثبت و باقیمانده بدهی را دنبال کنید.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseWithCleanup}
            aria-label="بستن فرم فاکتور"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          {/* Title & Invoice # */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="inv-title"
                className="block text-xs font-semibold text-slate-700"
              >
                عنوان فاکتور یا قرارداد <span className="text-red-600">*</span>
              </label>
              <input
                id="inv-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: قرارداد سفت‌کاری طبقه ۱ تا ۳، خرید ۴۰ تن میلگرد"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label
                htmlFor="inv-number"
                className="block text-xs font-semibold text-slate-700"
              >
                شماره فاکتور / قرارداد
              </label>
              <input
                id="inv-number"
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(normalizeDigits(e.target.value))}
                placeholder="اختیاری (مثال: F-1405-12)"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Supplier Select & Total Amount */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="inv-supplier"
                className="block text-xs font-semibold text-slate-700"
              >
                انتخاب تأمین‌کننده / پیمانکار (طرف‌حساب){' '}
                <span className="text-red-600">*</span>
              </label>
              <select
                id="inv-supplier"
                value={supplierSelectionRaw}
                onChange={(e) => setSupplierSelectionRaw(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="">
                  {safeCounterparties.length === 0
                    ? 'ابتدا طرف‌حساب را در بخش طرف‌حساب‌ها بسازید...'
                    : 'طرف‌حساب را انتخاب کنید...'}
                </option>
                {initialInvoice &&
                  initialInvoice.supplierId === null &&
                  initialInvoice.supplierName &&
                  !safeCounterparties.some(
                    (c) => c.fullName === initialInvoice.supplierName
                  ) && (
                    <option value="__legacy__">
                      {initialInvoice.supplierName} (ثبت‌شده قبلی)
                    </option>
                  )}
                {safeCounterparties.map((cp) => (
                  <option key={cp.id} value={cp.id}>
                    {cp.fullName}
                    {cp.categoryName ? ` (${cp.categoryName})` : ''}
                  </option>
                ))}
              </select>
              {safeCounterparties.length === 0 && (
                <p className="mt-1 text-[11px] text-amber-800">
                  برای انتخاب تأمین‌کننده یا پیمانکار، ابتدا در بخش «طرف‌حساب‌ها و همکاران» آن را ثبت کنید.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="inv-total"
                className="block text-xs font-semibold text-slate-700"
              >
                مبلغ کل تعهد ({currency}) <span className="text-red-600">*</span>
              </label>
              <input
                id="inv-total"
                type="text"
                inputMode="decimal"
                value={totalAmountRaw}
                onChange={(e) => setTotalAmountRaw(normalizeDigits(e.target.value))}
                placeholder="مثال: 650000000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
              {parsedAmount !== null && parsedAmount > 0 && (
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {formatCurrencyValue(parsedAmount, currency)}
                </p>
              )}
            </div>
          </div>

          {/* Dates */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="inv-issue-date"
                className="block text-xs font-semibold text-slate-700"
              >
                تاریخ صدور / عقد قرارداد (شمسی){' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="inv-issue-date"
                type="text"
                value={issueDateJalali}
                onChange={(e) =>
                  setIssueDateJalali(normalizeDigits(e.target.value))
                }
                placeholder="1405/09/10"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="inv-due-date"
                className="block text-xs font-semibold text-slate-700"
              >
                موعد هدف / سررسید تسویه کامل (شمسی){' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="inv-due-date"
                type="text"
                value={dueDateJalali}
                onChange={(e) => setDueDateJalali(normalizeDigits(e.target.value))}
                placeholder="1405/10/25"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Project & Stage */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="inv-project"
                className="block text-xs font-semibold text-slate-700"
              >
                پروژه مرتبط (اختیاری)
              </label>
              <select
                id="inv-project"
                value={projectIdRaw}
                onChange={(e) => setProjectIdRaw(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="">عمومی (مربوط به کل سازنده)</option>
                {safeProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-stage"
                className="block text-xs font-semibold text-slate-700"
              >
                مرحله ساخت / بخش هزینه
              </label>
              <input
                id="inv-stage"
                type="text"
                list="inv-stage-options"
                value={constructionStage}
                onChange={(e) => setConstructionStage(e.target.value)}
                placeholder="مثال: سازه و اسکلت، فونداسیون..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
              />
              <datalist id="inv-stage-options">
                {CONSTRUCTION_STAGE_OPTIONS.map((st) => (
                  <option key={st} value={st} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label
              htmlFor="inv-desc"
              className="block text-xs font-semibold text-slate-700"
            >
              شرح و شرایط قرارداد / فاکتور
            </label>
            <textarea
              id="inv-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="مفاد پیش‌پرداخت، حسن انجام کار، یا توضیحات تحویل کالا..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none"
            />
          </div>

          {/* S3 Document Attachments */}
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  تصویر فاکتور، پیش‌فاکتور یا قرارداد (فضای ابری S3)
                </div>
                <p className="text-[11px] text-slate-500">
                  فرمت‌های مجاز: JPG، PNG، WebP (حداکثر ۵ مگابایت برای هر فایل)
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => handleFilesSelected(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploading || images.length >= MAX_IMAGES}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {uploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  {uploading ? 'در حال بارگذاری...' : 'افزودن تصویر سند'}
                </button>
              </div>
            </div>

            {s3Configured === false && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-[11px] text-amber-900">
                فضای ذخیره‌سازی S3 هنوز روی سرور پیکربندی نشده است؛ ثبت اطلاعات متنی فاکتور همچنان بدون تصویر امکان‌پذیر است.
              </div>
            )}

            {uploadError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-[11px] text-red-800">
                {uploadError}
              </div>
            )}

            {images.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {images.map((img) => (
                  <div
                    key={img.key}
                    className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                  >
                    <div className="aspect-square w-full bg-slate-100">
                      {failedThumbKeys[img.key] ? (
                        <div className="flex h-full w-full items-center justify-center text-slate-400">
                          <ImageOff className="h-5 w-5" />
                        </div>
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={img.url}
                          alt={img.fileName}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedThumbKeys((prev) => ({
                              ...prev,
                              [img.key]: true,
                            }))
                          }
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveImage(img.key)}
                      aria-label={`حذف تصویر ${img.fileName}`}
                      className="absolute left-1.5 top-1.5 rounded-md bg-slate-900/75 p-1 text-white hover:bg-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={handleCloseWithCleanup}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {saving
                ? 'در حال ذخیره...'
                : initialInvoice
                  ? 'ذخیره تغییرات فاکتور'
                  : 'ثبت فاکتور / قرارداد'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
