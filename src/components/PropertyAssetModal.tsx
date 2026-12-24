'use client';

import React, { useEffect, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import type {
  ProjectCurrency,
  PropertyAsset,
  PropertyAssetType,
} from '../types/app';
import { parseStrictNumericInput } from '../utils/pricing';
import {
  isRealEstatePropertyType,
  PROPERTY_TYPE_DEFINITIONS,
  validatePropertyAssetInput,
} from '../utils/properties';
import { JalaliDatePicker } from './JalaliDatePicker';
import { PriceNumberInput } from './PriceNumberInput';

interface PropertyAssetModalProps {
  open: boolean;
  initialAsset: PropertyAsset | null;
  currency: ProjectCurrency;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>) => Promise<string | null>;
}

export function PropertyAssetModal({
  open,
  initialAsset,
  currency,
  onClose,
  onSave,
}: PropertyAssetModalProps) {
  const [type, setType] = useState<PropertyAssetType>('land');
  const [title, setTitle] = useState('');
  const [estimatedTotalValue, setEstimatedTotalValue] = useState('');
  const [purchaseValue, setPurchaseValue] = useState('');
  const [areaSqm, setAreaSqm] = useState('');
  const [usefulAreaSqm, setUsefulAreaSqm] = useState('');
  const [weightGrams, setWeightGrams] = useState('');
  const [karat, setKarat] = useState('18');
  const [coinCount, setCoinCount] = useState('');
  const [currencyAmount, setCurrencyAmount] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unitLabel, setUnitLabel] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [floorsOrUnitNo, setFloorsOrUnitNo] = useState('');
  const [documentStatus, setDocumentStatus] = useState('');
  const [locationOrHolder, setLocationOrHolder] = useState('');
  const [acquisitionDateJalali, setAcquisitionDateJalali] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialAsset) {
      setType(initialAsset.type);
      setTitle(initialAsset.title);
      setEstimatedTotalValue(String(initialAsset.estimatedTotalValue ?? ''));
      setPurchaseValue(
        initialAsset.purchaseValue !== null ? String(initialAsset.purchaseValue) : ''
      );
      setAreaSqm(initialAsset.areaSqm !== null ? String(initialAsset.areaSqm) : '');
      setUsefulAreaSqm(
        initialAsset.usefulAreaSqm !== null ? String(initialAsset.usefulAreaSqm) : ''
      );
      setWeightGrams(
        initialAsset.weightGrams !== null ? String(initialAsset.weightGrams) : ''
      );
      setKarat(initialAsset.karat !== null ? String(initialAsset.karat) : '18');
      setCoinCount(
        initialAsset.coinCount !== null ? String(initialAsset.coinCount) : ''
      );
      setCurrencyAmount(
        initialAsset.currencyAmount !== null
          ? String(initialAsset.currencyAmount)
          : ''
      );
      setQuantity(
        initialAsset.quantity !== null ? String(initialAsset.quantity) : ''
      );
      setUnitLabel(initialAsset.unitLabel ?? '');
      setUnitPrice(
        initialAsset.unitPrice !== null ? String(initialAsset.unitPrice) : ''
      );
      setFloorsOrUnitNo(initialAsset.floorsOrUnitNo ?? '');
      setDocumentStatus(initialAsset.documentStatus ?? '');
      setLocationOrHolder(initialAsset.locationOrHolder ?? '');
      setAcquisitionDateJalali(initialAsset.acquisitionDateJalali ?? '');
      setNotes(initialAsset.notes ?? '');
    } else {
      setType('land');
      setTitle('');
      setEstimatedTotalValue('');
      setPurchaseValue('');
      setAreaSqm('');
      setUsefulAreaSqm('');
      setWeightGrams('');
      setKarat('18');
      setCoinCount('');
      setCurrencyAmount('');
      setQuantity('');
      setUnitLabel('');
      setUnitPrice('');
      setFloorsOrUnitNo('');
      setDocumentStatus('');
      setLocationOrHolder('');
      setAcquisitionDateJalali('');
      setNotes('');
    }
    setSaving(false);
    setError(null);
  }, [open, initialAsset]);

  if (!open) return null;

  const isRealEstate = isRealEstatePropertyType(type);
  const currencySuffix =
    currency && currency !== 'تعیین‌نشده' ? ` (${currency})` : '';

  const computePrimaryQuantityForCalc = (): number | null => {
    if (isRealEstate) {
      const n = Number(areaSqm);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    if (type === 'gold') {
      const w = Number(weightGrams);
      if (Number.isFinite(w) && w > 0) return w;
      const c = Number(coinCount);
      return Number.isFinite(c) && c > 0 ? c : null;
    }
    if (type === 'dollar') {
      const d = Number(currencyAmount);
      return Number.isFinite(d) && d > 0 ? d : null;
    }
    const q = Number(quantity);
    return Number.isFinite(q) && q > 0 ? q : null;
  };

  const handleCalculateTotalFromUnitPrice = () => {
    const qty = computePrimaryQuantityForCalc();
    const rate = unitPrice.trim() ? parseStrictNumericInput(unitPrice) : null;
    if (!qty || rate === null || rate <= 0) return;
    setEstimatedTotalValue(String(Math.round(qty * rate)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload: Record<string, unknown> = {
      type,
      title,
      estimatedTotalValue:
        estimatedTotalValue.trim() === ''
          ? NaN
          : (parseStrictNumericInput(estimatedTotalValue) ?? NaN),
      purchaseValue:
        purchaseValue.trim() === ''
          ? null
          : (parseStrictNumericInput(purchaseValue) ?? NaN),
      areaSqm: areaSqm === '' ? null : Number(areaSqm),
      usefulAreaSqm: usefulAreaSqm === '' ? null : Number(usefulAreaSqm),
      weightGrams: weightGrams === '' ? null : Number(weightGrams),
      karat: karat === '' ? null : Number(karat),
      coinCount: coinCount === '' ? null : Number(coinCount),
      currencyAmount: currencyAmount === '' ? null : Number(currencyAmount),
      quantity: quantity === '' ? null : Number(quantity),
      unitLabel,
      unitPrice:
        unitPrice.trim() === ''
          ? null
          : (parseStrictNumericInput(unitPrice) ?? NaN),
      floorsOrUnitNo,
      documentStatus,
      locationOrHolder,
      acquisitionDateJalali,
      notes,
    };

    const validated = validatePropertyAssetInput(payload);
    if (!validated.valid) {
      setError(validated.error ?? 'اطلاعات واردشده معتبر نیست.');
      return;
    }

    setSaving(true);
    const errMsg = await onSave(payload);
    setSaving(false);
    if (errMsg) {
      setError(errMsg);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="property-asset-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4">
          <h2
            id="property-asset-modal-title"
            className="text-base font-extrabold text-slate-900"
          >
            {initialAsset ? 'ویرایش اطلاعات ملک / دارایی' : 'ثبت ملک یا دارایی جدید'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره ثبت دارایی"
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-5 p-4 sm:p-6">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800">
              {error}
            </div>
          )}

          {/* Type Selector */}
          <div>
            <label className="block text-xs font-bold text-slate-800">
              نوع ملک یا دارایی *
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PROPERTY_TYPE_DEFINITIONS.map((item) => {
                const selected = type === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setType(item.id)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      selected
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Title & Date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="property-title"
                className="block text-xs font-semibold text-slate-700"
              >
                عنوان / شرح کوتاه *
              </label>
              <input
                id="property-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  type === 'land'
                    ? 'مثلاً زمین بلوار معلم قطعه ۴'
                    : type === 'gold'
                      ? 'مثلاً شمش طلای ۱۸ عیار'
                      : type === 'dollar'
                        ? 'مثلاً ذخیره دلار نقدی'
                        : 'نام ملک یا واحد'
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <JalaliDatePicker
                id="property-acquisition-date"
                label="تاریخ خرید / ارزش‌گذاری (اختیاری)"
                value={acquisitionDateJalali}
                onChange={setAcquisitionDateJalali}
              />
            </div>
          </div>

          {/* Category-Specific Metrics */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
            <div className="text-xs font-bold text-slate-800">
              مشخصات تخصصی{' '}
              {PROPERTY_TYPE_DEFINITIONS.find((d) => d.id === type)?.label}
            </div>

            {isRealEstate && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="property-area-sqm"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    متراژ کل (متر مربع) *
                  </label>
                  <input
                    id="property-area-sqm"
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={areaSqm}
                    onChange={(e) => setAreaSqm(e.target.value)}
                    placeholder="مثلاً 240"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>

                {type !== 'land' && (
                  <div>
                    <label
                      htmlFor="property-useful-sqm"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      متراژ مفید / بنا (متر مربع)
                    </label>
                    <input
                      id="property-useful-sqm"
                      type="number"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      value={usefulAreaSqm}
                      onChange={(e) => setUsefulAreaSqm(e.target.value)}
                      placeholder="اختیاری"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="property-floors-unit"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    طبقه / شماره واحد / پلاک
                  </label>
                  <input
                    id="property-floors-unit"
                    type="text"
                    value={floorsOrUnitNo}
                    onChange={(e) => setFloorsOrUnitNo(e.target.value)}
                    placeholder="مثلاً طبقه ۳ واحد ۶"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="property-document-status"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    وضعیت سند / کاربری
                  </label>
                  <input
                    id="property-document-status"
                    type="text"
                    value={documentStatus}
                    onChange={(e) => setDocumentStatus(e.target.value)}
                    placeholder="مثلاً سند تک‌برگ تجاری"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {type === 'gold' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="property-gold-weight"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    وزن طلا (گرم) *
                  </label>
                  <input
                    id="property-gold-weight"
                    type="number"
                    step="0.001"
                    min="0"
                    dir="ltr"
                    value={weightGrams}
                    onChange={(e) => setWeightGrams(e.target.value)}
                    placeholder="مثلاً 125.5"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="property-gold-karat"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    عیار
                  </label>
                  <input
                    id="property-gold-karat"
                    type="number"
                    step="0.1"
                    min="1"
                    max="24"
                    dir="ltr"
                    value={karat}
                    onChange={(e) => setKarat(e.target.value)}
                    placeholder="18"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="property-gold-coins"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    تعداد سکه (اختیاری)
                  </label>
                  <input
                    id="property-gold-coins"
                    type="number"
                    step="1"
                    min="0"
                    dir="ltr"
                    value={coinCount}
                    onChange={(e) => setCoinCount(e.target.value)}
                    placeholder="در صورت سکه بودن"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {type === 'dollar' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="property-dollar-amount"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    مقدار / تعداد دلار ($) *
                  </label>
                  <input
                    id="property-dollar-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={currencyAmount}
                    onChange={(e) => setCurrencyAmount(e.target.value)}
                    placeholder="مثلاً 15000"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {type === 'other' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="property-other-qty"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    مقدار / تعداد
                  </label>
                  <input
                    id="property-other-qty"
                    type="number"
                    step="0.01"
                    min="0"
                    dir="ltr"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    placeholder="مثلاً 1"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="property-other-unit"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    واحد سنجش
                  </label>
                  <input
                    id="property-other-unit"
                    type="text"
                    value={unitLabel}
                    onChange={(e) => setUnitLabel(e.target.value)}
                    placeholder="مثلاً دستگاه / سهم"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Valuation Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="property-unit-price"
                className="block text-xs font-semibold text-slate-700"
              >
                نرخ واحد{currencySuffix} (اختیاری)
              </label>
              <div className="mt-1.5 flex items-start gap-1">
                <div className="flex-1">
                  <PriceNumberInput
                    id="property-unit-price"
                    allowDecimal
                    value={unitPrice}
                    onChange={setUnitPrice}
                    currency={currency}
                    placeholder="فی متر / گرم / دلار"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleCalculateTotalFromUnitPrice}
                  title="محاسبه ارزش کل از روی نرخ واحد"
                  className="rounded-lg border border-slate-300 bg-slate-50 p-2 text-slate-700 hover:bg-slate-100 shrink-0"
                >
                  <Calculator className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="property-total-value"
                className="block text-xs font-semibold text-slate-700"
              >
                ارزش کل تخمینی{currencySuffix} *
              </label>
              <PriceNumberInput
                id="property-total-value"
                value={estimatedTotalValue}
                onChange={setEstimatedTotalValue}
                currency={currency}
                placeholder="ارزش روز دارایی"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="property-purchase-value"
                className="block text-xs font-semibold text-slate-700"
              >
                بهای خرید اولیه{currencySuffix}
              </label>
              <PriceNumberInput
                id="property-purchase-value"
                value={purchaseValue}
                onChange={setPurchaseValue}
                currency={currency}
                placeholder="اختیاری"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Location & Notes */}
          <div className="grid grid-cols-1 gap-4">
            <div>
              <label
                htmlFor="property-location"
                className="block text-xs font-semibold text-slate-700"
              >
                موقعیت ملک / محل نگهداری
              </label>
              <input
                id="property-location"
                type="text"
                value={locationOrHolder}
                onChange={(e) => setLocationOrHolder(e.target.value)}
                placeholder="نشانی ملک، گاوصندوق یا حساب نگهداری"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="property-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات تکمیلی (برای تصمیم‌گیری آتی)
              </label>
              <textarea
                id="property-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="پتانسیل ساخت، شرایط نقدشوندگی، رهن/اجاره یا نکات مهم..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {saving
                ? 'در حال ذخیره...'
                : initialAsset
                  ? 'ذخیره تغییرات'
                  : 'ثبت دارایی'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
