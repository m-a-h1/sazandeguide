'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type {
  ComputedProjectSalesSummary,
  Counterparty,
  PricingVersion,
  Project,
  ProjectBuyerAccount,
  ProjectFloorPriceConfig,
  ProjectSaleConfig,
  ProjectSaleOrder,
  ProjectSalePaymentStatus,
  ProjectSalePaymentStep,
  ProjectSaleUnit,
  ProjectSellQueueEntry,
  ProjectSellQueueStatus,
  ProjectWaitlistEntry,
  ProjectWaitlistInterestType,
} from '../types/app';
import { DEFAULT_BUYER_CATEGORY_NAME } from '../utils/counterparties';
import {
  formatJalaliDisplay,
  getTodayJalali,
  parseJalaliDate,
  toPersianDigits,
} from '../utils/jalali';
import {
  formatCurrencyValue,
  formatNumberFa,
  formatNumericInputWithCommas,
  formatPercentFa,
  parseStrictNumericInput,
} from '../utils/pricing';
import {
  applyInterestPercent,
  buildDefaultFloorPrices,
  buildEvenPaymentSteps,
  computeBuybackAlarmStatus,
  computeFloorBasedUnitPrice,
  computeLatestVersionCostBasis,
  computePricePerSqmFromTotal,
  computeShareOrderFromPricePerSqm,
  computeTotalPriceFromPerSqm,
  DEFAULT_BUYBACK_ALARM_DAYS,
  generateScaffoldUnitsForProject,
  getUnitEffectivePrice,
  getUnitSalePrice,
  normalizePhoneNumber,
  resolveAreaPerShare,
} from '../utils/projectSales';
import { JalaliDatePicker } from './JalaliDatePicker';
import { PriceNumberInput } from './PriceNumberInput';
import {
  type DraftPaymentStepRow,
  PaymentStepsEditor,
  parseDraftRowsToSteps,
  stepsToDraftRows,
} from './PaymentStepsEditor';

interface SaleConfigModalProps {
  open: boolean;
  project: Project;
  config: ProjectSaleConfig;
  latestVersion?: PricingVersion | null;
  unitsCount: number;
  soldSharesCount: number;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>) => Promise<string | null>;
}

export function SaleConfigModal({
  open,
  project,
  config,
  latestVersion = null,
  unitsCount,
  soldSharesCount,
  onClose,
  onSave,
}: SaleConfigModalProps) {
  const [totalShares, setTotalShares] = useState('');
  const [sharePricePerSqm, setSharePricePerSqm] = useState('');
  const [interestPercent, setInterestPercent] = useState('0');
  const [followLatestVersion, setFollowLatestVersion] = useState(true);
  const [defaultUnitAreaSqm, setDefaultUnitAreaSqm] = useState('');
  const [floorPrices, setFloorPrices] = useState<ProjectFloorPriceConfig[]>([]);
  const [syncAvailableUnits, setSyncAvailableUnits] = useState(true);
  const [salesEnabled, setSalesEnabled] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedTotalSharesNum = parseStrictNumericInput(totalShares) ?? config.totalShares;
  const parsedInterestNum = parseStrictNumericInput(interestPercent) ?? 0;
  const parsedDefaultAreaNum = parseStrictNumericInput(defaultUnitAreaSqm) ?? 100;
  const shareAreaPerShare = useMemo(
    () =>
      resolveAreaPerShare({
        projectAreaSqm: project.areaSqm,
        projectUsefulAreaSqm: project.usefulAreaSqm,
        totalShares:
          parsedTotalSharesNum > 0 ? parsedTotalSharesNum : config.totalShares,
      }),
    [project.areaSqm, project.usefulAreaSqm, parsedTotalSharesNum, config.totalShares]
  );

  const versionCostBasis = useMemo(
    () =>
      computeLatestVersionCostBasis(
        project,
        latestVersion,
        parsedTotalSharesNum > 0 ? parsedTotalSharesNum : config.totalShares
      ),
    [project, latestVersion, parsedTotalSharesNum, config.totalShares]
  );

  useEffect(() => {
    if (!open) return;
    const initFollow = config.followLatestVersion !== false;
    const initVersionCost = computeLatestVersionCostBasis(
      project,
      latestVersion,
      config.totalShares
    );
    const initAreaPerShare = resolveAreaPerShare({
      projectAreaSqm: project.areaSqm,
      projectUsefulAreaSqm: project.usefulAreaSqm,
      totalShares: config.totalShares,
    });
    setTotalShares(String(config.totalShares));
    const initShareCost =
      initFollow && initVersionCost.costPerShare > 0
        ? initVersionCost.costPerShare
        : config.shareUnitPrice > 0
          ? config.shareUnitPrice
          : initVersionCost.costPerShare;
    const initShareRate =
      initFollow && initVersionCost.costPerSqm > 0
        ? initVersionCost.costPerSqm
        : computePricePerSqmFromTotal(initShareCost, initAreaPerShare);
    setSharePricePerSqm(initShareRate > 0 ? String(initShareRate) : '');
    setInterestPercent(String(config.interestPercent ?? 0));
    setFollowLatestVersion(initFollow);
    setDefaultUnitAreaSqm(String(config.defaultUnitAreaSqm));
    setFloorPrices(
      buildDefaultFloorPrices(
        Math.max(project.floors || 4, config.floorPrices.length || 4),
        config.floorPrices,
        initVersionCost.costPerSqm,
        initFollow
      )
    );
    setSyncAvailableUnits(unitsCount > 0);
    setSalesEnabled(config.salesEnabled);
    setNotes(config.notes ?? '');
    setError(null);
  }, [open, project, config, latestVersion, unitsCount]);

  if (!open) return null;

  const handleApplyVersionToAll = () => {
    if (versionCostBasis.costPerSqm <= 0) return;
    setFollowLatestVersion(true);
    setSharePricePerSqm(String(versionCostBasis.costPerSqm));
    setFloorPrices((prev) =>
      prev.map((fp) => ({
        ...fp,
        pricePerSqm: versionCostBasis.costPerSqm,
        isCustomPrice: false,
      }))
    );
  };

  const shareRateNumber = parseStrictNumericInput(sharePricePerSqm) ?? 0;
  const shareCostNumber = computeTotalPriceFromPerSqm(
    shareRateNumber,
    shareAreaPerShare
  );
  const shareSaleRateAfterInterest = applyInterestPercent(
    shareRateNumber,
    parsedInterestNum
  );
  const shareSalePriceAfterInterest = applyInterestPercent(
    shareCostNumber,
    parsedInterestNum
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedTotalShares = parseStrictNumericInput(totalShares);
    if (
      parsedTotalShares === null ||
      !Number.isInteger(parsedTotalShares) ||
      parsedTotalShares < 1
    ) {
      setError('کل سهام پروژه باید عدد صحیح بزرگ‌تر از صفر باشد.');
      return;
    }
    if (parsedTotalShares < soldSharesCount) {
      setError(
        `کل سهام نمی‌تواند کمتر از سهام فروخته‌شده (${toPersianDigits(soldSharesCount)}) باشد.`
      );
      return;
    }

    const parsedShareRate = sharePricePerSqm.trim()
      ? parseStrictNumericInput(sharePricePerSqm)
      : 0;
    if (parsedShareRate === null || parsedShareRate < 0) {
      setError('قیمت متری مبنای سهام معتبر نیست.');
      return;
    }
    const parsedSharePrice = computeTotalPriceFromPerSqm(
      parsedShareRate,
      shareAreaPerShare
    );

    const parsedInterest = interestPercent.trim()
      ? parseStrictNumericInput(interestPercent)
      : 0;
    if (parsedInterest === null || parsedInterest < 0 || parsedInterest > 1000) {
      setError('درصد سود مورد نظر باید عددی بین ۰ تا ۱۰۰۰ درصد باشد.');
      return;
    }

    const parsedDefaultArea = defaultUnitAreaSqm.trim()
      ? parseStrictNumericInput(defaultUnitAreaSqm)
      : 100;
    if (parsedDefaultArea === null || parsedDefaultArea <= 0) {
      setError('متراژ پایه هر واحد باید عددی مثبت باشد.');
      return;
    }

    setSaving(true);
    const err = await onSave({
      projectId: project.id,
      salesEnabled,
      totalShares: parsedTotalShares,
      shareUnitPrice: parsedSharePrice,
      interestPercent: parsedInterest,
      followLatestVersion,
      defaultUnitAreaSqm: parsedDefaultArea,
      floorPrices,
      notes,
      syncAvailableUnitsFromFloorPrices: syncAvailableUnits,
    });
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sale-config-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h3
              id="sale-config-modal-title"
              className="text-base font-bold text-slate-900"
            >
              تنظیمات فروش سهام، درصد سود و قیمت طبقات — {project.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              مشخصات پروژه:{' '}
              {project.floors ? `${formatNumberFa(project.floors)} طبقه` : 'طبقه نامشخص'}{' '}
              ·{' '}
              {project.units ? `${formatNumberFa(project.units)} واحد` : 'واحد نامشخص'}{' '}
              ·{' '}
              {project.usefulAreaSqm
                ? `${formatNumberFa(project.usefulAreaSqm)} متر مفید`
                : project.areaSqm
                  ? `${formatNumberFa(project.areaSqm)} متر کل`
                  : 'متراژ نامشخص'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره تنظیمات فروش"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            {/* Latest Version Cost Benchmark Banner */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-sky-950">
                    {latestVersion
                      ? `مبنای آخرین نسخه قیمت‌گذاری: ${latestVersion.name} (${formatJalaliDisplay(latestVersion.versionDateJalali)})`
                      : 'هنوز نسخه‌ای در بخش قیمت‌ها و نرخ‌ها ثبت نشده است'}
                  </div>
                  {latestVersion ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-sky-900 tabular-nums">
                      <span>
                        بهای کل (ساخت + زمین + مالیات):{' '}
                        <strong>
                          {formatCurrencyValue(
                            versionCostBasis.totalCostWithLandAndTax,
                            project.currency
                          )}
                        </strong>
                      </span>
                      <span>
                        بهای تمام‌شده هر متر:{' '}
                        <strong>
                          {formatCurrencyValue(
                            versionCostBasis.costPerSqm,
                            project.currency
                          )}
                        </strong>
                      </span>
                      <span>
                        با {formatPercentFa(parsedInterestNum)} سود:{' '}
                        <strong className="text-emerald-800">
                          {formatCurrencyValue(
                            applyInterestPercent(
                              versionCostBasis.costPerSqm,
                              parsedInterestNum
                            ),
                            project.currency
                          )}
                        </strong>
                      </span>
                    </div>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      پس از ذخیره نسخه در بخش «قیمت‌ها و نرخ‌ها»، نرخ هر متر و سهم به‌صورت خودکار از آخرین نسخه پر می‌شود.
                    </p>
                  )}
                </div>

                {latestVersion && versionCostBasis.costPerSqm > 0 && (
                  <button
                    type="button"
                    onClick={handleApplyVersionToAll}
                    className="rounded-lg border border-sky-700 bg-white px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap shrink-0"
                  >
                    پر کردن همه از آخرین نسخه
                  </button>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-sky-950">
                <input
                  type="checkbox"
                  checked={followLatestVersion}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setFollowLatestVersion(checked);
                    if (checked && versionCostBasis.costPerSqm > 0) {
                      setSharePricePerSqm(String(versionCostBasis.costPerSqm));
                      setFloorPrices((prev) =>
                        prev.map((fp) =>
                          fp.isCustomPrice
                            ? fp
                            : { ...fp, pricePerSqm: versionCostBasis.costPerSqm }
                        )
                      );
                    }
                  }}
                  className="h-4 w-4 rounded border-sky-400 text-sky-700"
                />
                به‌روزرسانی خودکار قیمت متری سهام و طبقات با ثبت نسخه جدید در صفحه قیمت‌ها
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="cfg-total-shares"
                  className="block text-xs font-semibold text-slate-700"
                >
                  کل سهام پروژه
                </label>
                <input
                  id="cfg-total-shares"
                  type="text"
                  inputMode="numeric"
                  value={totalShares}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setTotalShares(nextVal);
                    const nextNum = parseStrictNumericInput(nextVal);
                    if (followLatestVersion && latestVersion && nextNum && nextNum > 0) {
                      const nextBasis = computeLatestVersionCostBasis(
                        project,
                        latestVersion,
                        nextNum
                      );
                      if (nextBasis.costPerSqm > 0) {
                        setSharePricePerSqm(String(nextBasis.costPerSqm));
                      }
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
                />
                <span className="mt-1 block text-[11px] text-slate-500">
                  پیش‌فرض معادل متراژ مفید
                </span>
              </div>

              <div>
                <label
                  htmlFor="cfg-interest-percent"
                  className="block text-xs font-semibold text-slate-700"
                >
                  درصد سود فروش (٪)
                </label>
                <input
                  id="cfg-interest-percent"
                  type="text"
                  dir="ltr"
                  inputMode="decimal"
                  placeholder="20"
                  value={interestPercent}
                  onChange={(e) => setInterestPercent(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-emerald-400 bg-emerald-50/30 px-3 py-2 text-sm font-bold text-emerald-950 tabular-nums focus:border-emerald-700 focus:outline-none"
                />
                <span className="mt-1 block text-[11px] text-emerald-800">
                  مثلاً ۲۰٪ روی بهای تمام‌شده
                </span>
              </div>

              <div>
                <label
                  htmlFor="cfg-share-price"
                  className="block text-xs font-semibold text-slate-700"
                >
                  قیمت تمام‌شده هر متر سهام ({project.currency})
                </label>
                <PriceNumberInput
                  id="cfg-share-price"
                  placeholder={
                    versionCostBasis.costPerSqm > 0
                      ? String(versionCostBasis.costPerSqm)
                      : '80000000'
                  }
                  value={sharePricePerSqm}
                  onChange={(val) => {
                    setSharePricePerSqm(val);
                    const parsed = val.trim() ? parseStrictNumericInput(val) : 0;
                    if (
                      versionCostBasis.costPerSqm > 0 &&
                      parsed !== versionCostBasis.costPerSqm
                    ) {
                      setFollowLatestVersion(false);
                    }
                  }}
                  currency={project.currency}
                />
                {shareRateNumber > 0 && (
                  <div className="mt-1 space-y-0.5 text-[11px] tabular-nums">
                    <div className="text-slate-600">
                      معادل هر سهم ({formatNumberFa(shareAreaPerShare, { maxDecimals: 2 })} متر):{' '}
                      <strong className="text-slate-800">
                        {formatCurrencyValue(shareCostNumber, project.currency)}
                      </strong>
                    </div>
                    <div className="font-semibold text-emerald-800">
                      فروش هر متر با {formatPercentFa(parsedInterestNum)} سود:{' '}
                      {formatCurrencyValue(shareSaleRateAfterInterest, project.currency)}{' '}
                      (هر سهم: {formatCurrencyValue(shareSalePriceAfterInterest, project.currency)})
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="cfg-unit-area"
                  className="block text-xs font-semibold text-slate-700"
                >
                  متراژ پایه هر واحد (متر)
                </label>
                <input
                  id="cfg-unit-area"
                  type="text"
                  inputMode="decimal"
                  value={defaultUnitAreaSqm}
                  onChange={(e) => setDefaultUnitAreaSqm(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-800">
                    بهای تمام‌شده و قیمت فروش متری هر طبقه (واحد کامل)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    به‌صورت پیش‌فرض هر طبقه از قیمت متری آخرین نسخه پر می‌شود؛ برای طبقات خاص می‌توانید نرخ دلخواه وارد کنید.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFloorPrices((prev) => [
                      ...prev,
                      {
                        floorNumber: prev.length + 1,
                        label: `طبقه ${toPersianDigits(prev.length + 1)}`,
                        pricePerSqm: versionCostBasis.costPerSqm,
                        isCustomPrice: false,
                        notes: '',
                      },
                    ])
                  }
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  + افزودن طبقه
                </button>
              </div>

              <div className="space-y-2">
                {floorPrices.map((fp, idx) => {
                  const floorUnitCost = Math.round(
                    fp.pricePerSqm * parsedDefaultAreaNum
                  );
                  const floorSqmSale = applyInterestPercent(
                    fp.pricePerSqm,
                    parsedInterestNum
                  );
                  const floorUnitSale = applyInterestPercent(
                    floorUnitCost,
                    parsedInterestNum
                  );
                  return (
                    <div
                      key={fp.floorNumber}
                      className="grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:grid-cols-12 sm:items-center"
                    >
                      <div className="sm:col-span-3">
                        <label
                          htmlFor={`floor-label-${fp.floorNumber}`}
                          className="sr-only"
                        >
                          نام طبقه {fp.floorNumber}
                        </label>
                        <input
                          id={`floor-label-${fp.floorNumber}`}
                          type="text"
                          value={fp.label}
                          onChange={(e) => {
                            const next = [...floorPrices];
                            next[idx] = { ...fp, label: e.target.value };
                            setFloorPrices(next);
                          }}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-sky-700 focus:outline-none"
                        />
                        {fp.isCustomPrice && versionCostBasis.costPerSqm > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...floorPrices];
                              next[idx] = {
                                ...fp,
                                pricePerSqm: versionCostBasis.costPerSqm,
                                isCustomPrice: false,
                              };
                              setFloorPrices(next);
                            }}
                            className="mt-1 text-[10px] font-semibold text-sky-700 hover:underline"
                          >
                            بازنشانی به قیمت نسخه
                          </button>
                        )}
                      </div>
                      <div className="sm:col-span-4">
                        <label
                          htmlFor={`floor-rate-${fp.floorNumber}`}
                          className="sr-only"
                        >
                          بهای تمام‌شده هر متر مربع {fp.label}
                        </label>
                        <PriceNumberInput
                          id={`floor-rate-${fp.floorNumber}`}
                          placeholder={`متری تمام‌شده (${project.currency})`}
                          value={fp.pricePerSqm > 0 ? String(fp.pricePerSqm) : ''}
                          onChange={(val) => {
                            const raw = val.trim();
                            const parsed = raw ? parseStrictNumericInput(raw) : 0;
                            const nextVal =
                              parsed !== null && parsed >= 0 ? parsed : fp.pricePerSqm;
                            const next = [...floorPrices];
                            next[idx] = {
                              ...fp,
                              pricePerSqm: nextVal,
                              isCustomPrice:
                                versionCostBasis.costPerSqm > 0
                                  ? nextVal !== versionCostBasis.costPerSqm
                                  : true,
                            };
                            setFloorPrices(next);
                          }}
                          currency={project.currency}
                          showFormattedCaption={false}
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-sky-700 focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-5 text-[11px] text-slate-600 tabular-nums space-y-0.5">
                        {fp.pricePerSqm > 0 ? (
                          <>
                            <div>
                              متری تمام‌شده:{' '}
                              <span className="font-semibold text-slate-800">
                                {formatCurrencyValue(fp.pricePerSqm, project.currency)}
                              </span>
                              <span className="mx-1 text-slate-300">|</span>
                              با سود:{' '}
                              <strong className="text-emerald-800">
                                {formatCurrencyValue(floorSqmSale, project.currency)}
                              </strong>
                            </div>
                            <div className="text-slate-500">
                              واحد {formatNumberFa(parsedDefaultAreaNum)} متری: تمام‌شده{' '}
                              {formatCurrencyValue(floorUnitCost, project.currency)} ← فروش{' '}
                              <strong className="text-emerald-800">
                                {formatCurrencyValue(floorUnitSale, project.currency)}
                              </strong>
                            </div>
                          </>
                        ) : (
                          <span>تعیین‌نشده</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {unitsCount > 0 && (
                <label className="flex items-center gap-2 pt-1 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={syncAvailableUnits}
                    onChange={(e) => setSyncAvailableUnits(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-700"
                  />
                  به‌روزرسانی قیمت واحدهای «آزاد» بر اساس نرخ متری طبقات
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={salesEnabled}
                  onChange={(e) => setSalesEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-700"
                />
                فروش این پروژه فعال باشد
              </label>
            </div>

            <div>
              <label
                htmlFor="cfg-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات یا شرایط فروش
              </label>
              <textarea
                id="cfg-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره تنظیمات فروش'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface SaleUnitModalProps {
  open: boolean;
  project: Project;
  config: ProjectSaleConfig;
  initialUnit: ProjectSaleUnit | null;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>, unitId?: number) => Promise<string | null>;
}

export function SaleUnitModal({
  open,
  project,
  config,
  initialUnit,
  onClose,
  onSave,
}: SaleUnitModalProps) {
  const [title, setTitle] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [floorNumber, setFloorNumber] = useState('1');
  const [areaSqm, setAreaSqm] = useState('100');
  const [shareEquivalent, setShareEquivalent] = useState('100');
  const [pricePerSqm, setPricePerSqm] = useState('');
  const [autoPriceFromVersion, setAutoPriceFromVersion] = useState(true);
  const [status, setStatus] = useState<'available' | 'reserved'>('available');
  const [notes, setNotes] = useState('');
  const [autoSyncFromArea, setAutoSyncFromArea] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialUnit) {
      setTitle(initialUnit.title);
      setUnitCode(initialUnit.unitCode);
      setFloorNumber(String(initialUnit.floorNumber));
      setAreaSqm(String(initialUnit.areaSqm));
      setShareEquivalent(String(initialUnit.shareEquivalent));
      const effectiveCost = getUnitEffectivePrice(initialUnit, config);
      const derivedRate = computePricePerSqmFromTotal(
        effectiveCost,
        initialUnit.areaSqm
      );
      setPricePerSqm(derivedRate > 0 ? String(derivedRate) : '');
      setAutoPriceFromVersion(
        initialUnit.autoPriceFromVersion !== undefined
          ? initialUnit.autoPriceFromVersion
          : initialUnit.fixedPrice <= 0
      );
      setStatus(initialUnit.status === 'reserved' ? 'reserved' : 'available');
      setNotes(initialUnit.notes ?? '');
      setAutoSyncFromArea(true);
    } else {
      setTitle('');
      setUnitCode('');
      setFloorNumber('1');
      const defArea = config.defaultUnitAreaSqm || 100;
      setAreaSqm(String(defArea));
      setShareEquivalent(String(Math.round(defArea)));
      const floorRate =
        config.floorPrices.find((f) => f.floorNumber === 1)?.pricePerSqm ?? 0;
      setPricePerSqm(floorRate > 0 ? String(floorRate) : '');
      setAutoPriceFromVersion(true);
      setStatus('available');
      setNotes('');
      setAutoSyncFromArea(true);
    }
    setError(null);
  }, [open, initialUnit, config]);

  if (!open) return null;

  const suggestFloorPrice = (nextFloor: number) => {
    const floorRate =
      config.floorPrices.find((f) => f.floorNumber === nextFloor)?.pricePerSqm ?? 0;
    if (floorRate > 0) {
      setPricePerSqm(String(floorRate));
    }
  };

  const areaNum = parseStrictNumericInput(areaSqm) ?? 0;
  const pricePerSqmNum = parseStrictNumericInput(pricePerSqm) ?? 0;
  const costPriceNum = computeTotalPriceFromPerSqm(pricePerSqmNum, areaNum);
  const salePricePerSqmAfterInterest = applyInterestPercent(
    pricePerSqmNum,
    config.interestPercent ?? 0
  );
  const salePriceAfterInterest = applyInterestPercent(
    costPriceNum,
    config.interestPercent ?? 0
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedFloor = parseStrictNumericInput(floorNumber);
    const parsedArea = parseStrictNumericInput(areaSqm);
    const parsedShares = parseStrictNumericInput(shareEquivalent);
    const parsedRate = pricePerSqm.trim()
      ? parseStrictNumericInput(pricePerSqm)
      : 0;

    if (!title.trim() || title.trim().length < 2) {
      setError('عنوان واحد الزامی است.');
      return;
    }
    if (parsedFloor === null || !Number.isInteger(parsedFloor) || parsedFloor < 1) {
      setError('شماره طبقه معتبر نیست.');
      return;
    }
    if (parsedArea === null || parsedArea <= 0) {
      setError('متراژ واحد باید عددی مثبت باشد.');
      return;
    }
    if (
      parsedShares === null ||
      !Number.isInteger(parsedShares) ||
      parsedShares < 1
    ) {
      setError('معادل سهام واحد باید عدد صحیح مثبت باشد.');
      return;
    }
    if (parsedRate === null || parsedRate < 0) {
      setError('قیمت هر متر مربع معتبر نیست.');
      return;
    }
    const computedTotalPrice = computeTotalPriceFromPerSqm(parsedRate, parsedArea);

    setSaving(true);
    const err = await onSave(
      {
        projectId: project.id,
        unitCode: unitCode.trim(),
        title: title.trim(),
        floorNumber: parsedFloor,
        areaSqm: parsedArea,
        shareEquivalent: parsedShares,
        fixedPrice: computedTotalPrice,
        autoPriceFromVersion,
        status,
        notes: notes.trim(),
      },
      initialUnit?.id
    );
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sale-unit-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <h3
            id="sale-unit-modal-title"
            className="text-base font-bold text-slate-900"
          >
            {initialUnit ? `ویرایش ${initialUnit.title}` : 'افزودن واحد جدید'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره واحد"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="unit-title"
                  className="block text-xs font-semibold text-slate-700"
                >
                  عنوان واحد
                </label>
                <input
                  id="unit-title"
                  type="text"
                  placeholder="مثلاً واحد ۱ شمالی"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="unit-floor"
                  className="block text-xs font-semibold text-slate-700"
                >
                  طبقه (ثابت)
                </label>
                <input
                  id="unit-floor"
                  type="text"
                  inputMode="numeric"
                  value={floorNumber}
                  onChange={(e) => {
                    setFloorNumber(e.target.value);
                    const f = parseStrictNumericInput(e.target.value);
                    if (autoSyncFromArea && f && f >= 1) {
                      suggestFloorPrice(f);
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="unit-area"
                  className="block text-xs font-semibold text-slate-700"
                >
                  متراژ (متر مربع)
                </label>
                <input
                  id="unit-area"
                  type="text"
                  inputMode="decimal"
                  value={areaSqm}
                  onChange={(e) => {
                    setAreaSqm(e.target.value);
                    const a = parseStrictNumericInput(e.target.value);
                    if (autoSyncFromArea && a && a > 0) {
                      setShareEquivalent(String(Math.max(1, Math.round(a))));
                      const f = parseStrictNumericInput(floorNumber);
                      if (f && autoPriceFromVersion) suggestFloorPrice(f);
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="unit-shares"
                  className="block text-xs font-semibold text-slate-700"
                >
                  سهام معادل
                </label>
                <input
                  id="unit-shares"
                  type="text"
                  inputMode="numeric"
                  value={shareEquivalent}
                  onChange={(e) => setShareEquivalent(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="unit-status"
                  className="block text-xs font-semibold text-slate-700"
                >
                  وضعیت
                </label>
                <select
                  id="unit-status"
                  value={status}
                  onChange={(e) =>
                    setStatus(
                      e.target.value === 'reserved' ? 'reserved' : 'available'
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-700 focus:outline-none"
                >
                  <option value="available">آزاد برای فروش</option>
                  <option value="reserved">رزرو موقت</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoSyncFromArea}
                  onChange={(e) => setAutoSyncFromArea(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-700"
                />
                محاسبه خودکار سهام معادل و قیمت واحد هنگام تغییر متراژ یا طبقه
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-sky-900">
                <input
                  type="checkbox"
                  checked={autoPriceFromVersion}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAutoPriceFromVersion(checked);
                    if (checked) {
                      const f = parseStrictNumericInput(floorNumber);
                      if (f && f >= 1) suggestFloorPrice(f);
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-sky-700"
                />
                تبعیت خودکار قیمت متری واحد از نرخ طبقه / آخرین نسخه
              </label>
            </div>

            <div>
              <label
                htmlFor="unit-price"
                className="block text-xs font-semibold text-slate-700"
              >
                قیمت تمام‌شده هر متر مربع ({project.currency})
              </label>
              <PriceNumberInput
                id="unit-price"
                value={pricePerSqm}
                onChange={(val) => {
                  setPricePerSqm(val);
                  setAutoPriceFromVersion(false);
                }}
                currency={project.currency}
              />
              {pricePerSqmNum > 0 && areaNum > 0 && (
                <div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs tabular-nums sm:grid-cols-2">
                  <div>
                    <span className="block text-[11px] text-slate-500">
                      قیمت کل تمام‌شده ({formatNumberFa(areaNum, { maxDecimals: 2 })} متر):
                    </span>
                    <strong className="text-slate-900">
                      {formatCurrencyValue(costPriceNum, project.currency)}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">
                      متری تمام‌شده: {formatCurrencyValue(pricePerSqmNum, project.currency)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-emerald-700">
                      قیمت کل فروش با {formatPercentFa(config.interestPercent ?? 0)} سود:
                    </span>
                    <strong className="text-emerald-800">
                      {formatCurrencyValue(salePriceAfterInterest, project.currency)}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-emerald-700">
                      متری فروش: {formatCurrencyValue(salePricePerSqmAfterInterest, project.currency)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="unit-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات
              </label>
              <textarea
                id="unit-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره واحد'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface CreateSaleOrderModalProps {
  open: boolean;
  project: Project;
  config: ProjectSaleConfig;
  summary: ComputedProjectSalesSummary;
  units: ProjectSaleUnit[];
  buyers: ProjectBuyerAccount[];
  counterparties?: Counterparty[];
  initialMode?: 'share' | 'unit';
  initialUnitId?: number | null;
  convertingWaitlist?: ProjectWaitlistEntry | null;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<string | null>;
}

export function CreateSaleOrderModal({
  open,
  project,
  config,
  summary,
  units,
  buyers,
  counterparties = [],
  initialMode = 'share',
  initialUnitId = null,
  convertingWaitlist = null,
  onClose,
  onSubmit,
}: CreateSaleOrderModalProps) {
  const [saleType, setSaleType] = useState<'share' | 'unit'>(initialMode);
  const [buyerSelectionMode, setBuyerSelectionMode] = useState<'existing' | 'new'>('existing');
  const [selectedPartyKey, setSelectedPartyKey] = useState<string>('');
  const [fallbackPhone, setFallbackPhone] = useState('');
  const [buyerFullName, setBuyerFullName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerBirthdayJalali, setBuyerBirthdayJalali] = useState('');
  const [buyerNationalId, setBuyerNationalId] = useState('');
  const [buyerAddress, setBuyerAddress] = useState('');
  const [sharesCount, setSharesCount] = useState('1');
  const [selectedWholeUnitId, setSelectedWholeUnitId] = useState<string>('');
  const [selectedShareUnitId, setSelectedShareUnitId] = useState<string>('');
  const [customPricePerSqm, setCustomPricePerSqm] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<ProjectSalePaymentStatus>('paid');
  const [draftPaymentSteps, setDraftPaymentSteps] = useState<DraftPaymentStepRow[]>([]);
  const [saleDateJalali, setSaleDateJalali] = useState(getTodayJalali());
  const [buybackCommitmentDateJalali, setBuybackCommitmentDateJalali] = useState('');
  const [buybackAlarmDaysBefore, setBuybackAlarmDaysBefore] = useState(
    String(DEFAULT_BUYBACK_ALARM_DAYS)
  );
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const groupedParties = useMemo(() => {
    const buyerCat: Counterparty[] = [];
    const others: Counterparty[] = [];
    for (const cp of counterparties) {
      if ((cp.categoryName ?? '').trim() === DEFAULT_BUYER_CATEGORY_NAME) {
        buyerCat.push(cp);
      } else {
        others.push(cp);
      }
    }
    const linkedCpIds = new Set(
      buyers
        .map((b) => b.counterpartyId)
        .filter((id): id is number => typeof id === 'number' && id > 0)
    );
    const unlinkedBuyers = buyers.filter(
      (b) =>
        !(typeof b.counterpartyId === 'number' && linkedCpIds.has(b.counterpartyId) && counterparties.some((cp) => cp.id === b.counterpartyId))
    );
    return {
      buyerCat,
      others,
      unlinkedBuyers,
      hasAny: buyerCat.length > 0 || others.length > 0 || unlinkedBuyers.length > 0,
    };
  }, [counterparties, buyers]);

  const selectedCounterparty = useMemo(() => {
    if (!selectedPartyKey.startsWith('cp:')) return null;
    const id = Number(selectedPartyKey.slice(3));
    return counterparties.find((cp) => cp.id === id) ?? null;
  }, [selectedPartyKey, counterparties]);

  const selectedCounterpartyNeedsPhone = Boolean(
    buyerSelectionMode === 'existing' &&
      selectedCounterparty &&
      !/^\d{8,15}$/.test(normalizePhoneNumber(selectedCounterparty.phone ?? ''))
  );

  const projectUnits = useMemo(
    () =>
      units
        .filter((u) => u.projectId === project.id)
        .sort((a, b) => a.floorNumber - b.floorNumber || a.id - b.id),
    [units, project.id]
  );

  // Only completely untouched units can be sold as whole houses
  const availableUnits = useMemo(
    () =>
      projectUnits.filter((u) => {
        const breakdown = summary.unitBreakdowns?.[u.id];
        return (
          u.status !== 'sold' &&
          !breakdown?.isWholeSold &&
          !(breakdown && breakdown.directSharesSold > 0) &&
          u.shareEquivalent <= summary.remainingShares
        );
      }),
    [projectUnits, summary.unitBreakdowns, summary.remainingShares]
  );

  // Units that still have remaining shares available for share purchase
  const shareEligibleUnits = useMemo(
    () =>
      projectUnits.filter((u) => {
        const breakdown = summary.unitBreakdowns?.[u.id];
        const rem = breakdown ? breakdown.remainingShares : u.shareEquivalent;
        return u.status !== 'sold' && !breakdown?.isWholeSold && rem > 0;
      }),
    [projectUnits, summary.unitBreakdowns]
  );

  const blockedWholeUnitsCount = useMemo(
    () =>
      projectUnits.filter((u) => {
        const breakdown = summary.unitBreakdowns?.[u.id];
        return (
          u.status !== 'sold' &&
          !breakdown?.isWholeSold &&
          Boolean(breakdown && breakdown.directSharesSold > 0)
        );
      }).length,
    [projectUnits, summary.unitBreakdowns]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    const defaultPartyKey =
      groupedParties.buyerCat[0]
        ? `cp:${groupedParties.buyerCat[0].id}`
        : groupedParties.others[0]
          ? `cp:${groupedParties.others[0].id}`
          : groupedParties.unlinkedBuyers[0]
            ? `buyer:${groupedParties.unlinkedBuyers[0].id}`
            : '';

    if (convertingWaitlist) {
      const nextMode =
        convertingWaitlist.interestType === 'unit' && availableUnits.length > 0
          ? 'unit'
          : 'share';
      setSaleType(nextMode);
      setBuyerSelectionMode('existing');
      const matchedBuyer = buyers.find((b) => b.id === convertingWaitlist.buyerId);
      if (
        matchedBuyer?.counterpartyId &&
        counterparties.some((cp) => cp.id === matchedBuyer.counterpartyId)
      ) {
        setSelectedPartyKey(`cp:${matchedBuyer.counterpartyId}`);
      } else {
        setSelectedPartyKey(`buyer:${convertingWaitlist.buyerId}`);
      }
      setFallbackPhone(convertingWaitlist.buyerPhone ?? '');
      setBuyerFullName(convertingWaitlist.buyerName);
      setBuyerPhone(convertingWaitlist.buyerPhone);
      setSharesCount(
        convertingWaitlist.requestedShares
          ? String(convertingWaitlist.requestedShares)
          : '1'
      );

      const prefWholeMatch = convertingWaitlist.preferredUnitId
        ? availableUnits.find((u) => u.id === convertingWaitlist.preferredUnitId)
        : convertingWaitlist.preferredFloor
          ? availableUnits.find((u) => u.floorNumber === convertingWaitlist.preferredFloor)
          : availableUnits[0];
      setSelectedWholeUnitId(
        prefWholeMatch
          ? String(prefWholeMatch.id)
          : availableUnits[0]
            ? String(availableUnits[0].id)
            : ''
      );

      const prefShareMatch = convertingWaitlist.preferredUnitId
        ? shareEligibleUnits.find((u) => u.id === convertingWaitlist.preferredUnitId)
        : convertingWaitlist.preferredFloor
          ? shareEligibleUnits.find((u) => u.floorNumber === convertingWaitlist.preferredFloor)
          : shareEligibleUnits[0];
      setSelectedShareUnitId(
        prefShareMatch
          ? String(prefShareMatch.id)
          : shareEligibleUnits[0]
            ? String(shareEligibleUnits[0].id)
            : ''
      );
    } else {
      setSaleType(initialMode);
      setBuyerSelectionMode(groupedParties.hasAny ? 'existing' : 'new');
      setSelectedPartyKey(defaultPartyKey);
      setFallbackPhone('');
      setBuyerFullName('');
      setBuyerPhone('');
      setSharesCount('1');

      const wholeInitial =
        initialUnitId && availableUnits.some((u) => u.id === initialUnitId)
          ? String(initialUnitId)
          : availableUnits[0]
            ? String(availableUnits[0].id)
            : '';
      setSelectedWholeUnitId(wholeInitial);

      const shareInitial =
        initialUnitId && shareEligibleUnits.some((u) => u.id === initialUnitId)
          ? String(initialUnitId)
          : shareEligibleUnits[0]
            ? String(shareEligibleUnits[0].id)
            : '';
      setSelectedShareUnitId(shareInitial);
    }
    setBuyerBirthdayJalali('');
    setBuyerNationalId('');
    setBuyerAddress('');
    setCustomPricePerSqm('');
    setPaidAmount('');
    setPaymentStatus('paid');
    setDraftPaymentSteps([]);
    setSaleDateJalali(getTodayJalali());
    setBuybackCommitmentDateJalali('');
    setBuybackAlarmDaysBefore(String(DEFAULT_BUYBACK_ALARM_DAYS));
    setNotes(convertingWaitlist ? `تبدیل از لیست انتظار #${convertingWaitlist.id}` : '');
  }, [
    open,
    initialMode,
    initialUnitId,
    convertingWaitlist,
    buyers,
    counterparties,
    groupedParties,
    availableUnits,
    shareEligibleUnits,
  ]);

  const activeUnit = useMemo(() => {
    const id = Number(selectedWholeUnitId);
    return availableUnits.find((u) => u.id === id) ?? null;
  }, [availableUnits, selectedWholeUnitId]);

  const activeShareUnit = useMemo(() => {
    const id = Number(selectedShareUnitId);
    return shareEligibleUnits.find((u) => u.id === id) ?? null;
  }, [shareEligibleUnits, selectedShareUnitId]);

  const activeShareUnitRemaining = useMemo(() => {
    if (!activeShareUnit) return 0;
    const breakdown = summary.unitBreakdowns?.[activeShareUnit.id];
    return breakdown ? breakdown.remainingShares : activeShareUnit.shareEquivalent;
  }, [activeShareUnit, summary.unitBreakdowns]);

  const interestPct = config.interestPercent ?? 0;
  const shareCostUnitPrice = config.shareUnitPrice;
  const shareSaleUnitPrice = applyInterestPercent(shareCostUnitPrice, interestPct);
  const shareAreaPerShare = useMemo(
    () =>
      resolveAreaPerShare({
        unit: activeShareUnit,
        projectAreaSqm: summary.projectAreaSqm,
        projectUsefulAreaSqm: summary.projectUsefulAreaSqm,
        totalShares: config.totalShares,
      }),
    [
      activeShareUnit,
      summary.projectAreaSqm,
      summary.projectUsefulAreaSqm,
      config.totalShares,
    ]
  );
  const shareCostPricePerSqm = computePricePerSqmFromTotal(
    shareCostUnitPrice,
    shareAreaPerShare
  );
  const shareSalePricePerSqm = computePricePerSqmFromTotal(
    shareSaleUnitPrice,
    shareAreaPerShare
  );

  const activeUnitCostPrice = activeUnit
    ? getUnitEffectivePrice(activeUnit, config)
    : 0;
  const activeUnitSalePrice = activeUnit
    ? getUnitSalePrice(activeUnit, config)
    : 0;
  const activeUnitCostPricePerSqm = activeUnit
    ? computePricePerSqmFromTotal(activeUnitCostPrice, activeUnit.areaSqm)
    : 0;
  const activeUnitSalePricePerSqm = activeUnit
    ? computePricePerSqmFromTotal(activeUnitSalePrice, activeUnit.areaSqm)
    : 0;

  const sharesCountNum = parseStrictNumericInput(sharesCount) ?? 0;
  const hasCustomPricePerSqm = customPricePerSqm.trim().length > 0;
  const parsedCustomPricePerSqm = hasCustomPricePerSqm
    ? (parseStrictNumericInput(customPricePerSqm) ?? 0)
    : null;

  const shareOrderCalc = useMemo(() => {
    if (parsedCustomPricePerSqm !== null) {
      return computeShareOrderFromPricePerSqm({
        pricePerSqm: parsedCustomPricePerSqm,
        sharesCount: sharesCountNum,
        areaPerShare: shareAreaPerShare,
      });
    }
    return {
      perSharePrice: shareSaleUnitPrice,
      totalAreaSold: Math.round(sharesCountNum * shareAreaPerShare * 100) / 100,
      totalPrice: Math.max(0, Math.round(sharesCountNum * shareSaleUnitPrice)),
    };
  }, [
    parsedCustomPricePerSqm,
    sharesCountNum,
    shareAreaPerShare,
    shareSaleUnitPrice,
  ]);

  const effectiveUnitPricePerSqm =
    parsedCustomPricePerSqm !== null
      ? parsedCustomPricePerSqm
      : activeUnitSalePricePerSqm;
  const effectiveSharePricePerSqm =
    parsedCustomPricePerSqm !== null
      ? parsedCustomPricePerSqm
      : shareSalePricePerSqm;

  const baseCostEquivalentTotal = useMemo(() => {
    if (saleType === 'share') {
      return Math.max(0, Math.round(sharesCountNum * shareCostUnitPrice));
    }
    return Math.max(0, Math.round(activeUnitCostPrice));
  }, [saleType, sharesCountNum, shareCostUnitPrice, activeUnitCostPrice]);

  const calculatedTotalAmount = useMemo(() => {
    if (saleType === 'share') {
      return shareOrderCalc.totalPrice;
    }
    if (!activeUnit) return 0;
    if (parsedCustomPricePerSqm !== null) {
      return computeTotalPriceFromPerSqm(
        parsedCustomPricePerSqm,
        activeUnit.areaSqm
      );
    }
    return Math.max(0, Math.round(activeUnitSalePrice));
  }, [
    saleType,
    shareOrderCalc.totalPrice,
    activeUnit,
    parsedCustomPricePerSqm,
    activeUnitSalePrice,
  ]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (buyerSelectionMode === 'existing') {
      if (!selectedPartyKey) {
        setError('لطفاً یک طرف‌حساب / خریدار را انتخاب کنید.');
        return;
      }
      if (selectedCounterpartyNeedsPhone) {
        const normalizedFallback = normalizePhoneNumber(fallbackPhone);
        if (!/^\d{8,15}$/.test(normalizedFallback)) {
          setError(
            `برای «${selectedCounterparty?.fullName ?? 'طرف‌حساب'}» شماره تماس ثبت نشده است؛ لطفاً شماره تماس معتبر وارد کنید.`
          );
          return;
        }
      }
    } else {
      if (!buyerFullName.trim() || buyerFullName.trim().length < 2) {
        setError('نام کامل خریدار را وارد کنید.');
        return;
      }
      const normalized = normalizePhoneNumber(buyerPhone);
      if (!/^\d{8,15}$/.test(normalized)) {
        setError('شماره تماس معتبر وارد کنید (مثلاً ۰۹۱۲۳۴۵۶۷۸۹).');
        return;
      }
      if (buyerBirthdayJalali.trim()) {
        const parsedBd = parseJalaliDate(buyerBirthdayJalali.trim());
        if (!parsedBd.valid) {
          setError(
            parsedBd.error ||
              'تاریخ تولد باید در قالب معتبر شمسی YYYY/MM/DD باشد.'
          );
          return;
        }
      }
    }

    let parsedPaid = 0;
    let finalPaymentSteps: ProjectSalePaymentStep[] | undefined;

    if (paymentStatus === 'partial') {
      const parsedStepsRes = parseDraftRowsToSteps(draftPaymentSteps);
      if (parsedStepsRes.error || !parsedStepsRes.steps) {
        setError(parsedStepsRes.error || 'برنامه مراحل پرداخت معتبر نیست.');
        return;
      }
      const plannedSum = parsedStepsRes.steps.reduce((s, st) => s + st.amount, 0);
      if (calculatedTotalAmount > 0 && Math.abs(plannedSum - calculatedTotalAmount) > 1) {
        setError(
          `مجموع مبالغ مراحل (${formatCurrencyValue(plannedSum, project.currency)}) باید با مبلغ کل قرارداد (${formatCurrencyValue(calculatedTotalAmount, project.currency)}) برابر باشد. می‌توانید از دکمه «تطبیق با مانده قرارداد» استفاده کنید.`
        );
        return;
      }
      finalPaymentSteps = parsedStepsRes.steps;
      parsedPaid = finalPaymentSteps.reduce(
        (s, st) => s + (st.status === 'paid' ? st.paidAmount || st.amount : 0),
        0
      );
    } else {
      const p = paidAmount.trim()
        ? parseStrictNumericInput(paidAmount)
        : paymentStatus === 'paid'
          ? calculatedTotalAmount
          : 0;
      if (p === null || p < 0) {
        setError('مبلغ دریافتی معتبر نیست.');
        return;
      }
      parsedPaid = p;
    }

    const payload: Record<string, unknown> = {
      projectId: project.id,
      saleType,
      paidAmount: parsedPaid,
      paymentStatus,
      paymentSteps: finalPaymentSteps,
      saleDateJalali,
      notes: notes.trim(),
      waitlistEntryId: convertingWaitlist?.id ?? null,
    };

    if (buyerSelectionMode === 'existing') {
      if (selectedPartyKey.startsWith('cp:')) {
        payload.counterpartyId = Number(selectedPartyKey.slice(3));
        if (selectedCounterpartyNeedsPhone && fallbackPhone.trim()) {
          payload.fallbackPhone = fallbackPhone.trim();
        }
      } else if (selectedPartyKey.startsWith('buyer:')) {
        payload.buyerId = Number(selectedPartyKey.slice(6));
      }
    } else {
      payload.buyer = {
        fullName: buyerFullName.trim(),
        phone: buyerPhone.trim(),
        birthdayJalali: buyerBirthdayJalali.trim(),
        nationalId: buyerNationalId.trim(),
        address: buyerAddress.trim(),
      };
    }

    if (saleType === 'share') {
      const count = parseStrictNumericInput(sharesCount);
      if (count === null || !Number.isInteger(count) || count <= 0) {
        setError('تعداد سهم باید عدد صحیح بزرگ‌تر از صفر باشد.');
        return;
      }
      if (buybackCommitmentDateJalali.trim()) {
        const parsedCb = parseJalaliDate(buybackCommitmentDateJalali.trim());
        if (!parsedCb.valid) {
          setError(
            parsedCb.error ||
              'تاریخ تعهد بازخرید باید در قالب معتبر شمسی YYYY/MM/DD باشد.'
          );
          return;
        }
        payload.buybackCommitmentDateJalali = parsedCb.normalized;
      }
      const parsedAlarmDays = buybackAlarmDaysBefore.trim()
        ? parseStrictNumericInput(buybackAlarmDaysBefore)
        : DEFAULT_BUYBACK_ALARM_DAYS;
      if (
        parsedAlarmDays === null ||
        !Number.isInteger(parsedAlarmDays) ||
        parsedAlarmDays < 0 ||
        parsedAlarmDays > 365
      ) {
        setError('بازه یادآوری تعهد بازخرید باید عددی بین ۰ تا ۳۶۵ روز باشد.');
        return;
      }
      payload.buybackAlarmDaysBefore = parsedAlarmDays;
      if (projectUnits.length > 0) {
        if (!activeShareUnit) {
          setError('واحدی برای تخصیص این سهام انتخاب نشده یا ظرفیتی باقی نمانده است.');
          return;
        }
        if (count > activeShareUnitRemaining) {
          setError(
            `تعداد سهم درخواستی (${toPersianDigits(count)}) بیشتر از سهام باقی‌مانده «${activeShareUnit.title}» (${toPersianDigits(activeShareUnitRemaining)} سهم) است.`
          );
          return;
        }
        payload.unitId = activeShareUnit.id;
      }
      if (count > summary.remainingShares) {
        setError(
          `تعداد سهم درخواستی از ظرفیت باقی‌مانده (${toPersianDigits(summary.remainingShares)} سهم) بیشتر است.`
        );
        return;
      }
      payload.sharesCount = count;
      if (customPricePerSqm.trim()) {
        const rate = parseStrictNumericInput(customPricePerSqm);
        if (rate === null || rate < 0) {
          setError('قیمت هر متر مربع معتبر نیست.');
          return;
        }
        const computed = computeShareOrderFromPricePerSqm({
          pricePerSqm: rate,
          sharesCount: count,
          areaPerShare: shareAreaPerShare,
        });
        payload.unitPriceApplied = computed.perSharePrice;
      } else {
        payload.unitPriceApplied = shareSaleUnitPrice;
      }
    } else {
      if (!activeUnit) {
        setError('واحد معتبری برای فروش انتخاب نشده است.');
        return;
      }
      payload.unitId = activeUnit.id;
      if (customPricePerSqm.trim()) {
        const rate = parseStrictNumericInput(customPricePerSqm);
        if (rate === null || rate < 0) {
          setError('قیمت هر متر مربع معتبر نیست.');
          return;
        }
        payload.unitPriceApplied = computeTotalPriceFromPerSqm(
          rate,
          activeUnit.areaSqm
        );
      } else {
        payload.unitPriceApplied = activeUnitSalePrice;
      }
    }

    setSaving(true);
    const err = await onSubmit(payload);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  const stepsPaidSum = draftPaymentSteps.reduce((s, row) => {
    if (row.status !== 'paid') return s;
    const p = row.paidAmount.trim()
      ? (parseStrictNumericInput(row.paidAmount) ?? 0)
      : (parseStrictNumericInput(row.amount) ?? 0);
    return s + Math.max(0, Math.round(p));
  }, 0);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-order-modal-title"
    >
      <div
        className={`flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ${
          paymentStatus === 'partial' ? 'max-w-3xl' : 'max-w-2xl'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h3
              id="create-order-modal-title"
              className="text-base font-bold text-slate-900"
            >
              ثبت فروش جدید — {project.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
              ظرفیت باقی‌مانده: {formatNumberFa(summary.remainingShares)} سهم از{' '}
              {formatNumberFa(summary.totalShares)} سهم
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره ثبت فروش"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-5">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            {/* Sale mode */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">
                نوع معامله
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSaleType('share');
                    setCustomPricePerSqm('');
                  }}
                  className={`rounded-lg border px-3 py-2.5 text-xs font-semibold text-right transition-colors ${
                    saleType === 'share'
                      ? 'border-sky-700 bg-sky-50 text-sky-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div>فروش سهمی (محاسبه از قیمت متری)</div>
                  <div className="mt-0.5 text-[11px] font-normal text-slate-600 tabular-nums">
                    متری تمام‌شده: {formatCurrencyValue(shareCostPricePerSqm, project.currency)}
                    <span className="mx-1">·</span>
                    <strong className="text-emerald-800">
                      با {formatPercentFa(interestPct)} سود:{' '}
                      {formatCurrencyValue(shareSalePricePerSqm, project.currency)}
                    </strong>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSaleType('unit');
                    setCustomPricePerSqm('');
                  }}
                  className={`rounded-lg border px-3 py-2.5 text-xs font-semibold text-right transition-colors ${
                    saleType === 'unit'
                      ? 'border-sky-700 bg-sky-50 text-sky-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div>فروش واحد کامل (طبقه ثابت)</div>
                  <div className="mt-0.5 text-[11px] font-normal text-slate-500 tabular-nums">
                    {formatNumberFa(availableUnits.length)} واحد قابل فروش
                  </div>
                </button>
              </div>
            </div>

            {/* Buyer account selection */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  مشخصات خریدار / سهامدار (متصل به طرف‌حساب‌ها و همکاران)
                </span>
                {groupedParties.hasAny && (
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setBuyerSelectionMode('existing')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        buyerSelectionMode === 'existing'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      انتخاب از طرف‌حساب‌ها
                    </button>
                    <button
                      type="button"
                      onClick={() => setBuyerSelectionMode('new')}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        buyerSelectionMode === 'new'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      خریدار جدید
                    </button>
                  </div>
                )}
              </div>

              {buyerSelectionMode === 'existing' && groupedParties.hasAny ? (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="order-buyer-select"
                      className="block text-xs font-medium text-slate-700"
                    >
                      انتخاب شخص / شرکت از طرف‌حساب‌ها و همکاران
                    </label>
                    <select
                      id="order-buyer-select"
                      value={selectedPartyKey}
                      onChange={(e) => {
                        setSelectedPartyKey(e.target.value);
                        setFallbackPhone('');
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                    >
                      {groupedParties.buyerCat.length > 0 && (
                        <optgroup label={`دسته‌بندی «${DEFAULT_BUYER_CATEGORY_NAME}»`}>
                          {groupedParties.buyerCat.map((cp) => (
                            <option key={`cp:${cp.id}`} value={`cp:${cp.id}`}>
                              {cp.fullName} —{' '}
                              {cp.phone
                                ? toPersianDigits(cp.phone)
                                : 'بدون شماره تماس'}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {groupedParties.others.length > 0 && (
                        <optgroup label="سایر طرف‌حساب‌ها و همکاران">
                          {groupedParties.others.map((cp) => (
                            <option key={`cp:${cp.id}`} value={`cp:${cp.id}`}>
                              {cp.fullName}
                              {cp.categoryName ? ` (${cp.categoryName})` : ''} —{' '}
                              {cp.phone
                                ? toPersianDigits(cp.phone)
                                : 'بدون شماره تماس'}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {groupedParties.unlinkedBuyers.length > 0 && (
                        <optgroup label="سایر حساب‌های خریدار قبلی">
                          {groupedParties.unlinkedBuyers.map((b) => (
                            <option key={`buyer:${b.id}`} value={`buyer:${b.id}`}>
                              {b.fullName} — {toPersianDigits(b.phone)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  {selectedCounterpartyNeedsPhone && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                      <label
                        htmlFor="order-fallback-phone"
                        className="block text-xs font-semibold text-amber-950"
                      >
                        برای «{selectedCounterparty?.fullName}» شماره تماس ثبت نشده است. لطفاً شماره تماس را وارد کنید:
                      </label>
                      <input
                        id="order-fallback-phone"
                        type="tel"
                        dir="ltr"
                        placeholder="09123456789"
                        value={fallbackPhone}
                        onChange={(e) => setFallbackPhone(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs tabular-nums focus:border-amber-700 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="order-buyer-name"
                        className="block text-xs font-medium text-slate-700"
                      >
                        نام و نام خانوادگی <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="order-buyer-name"
                        type="text"
                        placeholder="مثلاً علی رضایی"
                        value={buyerFullName}
                        onChange={(e) => setBuyerFullName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="order-buyer-phone"
                        className="block text-xs font-medium text-slate-700"
                      >
                        شماره تماس <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="order-buyer-phone"
                        type="tel"
                        dir="ltr"
                        placeholder="09123456789"
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="order-buyer-birthday"
                        className="block text-xs font-medium text-slate-700"
                      >
                        تاریخ تولد (شمسی، اختیاری)
                      </label>
                      <input
                        id="order-buyer-birthday"
                        type="text"
                        dir="ltr"
                        placeholder="1368/05/12"
                        value={buyerBirthdayJalali}
                        onChange={(e) => setBuyerBirthdayJalali(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="order-buyer-national-id"
                        className="block text-xs font-medium text-slate-700"
                      >
                        کد ملی (اختیاری)
                      </label>
                      <input
                        id="order-buyer-national-id"
                        type="text"
                        dir="ltr"
                        inputMode="numeric"
                        placeholder="0012345678"
                        value={buyerNationalId}
                        onChange={(e) => setBuyerNationalId(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="order-buyer-address"
                      className="block text-xs font-medium text-slate-700"
                    >
                      آدرس (اختیاری)
                    </label>
                    <input
                      id="order-buyer-address"
                      type="text"
                      placeholder="نشانی محل سکونت یا کار..."
                      value={buyerAddress}
                      onChange={(e) => setBuyerAddress(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    این شخص به‌طور خودکار در بخش «طرف‌حساب‌ها و همکاران» زیرمجموعه دسته «{DEFAULT_BUYER_CATEGORY_NAME}» ثبت می‌شود.
                  </p>
                </div>
              )}
            </div>

            {/* Quantity or Unit selection */}
            {saleType === 'share' ? (
              <div className="space-y-4">
                {projectUnits.length > 0 && (
                  <div>
                    <label
                      htmlFor="order-share-unit-select"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      تخصیص سهام به واحد / خانه مشخص (الزامی)
                    </label>
                    <select
                      id="order-share-unit-select"
                      value={selectedShareUnitId}
                      onChange={(e) => setSelectedShareUnitId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                    >
                      {shareEligibleUnits.length === 0 ? (
                        <option value="">
                          هیچ واحدی با ظرفیت سهم باقی‌مانده یافت نشد
                        </option>
                      ) : (
                        shareEligibleUnits.map((u) => {
                          const bd = summary.unitBreakdowns?.[u.id];
                          const rem = bd ? bd.remainingShares : u.shareEquivalent;
                          const sold = bd ? bd.directSharesSold : 0;
                          return (
                            <option key={u.id} value={u.id}>
                              {u.title} — طبقه {toPersianDigits(u.floorNumber)} —{' '}
                              {formatNumberFa(rem)} از{' '}
                              {formatNumberFa(u.shareEquivalent)} سهم باقی‌مانده
                              {sold > 0
                                ? ` (${formatNumberFa(sold)} سهم فروخته‌شده)`
                                : ''}
                            </option>
                          );
                        })
                      )}
                    </select>
                    <p className="mt-1 text-[11px] text-amber-800">
                      با فروش حتی ۱ سهم از یک واحد، امکان فروش کامل آن واحد بسته می‌شود تا از فروش هم‌زمان جلوگیری شود.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="order-shares-count"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      تعداد سهم (مثلاً ۱ یا ۶۰ سهم)
                    </label>
                    <input
                      id="order-shares-count"
                      type="text"
                      inputMode="numeric"
                      value={sharesCount}
                      onChange={(e) => setSharesCount(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold tabular-nums focus:border-sky-700 focus:outline-none"
                    />
                    {activeShareUnit && (
                      <span className="mt-1 block text-[11px] text-slate-500 tabular-nums">
                        ظرفیت باقی‌مانده «{activeShareUnit.title}»:{' '}
                        <strong className="text-slate-800">
                          {formatNumberFa(activeShareUnitRemaining)} سهم
                        </strong>
                      </span>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="order-share-price-override"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      قیمت فروش هر متر مربع با {formatPercentFa(interestPct)} سود ({project.currency})
                    </label>
                    <PriceNumberInput
                      id="order-share-price-override"
                      placeholder={String(shareSalePricePerSqm)}
                      value={customPricePerSqm}
                      onChange={setCustomPricePerSqm}
                      currency={project.currency}
                    />
                    <span className="mt-1 block text-[11px] text-slate-500 tabular-nums">
                      متری تمام‌شده: {formatCurrencyValue(shareCostPricePerSqm, project.currency)}
                      <span className="mx-1">·</span>
                      هر سهم ({formatNumberFa(shareAreaPerShare, { maxDecimals: 2 })} متر):{' '}
                      <strong className="text-slate-700">
                        {formatCurrencyValue(shareOrderCalc.perSharePrice, project.currency)}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Buyback commitment & alarm */}
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
                  <div>
                    <div className="text-xs font-bold text-amber-950">
                      زمان تعهد بازخرید سهام و یادآوری هشدار
                    </div>
                    <p className="text-[11px] text-amber-900/80">
                      در صورت تعیین تاریخ تعهد، سامانه به‌طور پیش‌فرض ۲ هفته (۱۴ روز) پیش از سررسید هشدار می‌دهد.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <JalaliDatePicker
                        label="تاریخ تعهد بازخرید / فروش (اختیاری)"
                        value={buybackCommitmentDateJalali}
                        onChange={setBuybackCommitmentDateJalali}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="order-buyback-alarm-days"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        هشدار چند روز قبل از سررسید؟
                      </label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          id="order-buyback-alarm-days"
                          type="text"
                          dir="ltr"
                          inputMode="numeric"
                          value={buybackAlarmDaysBefore}
                          onChange={(e) => setBuybackAlarmDaysBefore(e.target.value)}
                          className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold tabular-nums focus:border-amber-700 focus:outline-none"
                        />
                        <span className="text-[11px] text-slate-600">روز قبل</span>
                        <div className="flex items-center gap-1 mr-auto">
                          {[7, 14, 30].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setBuybackAlarmDaysBefore(String(d))}
                              className={`rounded-md border px-2 py-1 text-[10px] font-semibold tabular-nums ${
                                Number(parseStrictNumericInput(buybackAlarmDaysBefore)) === d
                                  ? 'border-amber-700 bg-amber-700 text-white'
                                  : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {toPersianDigits(d)} روز
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="order-unit-select"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    انتخاب واحد (طبقه و متراژ ثابت)
                  </label>
                  <select
                    id="order-unit-select"
                    value={selectedWholeUnitId}
                    onChange={(e) => {
                      setSelectedWholeUnitId(e.target.value);
                      setCustomPricePerSqm('');
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                  >
                    {availableUnits.length === 0 ? (
                      <option value="">
                        واحد کاملِ بدون فروش سهمی موجود نیست
                      </option>
                    ) : (
                      availableUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.title} — طبقه {toPersianDigits(u.floorNumber)} —{' '}
                          {formatNumberFa(u.areaSqm)} متر ({formatNumberFa(u.shareEquivalent)} سهم)
                        </option>
                      ))
                    )}
                  </select>
                  {blockedWholeUnitsCount > 0 && (
                    <span className="mt-1 block text-[11px] text-amber-800 tabular-nums">
                      {formatNumberFa(blockedWholeUnitsCount)} واحد به دلیل فروش بخشی از سهام، از فهرست فروش کامل حذف شده‌اند.
                    </span>
                  )}
                </div>
                <div>
                  <label
                    htmlFor="order-unit-price-override"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    قیمت فروش هر متر مربع با {formatPercentFa(interestPct)} سود ({project.currency})
                  </label>
                  <PriceNumberInput
                    id="order-unit-price-override"
                    placeholder={String(activeUnitSalePricePerSqm)}
                    value={customPricePerSqm}
                    onChange={setCustomPricePerSqm}
                    currency={project.currency}
                  />
                  {activeUnit && (
                    <span className="mt-1 block text-[11px] text-slate-500 tabular-nums">
                      متراژ: {formatNumberFa(activeUnit.areaSqm, { maxDecimals: 2 })} متر
                      <span className="mx-1">·</span>
                      متری تمام‌شده: {formatCurrencyValue(activeUnitCostPricePerSqm, project.currency)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Total preview + payment */}
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-2 tabular-nums">
              <div className="text-[11px] text-sky-900/90">
                {saleType === 'share'
                  ? `محاسبه خودکار: ${formatNumberFa(sharesCountNum)} سهم (${formatNumberFa(shareOrderCalc.totalAreaSold, { maxDecimals: 2 })} متر) × ${formatCurrencyValue(effectiveSharePricePerSqm, project.currency)} در هر متر`
                  : activeUnit
                    ? `محاسبه خودکار: ${formatNumberFa(activeUnit.areaSqm, { maxDecimals: 2 })} متر × ${formatCurrencyValue(effectiveUnitPricePerSqm, project.currency)} در هر متر`
                    : 'واحدی انتخاب نشده است'}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 items-center">
                <div>
                  <span className="block text-[11px] text-slate-600">
                    بهای تمام‌شده پایه (بدون سود):
                  </span>
                  <span className="text-sm font-bold text-slate-800">
                    {formatCurrencyValue(baseCostEquivalentTotal, project.currency)}
                  </span>
                </div>
                <div className="sm:text-left">
                  <span className="block text-[11px] font-semibold text-sky-900">
                    {saleType === 'share'
                      ? `جمع مبلغ قرارداد فروش سهام (با ${formatPercentFa(interestPct)} سود):`
                      : `قیمت کل خانه / واحد (با ${formatPercentFa(interestPct)} سود):`}
                  </span>
                  <span className="text-base font-extrabold text-emerald-800">
                    {formatCurrencyValue(calculatedTotalAmount, project.currency)}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="order-payment-status"
                  className="block text-xs font-semibold text-slate-700"
                >
                  وضعیت پرداخت
                </label>
                <select
                  id="order-payment-status"
                  value={paymentStatus}
                  onChange={(e) => {
                    const next = e.target.value as ProjectSalePaymentStatus;
                    setPaymentStatus(next);
                    if (next === 'partial' && draftPaymentSteps.length === 0) {
                      setDraftPaymentSteps(
                        stepsToDraftRows(
                          buildEvenPaymentSteps({
                            totalAmount: calculatedTotalAmount,
                            stepCount: 3,
                            startDateJalali: saleDateJalali || getTodayJalali(),
                            firstStepPaid: true,
                          })
                        )
                      );
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                >
                  <option value="paid">تسویه کامل</option>
                  <option value="partial">پرداخت مرحله‌ای (اقساط از ابتدا)</option>
                  <option value="pending">در انتظار پرداخت</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="order-paid-amount"
                  className="block text-xs font-semibold text-slate-700"
                >
                  مبلغ دریافتی تاکنون
                </label>
                {paymentStatus === 'partial' ? (
                  <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-emerald-800 tabular-nums">
                    {formatCurrencyValue(stepsPaidSum, project.currency)}
                    <span className="block text-[10px] font-normal text-slate-500">
                      محاسبه خودکار از مراحل انجام‌شده
                    </span>
                  </div>
                ) : (
                  <PriceNumberInput
                    id="order-paid-amount"
                    placeholder={
                      paymentStatus === 'paid'
                        ? String(calculatedTotalAmount)
                        : '0'
                    }
                    value={paidAmount}
                    onChange={setPaidAmount}
                    currency={project.currency}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                  />
                )}
              </div>
              <div>
                <JalaliDatePicker
                  label="تاریخ معامله"
                  value={saleDateJalali}
                  onChange={setSaleDateJalali}
                />
              </div>
            </div>

            {paymentStatus === 'partial' && (
              <PaymentStepsEditor
                rows={draftPaymentSteps}
                onChange={setDraftPaymentSteps}
                totalAmount={calculatedTotalAmount}
                currency={project.currency}
                defaultStartDateJalali={saleDateJalali}
              />
            )}

            <div>
              <label
                htmlFor="order-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات قرارداد
              </label>
              <textarea
                id="order-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ثبت...' : 'ثبت قطعی فروش'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface WaitlistModalProps {
  open: boolean;
  project: Project;
  units: ProjectSaleUnit[];
  buyers: ProjectBuyerAccount[];
  counterparties?: Counterparty[];
  floorNumbers: number[];
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<string | null>;
}

export function WaitlistModal({
  open,
  project,
  units,
  buyers,
  counterparties = [],
  floorNumbers,
  onClose,
  onSubmit,
}: WaitlistModalProps) {
  const [buyerSelectionMode, setBuyerSelectionMode] = useState<'existing' | 'new'>('existing');
  const [selectedPartyKey, setSelectedPartyKey] = useState('');
  const [fallbackPhone, setFallbackPhone] = useState('');
  const [buyerFullName, setBuyerFullName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerBirthdayJalali, setBuyerBirthdayJalali] = useState('');
  const [buyerAddress, setBuyerAddress] = useState('');
  const [interestType, setInterestType] =
    useState<ProjectWaitlistInterestType>('share');
  const [requestedShares, setRequestedShares] = useState('');
  const [preferredFloor, setPreferredFloor] = useState('');
  const [preferredUnitId, setPreferredUnitId] = useState('');
  const [maxBudget, setMaxBudget] = useState('');
  const [requestedDateJalali, setRequestedDateJalali] = useState(getTodayJalali());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const groupedParties = useMemo(() => {
    const buyerCat: Counterparty[] = [];
    const others: Counterparty[] = [];
    for (const cp of counterparties) {
      if ((cp.categoryName ?? '').trim() === DEFAULT_BUYER_CATEGORY_NAME) {
        buyerCat.push(cp);
      } else {
        others.push(cp);
      }
    }
    const linkedCpIds = new Set(
      buyers
        .map((b) => b.counterpartyId)
        .filter((id): id is number => typeof id === 'number' && id > 0)
    );
    const unlinkedBuyers = buyers.filter(
      (b) =>
        !(typeof b.counterpartyId === 'number' && linkedCpIds.has(b.counterpartyId) && counterparties.some((cp) => cp.id === b.counterpartyId))
    );
    return {
      buyerCat,
      others,
      unlinkedBuyers,
      hasAny: buyerCat.length > 0 || others.length > 0 || unlinkedBuyers.length > 0,
    };
  }, [counterparties, buyers]);

  const selectedCounterparty = useMemo(() => {
    if (!selectedPartyKey.startsWith('cp:')) return null;
    const id = Number(selectedPartyKey.slice(3));
    return counterparties.find((cp) => cp.id === id) ?? null;
  }, [selectedPartyKey, counterparties]);

  const selectedCounterpartyNeedsPhone = Boolean(
    buyerSelectionMode === 'existing' &&
      selectedCounterparty &&
      !/^\d{8,15}$/.test(normalizePhoneNumber(selectedCounterparty.phone ?? ''))
  );

  useEffect(() => {
    if (!open) return;
    const defaultPartyKey =
      groupedParties.buyerCat[0]
        ? `cp:${groupedParties.buyerCat[0].id}`
        : groupedParties.others[0]
          ? `cp:${groupedParties.others[0].id}`
          : groupedParties.unlinkedBuyers[0]
            ? `buyer:${groupedParties.unlinkedBuyers[0].id}`
            : '';
    setBuyerSelectionMode(groupedParties.hasAny ? 'existing' : 'new');
    setSelectedPartyKey(defaultPartyKey);
    setFallbackPhone('');
    setBuyerFullName('');
    setBuyerPhone('');
    setBuyerBirthdayJalali('');
    setBuyerAddress('');
    setInterestType('share');
    setRequestedShares('');
    setPreferredFloor('');
    setPreferredUnitId('');
    setMaxBudget('');
    setRequestedDateJalali(getTodayJalali());
    setNotes('');
    setError(null);
  }, [open, groupedParties]);

  if (!open) return null;

  const projectUnits = units.filter((u) => u.projectId === project.id);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (buyerSelectionMode === 'existing') {
      if (!selectedPartyKey) {
        setError('لطفاً متقاضی را از طرف‌حساب‌ها انتخاب کنید.');
        return;
      }
      if (selectedCounterpartyNeedsPhone) {
        if (!/^\d{8,15}$/.test(normalizePhoneNumber(fallbackPhone))) {
          setError('شماره تماس معتبر برای این طرف‌حساب وارد کنید.');
          return;
        }
      }
    } else {
      if (!buyerFullName.trim() || buyerFullName.trim().length < 2) {
        setError('نام و نام خانوادگی متقاضی الزامی است.');
        return;
      }
      if (!/^\d{8,15}$/.test(normalizePhoneNumber(buyerPhone))) {
        setError('شماره تماس معتبر وارد کنید.');
        return;
      }
      if (buyerBirthdayJalali.trim()) {
        const parsedBd = parseJalaliDate(buyerBirthdayJalali.trim());
        if (!parsedBd.valid) {
          setError(
            parsedBd.error ||
              'تاریخ تولد باید در قالب معتبر شمسی YYYY/MM/DD باشد.'
          );
          return;
        }
      }
    }

    const parsedShares = requestedShares.trim()
      ? parseStrictNumericInput(requestedShares)
      : null;
    if (
      parsedShares !== null &&
      (!Number.isInteger(parsedShares) || parsedShares < 1)
    ) {
      setError('تعداد سهام درخواستی باید عدد صحیح مثبت باشد.');
      return;
    }

    const parsedBudget = maxBudget.trim()
      ? parseStrictNumericInput(maxBudget)
      : null;
    if (parsedBudget !== null && parsedBudget < 0) {
      setError('سقف بودجه معتبر نیست.');
      return;
    }

    const payload: Record<string, unknown> = {
      projectId: project.id,
      interestType,
      requestedShares: parsedShares,
      preferredFloor: preferredFloor ? Number(preferredFloor) : null,
      preferredUnitId: preferredUnitId ? Number(preferredUnitId) : null,
      maxBudget: parsedBudget,
      requestedDateJalali,
      notes: notes.trim(),
    };
    if (buyerSelectionMode === 'existing') {
      if (selectedPartyKey.startsWith('cp:')) {
        payload.counterpartyId = Number(selectedPartyKey.slice(3));
        if (selectedCounterpartyNeedsPhone && fallbackPhone.trim()) {
          payload.fallbackPhone = fallbackPhone.trim();
        }
      } else if (selectedPartyKey.startsWith('buyer:')) {
        payload.buyerId = Number(selectedPartyKey.slice(6));
      }
    } else {
      payload.buyer = {
        fullName: buyerFullName.trim(),
        phone: buyerPhone.trim(),
        birthdayJalali: buyerBirthdayJalali.trim(),
        address: buyerAddress.trim(),
      };
    }

    setSaving(true);
    const err = await onSubmit(payload);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="waitlist-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <h3
            id="waitlist-modal-title"
            className="text-base font-bold text-slate-900"
          >
            افزودن به لیست انتظار — {project.name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره لیست انتظار"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  متقاضی (از طرف‌حساب‌ها و همکاران)
                </span>
                {groupedParties.hasAny && (
                  <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setBuyerSelectionMode('existing')}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        buyerSelectionMode === 'existing'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      طرف‌حساب موجود
                    </button>
                    <button
                      type="button"
                      onClick={() => setBuyerSelectionMode('new')}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        buyerSelectionMode === 'new'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      متقاضی جدید
                    </button>
                  </div>
                )}
              </div>

              {buyerSelectionMode === 'existing' && groupedParties.hasAny ? (
                <div className="space-y-2">
                  <select
                    aria-label="انتخاب متقاضی از طرف‌حساب‌ها"
                    value={selectedPartyKey}
                    onChange={(e) => {
                      setSelectedPartyKey(e.target.value);
                      setFallbackPhone('');
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                  >
                    {groupedParties.buyerCat.length > 0 && (
                      <optgroup label={`دسته‌بندی «${DEFAULT_BUYER_CATEGORY_NAME}»`}>
                        {groupedParties.buyerCat.map((cp) => (
                          <option key={`cp:${cp.id}`} value={`cp:${cp.id}`}>
                            {cp.fullName} —{' '}
                            {cp.phone
                              ? toPersianDigits(cp.phone)
                              : 'بدون شماره تماس'}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {groupedParties.others.length > 0 && (
                      <optgroup label="سایر طرف‌حساب‌ها و همکاران">
                        {groupedParties.others.map((cp) => (
                          <option key={`cp:${cp.id}`} value={`cp:${cp.id}`}>
                            {cp.fullName}
                            {cp.categoryName ? ` (${cp.categoryName})` : ''} —{' '}
                            {cp.phone
                              ? toPersianDigits(cp.phone)
                              : 'بدون شماره تماس'}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {groupedParties.unlinkedBuyers.length > 0 && (
                      <optgroup label="سایر حساب‌های خریدار قبلی">
                        {groupedParties.unlinkedBuyers.map((b) => (
                          <option key={`buyer:${b.id}`} value={`buyer:${b.id}`}>
                            {b.fullName} — {toPersianDigits(b.phone)}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  {selectedCounterpartyNeedsPhone && (
                    <input
                      type="tel"
                      dir="ltr"
                      aria-label="شماره تماس متقاضی"
                      placeholder="شماره تماس (مثال: 09123456789)"
                      value={fallbackPhone}
                      onChange={(e) => setFallbackPhone(e.target.value)}
                      className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-amber-700 focus:outline-none"
                    />
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="wl-buyer-name"
                        className="block text-[11px] font-medium text-slate-700"
                      >
                        نام و نام خانوادگی <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="wl-buyer-name"
                        type="text"
                        value={buyerFullName}
                        onChange={(e) => setBuyerFullName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="wl-buyer-phone"
                        className="block text-[11px] font-medium text-slate-700"
                      >
                        شماره تماس <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="wl-buyer-phone"
                        type="tel"
                        dir="ltr"
                        placeholder="09123456789"
                        value={buyerPhone}
                        onChange={(e) => setBuyerPhone(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="wl-buyer-birthday"
                        className="block text-[11px] font-medium text-slate-700"
                      >
                        تاریخ تولد (اختیاری)
                      </label>
                      <input
                        id="wl-buyer-birthday"
                        type="text"
                        dir="ltr"
                        placeholder="1368/05/12"
                        value={buyerBirthdayJalali}
                        onChange={(e) => setBuyerBirthdayJalali(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="wl-buyer-address"
                        className="block text-[11px] font-medium text-slate-700"
                      >
                        آدرس (اختیاری)
                      </label>
                      <input
                        id="wl-buyer-address"
                        type="text"
                        value={buyerAddress}
                        onChange={(e) => setBuyerAddress(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-sky-700 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="wl-interest-type"
                  className="block text-xs font-semibold text-slate-700"
                >
                  نوع درخواست
                </label>
                <select
                  id="wl-interest-type"
                  value={interestType}
                  onChange={(e) =>
                    setInterestType(
                      e.target.value as ProjectWaitlistInterestType
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                >
                  <option value="share">خرید سهم</option>
                  <option value="unit">خرید واحد کامل</option>
                  <option value="either">فرقی ندارد (سهم یا واحد)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="wl-requested-shares"
                  className="block text-xs font-semibold text-slate-700"
                >
                  تعداد سهام درخواستی (اختیاری)
                </label>
                <input
                  id="wl-requested-shares"
                  type="text"
                  inputMode="numeric"
                  placeholder="مثلاً 50"
                  value={requestedShares}
                  onChange={(e) => setRequestedShares(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="wl-floor"
                  className="block text-xs font-semibold text-slate-700"
                >
                  طبقه موردنظر (اختیاری)
                </label>
                <select
                  id="wl-floor"
                  value={preferredFloor}
                  onChange={(e) => setPreferredFloor(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                >
                  <option value="">تعیین‌نشده</option>
                  {floorNumbers.map((f) => (
                    <option key={f} value={f}>
                      طبقه {toPersianDigits(f)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="wl-unit"
                  className="block text-xs font-semibold text-slate-700"
                >
                  واحد خاص (اختیاری)
                </label>
                <select
                  id="wl-unit"
                  value={preferredUnitId}
                  onChange={(e) => setPreferredUnitId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                >
                  <option value="">انتخاب نشده</option>
                  {projectUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.title} (طبقه {toPersianDigits(u.floorNumber)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="wl-budget"
                  className="block text-xs font-semibold text-slate-700"
                >
                  سقف بودجه ({project.currency})
                </label>
                <PriceNumberInput
                  id="wl-budget"
                  value={maxBudget}
                  onChange={setMaxBudget}
                  currency={project.currency}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                />
              </div>
              <div>
                <JalaliDatePicker
                  label="تاریخ ثبت"
                  value={requestedDateJalali}
                  onChange={setRequestedDateJalali}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="wl-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات
              </label>
              <textarea
                id="wl-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ثبت...' : 'ثبت در لیست انتظار'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface BuyerAccountModalProps {
  open: boolean;
  initialBuyer: ProjectBuyerAccount | null;
  onClose: () => void;
  onSave: (
    payload: Record<string, unknown>,
    buyerId?: number
  ) => Promise<string | null>;
}

export function BuyerAccountModal({
  open,
  initialBuyer,
  onClose,
  onSave,
}: BuyerAccountModalProps) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [birthdayJalali, setBirthdayJalali] = useState('');
  const [address, setAddress] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFullName(initialBuyer?.fullName ?? '');
    setPhone(initialBuyer?.phone ?? '');
    setBirthdayJalali(initialBuyer?.birthdayJalali ?? '');
    setAddress(initialBuyer?.address ?? '');
    setNationalId(initialBuyer?.nationalId ?? '');
    setNotes(initialBuyer?.notes ?? '');
    setError(null);
  }, [open, initialBuyer]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('نام و نام خانوادگی حداقل ۲ کاراکتر باید باشد.');
      return;
    }
    if (!/^\d{8,15}$/.test(normalizePhoneNumber(phone))) {
      setError('شماره تماس معتبر وارد کنید.');
      return;
    }
    if (birthdayJalali.trim()) {
      const parsedBd = parseJalaliDate(birthdayJalali.trim());
      if (!parsedBd.valid) {
        setError(
          parsedBd.error || 'تاریخ تولد باید در قالب شمسی YYYY/MM/DD باشد.'
        );
        return;
      }
    }
    setSaving(true);
    const err = await onSave(
      {
        fullName: fullName.trim(),
        phone: phone.trim(),
        birthdayJalali: birthdayJalali.trim(),
        address: address.trim(),
        nationalId: nationalId.trim(),
        notes: notes.trim(),
      },
      initialBuyer?.id
    );
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="buyer-account-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <h3
            id="buyer-account-modal-title"
            className="text-base font-bold text-slate-900"
          >
            {initialBuyer ? 'ویرایش حساب خریدار' : 'ایجاد حساب خریدار / سهامدار'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره حساب خریدار"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <p className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900">
              این حساب به‌طور یکپارچه در «طرف‌حساب‌ها و همکاران» زیرمجموعه دسته‌بندی «{DEFAULT_BUYER_CATEGORY_NAME}» ذخیره و همگام‌سازی می‌شود.
            </p>

            <div>
              <label
                htmlFor="buyer-fullname"
                className="block text-xs font-semibold text-slate-700"
              >
                نام و نام خانوادگی <span className="text-red-600">*</span>
              </label>
              <input
                id="buyer-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="buyer-phone"
                  className="block text-xs font-semibold text-slate-700"
                >
                  شماره تماس (شناسه یکتا) <span className="text-red-600">*</span>
                </label>
                <input
                  id="buyer-phone"
                  type="tel"
                  dir="ltr"
                  placeholder="09123456789"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="buyer-national-id"
                  className="block text-xs font-semibold text-slate-700"
                >
                  کد ملی (اختیاری)
                </label>
                <input
                  id="buyer-national-id"
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  value={nationalId}
                  onChange={(e) => setNationalId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="buyer-birthday"
                className="block text-xs font-semibold text-slate-700"
              >
                تاریخ تولد (شمسی، اختیاری)
              </label>
              <input
                id="buyer-birthday"
                type="text"
                dir="ltr"
                placeholder="1368/05/12"
                value={birthdayJalali}
                onChange={(e) => setBirthdayJalali(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="buyer-address"
                className="block text-xs font-semibold text-slate-700"
              >
                آدرس (اختیاری)
              </label>
              <textarea
                id="buyer-address"
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="نشانی کامل..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="buyer-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات
              </label>
              <textarea
                id="buyer-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره حساب'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface OrderPaymentModalProps {
  open: boolean;
  order: ProjectSaleOrder | null;
  project: Project;
  onClose: () => void;
  onSave: (params: {
    orderId: number;
    paidAmount: number;
    paymentStatus: ProjectSalePaymentStatus;
    paymentSteps?: ProjectSalePaymentStep[];
    notes: string;
  }) => Promise<string | null>;
}

export function OrderPaymentModal({
  open,
  order,
  project,
  onClose,
  onSave,
}: OrderPaymentModalProps) {
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentStatus, setPaymentStatus] =
    useState<ProjectSalePaymentStatus>('partial');
  const [useStepsMode, setUseStepsMode] = useState(false);
  const [draftSteps, setDraftSteps] = useState<DraftPaymentStepRow[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !order) return;
    setPaidAmount(String(order.paidAmount ?? 0));
    setPaymentStatus(order.paymentStatus);
    if (order.paymentSteps && order.paymentSteps.length > 0) {
      setUseStepsMode(true);
      setDraftSteps(stepsToDraftRows(order.paymentSteps));
    } else {
      setUseStepsMode(false);
      setDraftSteps([]);
    }
    setNotes(order.notes ?? '');
    setError(null);
  }, [open, order]);

  if (!open || !order) return null;

  const enableStepsMode = () => {
    if (draftSteps.length === 0) {
      setDraftSteps(
        stepsToDraftRows(
          buildEvenPaymentSteps({
            totalAmount: order.totalAmount,
            stepCount: 3,
            startDateJalali: order.saleDateJalali || getTodayJalali(),
            downPaymentAmount:
              order.paidAmount > 0 && order.paidAmount < order.totalAmount
                ? order.paidAmount
                : undefined,
            firstStepPaid: order.paidAmount > 0,
          })
        )
      );
    }
    setUseStepsMode(true);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (useStepsMode) {
      const parsed = parseDraftRowsToSteps(draftSteps);
      if (parsed.error || !parsed.steps) {
        setError(parsed.error || 'مراحل پرداخت معتبر نیستند.');
        return;
      }
      const plannedSum = parsed.steps.reduce((s, st) => s + st.amount, 0);
      if (order.totalAmount > 0 && Math.abs(plannedSum - order.totalAmount) > 1) {
        setError(
          `مجموع مبالغ مراحل (${formatCurrencyValue(plannedSum, project.currency)}) باید با مبلغ کل قرارداد (${formatCurrencyValue(order.totalAmount, project.currency)}) برابر باشد.`
        );
        return;
      }
      const paidSum = parsed.steps.reduce(
        (s, st) => s + (st.status === 'paid' ? st.paidAmount || st.amount : 0),
        0
      );
      const derivedStatus: ProjectSalePaymentStatus =
        paidSum >= order.totalAmount && order.totalAmount > 0
          ? 'paid'
          : paidSum > 0
            ? 'partial'
            : 'pending';

      setSaving(true);
      const err = await onSave({
        orderId: order.id,
        paidAmount: paidSum,
        paymentStatus: derivedStatus,
        paymentSteps: parsed.steps,
        notes: notes.trim(),
      });
      setSaving(false);
      if (err) {
        setError(err);
        return;
      }
      onClose();
      return;
    }

    const parsedPaid = parseStrictNumericInput(paidAmount);
    if (parsedPaid === null || parsedPaid < 0) {
      setError('مبلغ پرداختی نامعتبر است.');
      return;
    }
    setSaving(true);
    const err = await onSave({
      orderId: order.id,
      paidAmount: parsedPaid,
      paymentStatus,
      paymentSteps: [],
      notes: notes.trim(),
    });
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-payment-modal-title"
    >
      <div
        className={`flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ${
          useStepsMode ? 'max-w-3xl' : 'max-w-md'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h3
              id="order-payment-modal-title"
              className="text-base font-bold text-slate-900"
            >
              {useStepsMode ? 'مدیریت مراحل پرداخت' : 'به‌روزرسانی پرداخت'} —{' '}
              {order.buyerName}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {order.saleType === 'unit'
                ? `واحد ${order.unitTitle}`
                : `${formatNumberFa(order.sharesCount)} سهم`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره پرداخت"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 tabular-nums">
              <span>
                مبلغ کل قرارداد:{' '}
                <strong className="text-slate-900">
                  {formatCurrencyValue(order.totalAmount, project.currency)}
                </strong>
              </span>
              {!useStepsMode ? (
                <button
                  type="button"
                  onClick={enableStepsMode}
                  className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-50 whitespace-nowrap"
                >
                  تعریف برنامه پرداخت مرحله‌ای
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setUseStepsMode(false)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  بازگشت به حالت تسویه ساده
                </button>
              )}
            </div>

            {useStepsMode ? (
              <PaymentStepsEditor
                rows={draftSteps}
                onChange={setDraftSteps}
                totalAmount={order.totalAmount}
                currency={project.currency}
                defaultStartDateJalali={order.saleDateJalali}
                showQuickGenerator
              />
            ) : (
              <>
                <div>
                  <label
                    htmlFor="edit-paid-status"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    وضعیت تسویه
                  </label>
                  <select
                    id="edit-paid-status"
                    value={paymentStatus}
                    onChange={(e) => {
                      const next = e.target.value as ProjectSalePaymentStatus;
                      setPaymentStatus(next);
                      if (next === 'paid') {
                        setPaidAmount(String(order.totalAmount));
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                  >
                    <option value="paid">تسویه کامل</option>
                    <option value="partial">پرداخت مرحله‌ای</option>
                    <option value="pending">در انتظار پرداخت</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="edit-paid-amount"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    کل مبلغ پرداخت‌شده ({project.currency})
                  </label>
                  <PriceNumberInput
                    id="edit-paid-amount"
                    value={paidAmount}
                    onChange={setPaidAmount}
                    currency={project.currency}
                  />
                </div>
              </>
            )}

            <div>
              <label
                htmlFor="edit-paid-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                یادداشت قرارداد
              </label>
              <textarea
                id="edit-paid-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره تغییرات پرداخت'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface BulkUnitDraftRow {
  localKey: string;
  id: number | null;
  unitCode: string;
  title: string;
  floorNumber: string;
  areaSqm: string;
  shareEquivalent: string;
  pricePerSqm: string;
  originalFixedPrice: number;
  autoPriceFromVersion: boolean;
  status: 'available' | 'reserved' | 'sold';
  notes: string;
}

interface BulkUnitsSetupModalProps {
  open: boolean;
  project: Project;
  config: ProjectSaleConfig;
  existingUnits: ProjectSaleUnit[];
  soldSharesCount: number;
  builderId: number;
  onClose: () => void;
  onSaveBulk: (params: {
    mode: 'create_scaffold' | 'update_existing';
    units: Array<Record<string, unknown>>;
    syncTotalShares: boolean;
  }) => Promise<string | null>;
}

export function BulkUnitsSetupModal({
  open,
  project,
  config,
  existingUnits,
  soldSharesCount,
  builderId,
  onClose,
  onSaveBulk,
}: BulkUnitsSetupModalProps) {
  const isInitialCreate = existingUnits.length === 0;
  const [rows, setRows] = useState<BulkUnitDraftRow[]>([]);
  const [autoSyncRowFields, setAutoSyncRowFields] = useState(true);
  const [syncTotalShares, setSyncTotalShares] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setAutoSyncRowFields(true);
    setSyncTotalShares(true);

    if (existingUnits.length === 0) {
      const scaffold = generateScaffoldUnitsForProject({
        project,
        config,
        builderId,
      });
      setRows(
        scaffold.map((u, idx) => {
          const floorRate =
            config.floorPrices.find((f) => f.floorNumber === u.floorNumber)
              ?.pricePerSqm ??
            computePricePerSqmFromTotal(u.fixedPrice, u.areaSqm);
          return {
            localKey: `new-${idx}`,
            id: null,
            unitCode: u.unitCode,
            title: u.title,
            floorNumber: String(u.floorNumber),
            areaSqm: String(u.areaSqm),
            shareEquivalent: String(u.shareEquivalent),
            pricePerSqm: floorRate > 0 ? String(floorRate) : '',
            originalFixedPrice: u.fixedPrice,
            autoPriceFromVersion: true,
            status: 'available',
            notes: u.notes,
          };
        })
      );
    } else {
      setRows(
        existingUnits.map((u) => {
          const effCost = getUnitEffectivePrice(u, config);
          const derivedRate = computePricePerSqmFromTotal(effCost, u.areaSqm);
          return {
            localKey: `unit-${u.id}`,
            id: u.id,
            unitCode: u.unitCode,
            title: u.title,
            floorNumber: String(u.floorNumber),
            areaSqm: String(u.areaSqm),
            shareEquivalent: String(u.shareEquivalent),
            pricePerSqm: derivedRate > 0 ? String(derivedRate) : '',
            originalFixedPrice: effCost,
            autoPriceFromVersion:
              u.autoPriceFromVersion !== undefined
                ? u.autoPriceFromVersion
                : u.fixedPrice <= 0,
            status: u.status,
            notes: u.notes,
          };
        })
      );
    }
  }, [open, project, config, existingUnits, builderId]);

  const interestPct = config.interestPercent ?? 0;

  const totals = useMemo(() => {
    let totalArea = 0;
    let totalShares = 0;
    let totalCostValue = 0;
    for (const r of rows) {
      const a = parseStrictNumericInput(r.areaSqm) ?? 0;
      if (a > 0) totalArea += a;
      const s = parseStrictNumericInput(r.shareEquivalent);
      if (s && s > 0) totalShares += s;
      if (r.status === 'sold') {
        totalCostValue += r.originalFixedPrice;
      } else {
        const rate = parseStrictNumericInput(r.pricePerSqm) ?? 0;
        totalCostValue += computeTotalPriceFromPerSqm(rate, a);
      }
    }
    return {
      totalArea: Math.round(totalArea * 100) / 100,
      totalShares: Math.round(totalShares),
      totalCostValue: Math.round(totalCostValue),
      totalSaleValue: applyInterestPercent(totalCostValue, interestPct),
    };
  }, [rows, interestPct]);

  if (!open) return null;

  const updateRowField = (
    idx: number,
    field: keyof BulkUnitDraftRow,
    value: string
  ) => {
    setRows((prev) => {
      const next = [...prev];
      const current = next[idx];
      if (!current || current.status === 'sold') return prev;
      const updated = { ...current, [field]: value };

      if (field === 'pricePerSqm') {
        updated.autoPriceFromVersion = false;
      }

      if (autoSyncRowFields && (field === 'areaSqm' || field === 'floorNumber')) {
        const parsedArea = parseStrictNumericInput(
          field === 'areaSqm' ? value : updated.areaSqm
        );
        const parsedFloor = parseStrictNumericInput(
          field === 'floorNumber' ? value : updated.floorNumber
        );
        if (parsedArea && parsedArea > 0 && field === 'areaSqm') {
          updated.shareEquivalent = String(Math.max(1, Math.round(parsedArea)));
        }
        if (
          field === 'floorNumber' &&
          parsedFloor &&
          parsedFloor >= 1
        ) {
          const floorRate =
            config.floorPrices.find((f) => f.floorNumber === parsedFloor)
              ?.pricePerSqm ?? 0;
          if (floorRate > 0) {
            updated.pricePerSqm = String(floorRate);
          }
        }
      }

      next[idx] = updated;
      return next;
    });
  };

  const handleRecalculateAllPrices = () => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.status === 'sold') return row;
        const a = parseStrictNumericInput(row.areaSqm);
        const f = parseStrictNumericInput(row.floorNumber);
        if (!a || !f) return row;
        const floorRate =
          config.floorPrices.find((fp) => fp.floorNumber === f)?.pricePerSqm ?? 0;
        return {
          ...row,
          shareEquivalent: String(Math.max(1, Math.round(a))),
          pricePerSqm: floorRate > 0 ? String(floorRate) : row.pricePerSqm,
          autoPriceFromVersion: true,
        };
      })
    );
  };

  const handleAddRow = () => {
    const nextIdx = rows.length + 1;
    const defFloor = Math.min(config.floorPrices.length || 1, Math.max(1, Math.ceil(nextIdx / 2)));
    const defArea = config.defaultUnitAreaSqm || 100;
    const floorRate =
      config.floorPrices.find((f) => f.floorNumber === defFloor)?.pricePerSqm ?? 0;
    setRows((prev) => [
      ...prev,
      {
        localKey: `added-${Date.now()}-${nextIdx}`,
        id: null,
        unitCode: `U-${nextIdx}`,
        title: `واحد ${toPersianDigits(nextIdx)} (طبقه ${toPersianDigits(defFloor)})`,
        floorNumber: String(defFloor),
        areaSqm: String(defArea),
        shareEquivalent: String(Math.max(1, Math.round(defArea))),
        pricePerSqm: floorRate > 0 ? String(floorRate) : '',
        originalFixedPrice: computeFloorBasedUnitPrice(defArea, defFloor, config),
        autoPriceFromVersion: true,
        status: 'available',
        notes: '',
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (rows.length === 0) {
      setError('حداقل یک واحد باید تعریف شود.');
      return;
    }

    const payloadRows: Array<Record<string, unknown>> = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const title = r.title.trim();
      const parsedFloor = parseStrictNumericInput(r.floorNumber);
      const parsedArea = parseStrictNumericInput(r.areaSqm);
      const parsedShares = parseStrictNumericInput(r.shareEquivalent);
      const parsedRate = r.pricePerSqm.trim()
        ? parseStrictNumericInput(r.pricePerSqm)
        : 0;

      if (title.length < 2) {
        setError(`ردیف ${toPersianDigits(i + 1)}: عنوان واحد حداقل ۲ کاراکتر باشد.`);
        return;
      }
      if (!parsedFloor || !Number.isInteger(parsedFloor) || parsedFloor < 1) {
        setError(`ردیف ${toPersianDigits(i + 1)}: شماره طبقه معتبر نیست.`);
        return;
      }
      if (!parsedArea || parsedArea <= 0) {
        setError(`ردیف ${toPersianDigits(i + 1)}: متراژ واحد باید عددی مثبت باشد.`);
        return;
      }
      if (!parsedShares || !Number.isInteger(parsedShares) || parsedShares < 1) {
        setError(`ردیف ${toPersianDigits(i + 1)}: معادل سهام باید عدد صحیح مثبت باشد.`);
        return;
      }
      if (parsedRate === null || parsedRate < 0) {
        setError(`ردیف ${toPersianDigits(i + 1)}: قیمت هر متر مربع معتبر نیست.`);
        return;
      }

      const rowFixedPrice =
        r.status === 'sold'
          ? r.originalFixedPrice
          : computeTotalPriceFromPerSqm(parsedRate, parsedArea);

      payloadRows.push({
        id: r.id,
        unitCode: r.unitCode.trim(),
        title,
        floorNumber: parsedFloor,
        areaSqm: parsedArea,
        shareEquivalent: parsedShares,
        fixedPrice: rowFixedPrice,
        autoPriceFromVersion: r.autoPriceFromVersion,
        status: r.status,
        notes: r.notes.trim(),
      });
    }

    if (syncTotalShares && totals.totalShares < soldSharesCount) {
      setError(
        `مجموع سهام واحدها (${toPersianDigits(totals.totalShares)}) نمی‌تواند کمتر از سهام فروخته‌شده فعلی (${toPersianDigits(soldSharesCount)}) باشد.`
      );
      return;
    }

    setSaving(true);
    const err = await onSaveBulk({
      mode: isInitialCreate ? 'create_scaffold' : 'update_existing',
      units: payloadRows,
      syncTotalShares,
    });
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-units-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h3
              id="bulk-units-modal-title"
              className="text-base font-bold text-slate-900"
            >
              تنظیم متراژ و مشخصات تک‌تک واحدها — {project.name}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              متراژ هر واحد را می‌توانید به‌صورت دلخواه و متفاوت وارد کنید (به جای تقسیم مساوی). واحدهای فروخته‌شده قفل هستند.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره تنظیم متراژ واحدها"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs">
            <label className="flex items-center gap-2 font-medium text-slate-700">
              <input
                type="checkbox"
                checked={autoSyncRowFields}
                onChange={(e) => setAutoSyncRowFields(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-700"
              />
              به‌روزرسانی خودکار سهام معادل و قیمت طبقه با تغییر متراژ
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRecalculateAllPrices}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                محاسبه مجدد قیمت از نرخ طبقات
              </button>
              <button
                type="button"
                onClick={handleAddRow}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                + افزودن ردیف واحد
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5">عنوان واحد</th>
                    <th className="px-3 py-2.5">طبقه</th>
                    <th className="px-3 py-2.5">متراژ (متر مربع)</th>
                    <th className="px-3 py-2.5">معادل سهام</th>
                    <th className="px-3 py-2.5">قیمت متری تمام‌شده ({project.currency})</th>
                    <th className="px-3 py-2.5">قیمت کل واحد (تمام‌شده / فروش)</th>
                    {isInitialCreate && <th className="px-3 py-2.5 text-left">حذف</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {rows.map((row, idx) => {
                    const isSold = row.status === 'sold';
                    const rowArea = parseStrictNumericInput(row.areaSqm) ?? 0;
                    const rowRate = parseStrictNumericInput(row.pricePerSqm) ?? 0;
                    const rowCostPrice = isSold
                      ? row.originalFixedPrice
                      : computeTotalPriceFromPerSqm(rowRate, rowArea);
                    const rowSalePrice = applyInterestPercent(rowCostPrice, interestPct);
                    return (
                      <tr
                        key={row.localKey}
                        className={isSold ? 'bg-emerald-50/40' : 'bg-white'}
                      >
                        <td className="px-3 py-2 text-slate-400">
                          {toPersianDigits(idx + 1)}
                        </td>
                        <td className="px-3 py-2 min-w-40">
                          <input
                            type="text"
                            disabled={isSold}
                            aria-label={`عنوان واحد ${idx + 1}`}
                            value={row.title}
                            onChange={(e) =>
                              updateRowField(idx, 'title', e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-sky-700 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 w-24">
                          <input
                            type="text"
                            inputMode="numeric"
                            disabled={isSold}
                            aria-label={`طبقه واحد ${idx + 1}`}
                            value={row.floorNumber}
                            onChange={(e) =>
                              updateRowField(idx, 'floorNumber', e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-sky-700 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 w-32">
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={isSold}
                            aria-label={`متراژ واحد ${idx + 1}`}
                            value={row.areaSqm}
                            onChange={(e) =>
                              updateRowField(idx, 'areaSqm', e.target.value)
                            }
                            className="w-full rounded-lg border border-sky-300 bg-sky-50/30 px-2.5 py-1.5 text-xs font-bold text-slate-900 disabled:bg-slate-100 disabled:border-slate-200 disabled:text-slate-500 focus:border-sky-700 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 w-28">
                          <input
                            type="text"
                            inputMode="numeric"
                            disabled={isSold}
                            aria-label={`معادل سهام واحد ${idx + 1}`}
                            value={row.shareEquivalent}
                            onChange={(e) =>
                              updateRowField(idx, 'shareEquivalent', e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 disabled:bg-slate-100 disabled:text-slate-500 focus:border-sky-700 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 min-w-36">
                          <input
                            type="text"
                            dir="ltr"
                            inputMode="numeric"
                            disabled={isSold}
                            aria-label={`قیمت هر متر واحد ${idx + 1}`}
                            value={formatNumericInputWithCommas(row.pricePerSqm)}
                            onChange={(e) =>
                              updateRowField(
                                idx,
                                'pricePerSqm',
                                formatNumericInputWithCommas(e.target.value)
                              )
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-right text-xs text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-500 focus:border-sky-700 focus:outline-none"
                          />
                        </td>
                        <td className="px-3 py-2 min-w-44 text-xs">
                          {rowCostPrice > 0 ? (
                            <div className="space-y-0.5">
                              <div className="text-[11px] text-slate-600">
                                تمام‌شده:{' '}
                                <span className="font-semibold text-slate-800">
                                  {formatCurrencyValue(rowCostPrice, project.currency)}
                                </span>
                              </div>
                              <div className="font-bold text-emerald-800">
                                با {formatPercentFa(interestPct)} سود:{' '}
                                {formatCurrencyValue(rowSalePrice, project.currency)}
                              </div>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        {isInitialCreate && (
                          <td className="px-3 py-2 text-left">
                            {rows.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRows((prev) =>
                                    prev.filter((_, rIdx) => rIdx !== idx)
                                  )
                                }
                                className="text-[11px] font-semibold text-red-600 hover:underline"
                              >
                                حذف
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs tabular-nums">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  مجموع متراژ:{' '}
                  <strong className="text-slate-900">
                    {formatNumberFa(totals.totalArea, { maxDecimals: 2 })} متر
                  </strong>
                </div>
                <div>
                  کل سهام:{' '}
                  <strong className="text-sky-900">
                    {formatNumberFa(totals.totalShares)} سهم
                  </strong>
                </div>
                <div>
                  بهای تمام‌شده کل:{' '}
                  <strong className="text-slate-800">
                    {formatCurrencyValue(totals.totalCostValue, project.currency)}
                  </strong>
                </div>
                <div>
                  فروش کل با سود:{' '}
                  <strong className="text-emerald-800">
                    {formatCurrencyValue(totals.totalSaleValue, project.currency)}
                  </strong>
                </div>
              </div>

              <label className="flex items-center gap-2 font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={syncTotalShares}
                  onChange={(e) => setSyncTotalShares(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-700"
                />
                به‌روزرسانی کل سهام پروژه به {formatNumberFa(totals.totalShares)} سهم
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving
                ? 'در حال ذخیره...'
                : isInitialCreate
                  ? 'ثبت و ایجاد واحدها'
                  : 'ذخیره تغییرات واحدها'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface EditSaleOrderModalProps {
  open: boolean;
  project: Project;
  config: ProjectSaleConfig;
  order: ProjectSaleOrder | null;
  units: ProjectSaleUnit[];
  buyers: ProjectBuyerAccount[];
  counterparties?: Counterparty[];
  onClose: () => void;
  onSave: (payload: Record<string, unknown>) => Promise<string | null>;
}

export function EditSaleOrderModal({
  open,
  project,
  config,
  order,
  units,
  buyers,
  counterparties = [],
  onClose,
  onSave,
}: EditSaleOrderModalProps) {
  const [selectedPartyKey, setSelectedPartyKey] = useState('');
  const [fallbackPhone, setFallbackPhone] = useState('');
  const [saleDateJalali, setSaleDateJalali] = useState('');
  const [sharesCount, setSharesCount] = useState('1');
  const [pricePerSqm, setPricePerSqm] = useState('');
  const [buybackCommitmentDateJalali, setBuybackCommitmentDateJalali] = useState('');
  const [buybackAlarmDaysBefore, setBuybackAlarmDaysBefore] = useState(
    String(DEFAULT_BUYBACK_ALARM_DAYS)
  );
  const [paymentStatus, setPaymentStatus] = useState<ProjectSalePaymentStatus>('paid');
  const [paidAmount, setPaidAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linkedUnit = useMemo(
    () => (order?.unitId ? units.find((u) => u.id === order.unitId) ?? null : null),
    [order, units]
  );

  const areaPerShare = useMemo(
    () =>
      resolveAreaPerShare({
        unit: linkedUnit,
        projectAreaSqm: project.areaSqm ?? undefined,
        projectUsefulAreaSqm: project.usefulAreaSqm ?? undefined,
        totalShares: config.totalShares,
      }),
    [linkedUnit, project.areaSqm, project.usefulAreaSqm, config.totalShares]
  );

  useEffect(() => {
    if (!open || !order) return;
    setError(null);
    const matchedBuyer = buyers.find((b) => b.id === order.buyerId);
    if (
      matchedBuyer?.counterpartyId &&
      counterparties.some((cp) => cp.id === matchedBuyer.counterpartyId)
    ) {
      setSelectedPartyKey(`cp:${matchedBuyer.counterpartyId}`);
    } else {
      setSelectedPartyKey(`buyer:${order.buyerId}`);
    }
    setFallbackPhone(order.buyerPhone ?? '');
    setSaleDateJalali(order.saleDateJalali || getTodayJalali());
    setSharesCount(String(order.sharesCount || 1));

    if (order.saleType === 'unit') {
      const unitArea = linkedUnit?.areaSqm ?? 0;
      const derivedRate =
        unitArea > 0
          ? computePricePerSqmFromTotal(order.totalAmount, unitArea)
          : order.totalAmount;
      setPricePerSqm(derivedRate > 0 ? String(derivedRate) : '');
    } else {
      const derivedRate = computePricePerSqmFromTotal(
        order.unitPriceApplied,
        areaPerShare
      );
      setPricePerSqm(derivedRate > 0 ? String(derivedRate) : '');
    }

    setBuybackCommitmentDateJalali(order.buybackCommitmentDateJalali ?? '');
    setBuybackAlarmDaysBefore(
      String(order.buybackAlarmDaysBefore ?? DEFAULT_BUYBACK_ALARM_DAYS)
    );
    setPaymentStatus(order.paymentStatus);
    setPaidAmount(String(order.paidAmount ?? 0));
    setNotes(order.notes ?? '');
  }, [open, order, buyers, counterparties, linkedUnit, areaPerShare]);

  if (!open || !order) return null;

  const hasSteps = Array.isArray(order.paymentSteps) && order.paymentSteps.length > 0;
  const parsedShares = parseStrictNumericInput(sharesCount) ?? order.sharesCount;
  const parsedRate = parseStrictNumericInput(pricePerSqm) ?? 0;

  const shareCalc =
    order.saleType === 'share'
      ? computeShareOrderFromPricePerSqm({
          pricePerSqm: parsedRate,
          sharesCount: parsedShares,
          areaPerShare,
        })
      : null;

  const calculatedTotal =
    order.saleType === 'share'
      ? shareCalc?.totalPrice ?? 0
      : linkedUnit?.areaSqm
        ? computeTotalPriceFromPerSqm(parsedRate, linkedUnit.areaSqm)
        : Math.max(0, Math.round(parsedRate));

  const buybackStatus = computeBuybackAlarmStatus({
    commitmentDateJalali: buybackCommitmentDateJalali,
    alarmDaysBefore:
      parseStrictNumericInput(buybackAlarmDaysBefore) ?? DEFAULT_BUYBACK_ALARM_DAYS,
  });

  const linkedCpIds = new Set(
    buyers
      .map((b) => b.counterpartyId)
      .filter((id): id is number => typeof id === 'number' && id > 0)
  );
  const unlinkedBuyers = buyers.filter(
    (b) =>
      !(
        typeof b.counterpartyId === 'number' &&
        linkedCpIds.has(b.counterpartyId) &&
        counterparties.some((cp) => cp.id === b.counterpartyId)
      )
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedDate = parseJalaliDate(saleDateJalali.trim());
    if (!parsedDate.valid) {
      setError(parsedDate.error || 'تاریخ قرارداد معتبر نیست.');
      return;
    }

    const payload: Record<string, unknown> = {
      action: 'edit_contract',
      projectId: project.id,
      orderId: order.id,
      saleDateJalali: parsedDate.normalized,
      notes: notes.trim(),
    };

    if (selectedPartyKey.startsWith('cp:')) {
      payload.counterpartyId = Number(selectedPartyKey.slice(3));
      if (fallbackPhone.trim()) payload.fallbackPhone = fallbackPhone.trim();
    } else if (selectedPartyKey.startsWith('buyer:')) {
      payload.buyerId = Number(selectedPartyKey.slice(6));
    }

    if (order.saleType === 'share') {
      const sh = parseStrictNumericInput(sharesCount);
      if (sh === null || !Number.isInteger(sh) || sh < 1) {
        setError('تعداد سهم باید عدد صحیح بزرگ‌تر از صفر باشد.');
        return;
      }
      const rate = parseStrictNumericInput(pricePerSqm);
      if (rate === null || rate < 0) {
        setError('قیمت هر متر مربع معتبر نیست.');
        return;
      }
      const computed = computeShareOrderFromPricePerSqm({
        pricePerSqm: rate,
        sharesCount: sh,
        areaPerShare,
      });
      payload.sharesCount = sh;
      payload.unitPriceApplied = computed.perSharePrice;

      if (buybackCommitmentDateJalali.trim()) {
        const parsedCb = parseJalaliDate(buybackCommitmentDateJalali.trim());
        if (!parsedCb.valid) {
          setError(
            parsedCb.error ||
              'تاریخ تعهد بازخرید باید در قالب معتبر شمسی YYYY/MM/DD باشد.'
          );
          return;
        }
        payload.buybackCommitmentDateJalali = parsedCb.normalized;
      } else {
        payload.buybackCommitmentDateJalali = '';
      }
      const alarmDays = buybackAlarmDaysBefore.trim()
        ? parseStrictNumericInput(buybackAlarmDaysBefore)
        : DEFAULT_BUYBACK_ALARM_DAYS;
      if (
        alarmDays === null ||
        !Number.isInteger(alarmDays) ||
        alarmDays < 0 ||
        alarmDays > 365
      ) {
        setError('بازه یادآوری تعهد بازخرید باید بین ۰ تا ۳۶۵ روز باشد.');
        return;
      }
      payload.buybackAlarmDaysBefore = alarmDays;
    } else {
      const rate = parseStrictNumericInput(pricePerSqm);
      if (rate === null || rate < 0) {
        setError('قیمت هر متر مربع معتبر نیست.');
        return;
      }
      payload.unitPriceApplied = linkedUnit?.areaSqm
        ? computeTotalPriceFromPerSqm(rate, linkedUnit.areaSqm)
        : Math.round(rate);
    }

    if (!hasSteps) {
      const parsedPaid = paidAmount.trim()
        ? parseStrictNumericInput(paidAmount)
        : 0;
      if (parsedPaid === null || parsedPaid < 0) {
        setError('مبلغ پرداخت‌شده معتبر نیست.');
        return;
      }
      payload.paidAmount = parsedPaid;
      payload.paymentStatus = paymentStatus;
    }

    setSaving(true);
    const err = await onSave(payload);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-order-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h3
              id="edit-order-modal-title"
              className="text-base font-bold text-slate-900"
            >
              ویرایش قرارداد #{toPersianDigits(order.id)} —{' '}
              {order.saleType === 'unit'
                ? order.unitTitle || 'فروش واحد'
                : `فروش سهمی${order.unitTitle ? ` (${order.unitTitle})` : ''}`}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              تغییر مشخصات خریدار، قیمت متری، تعداد سهم، تاریخ تعهد بازخرید و یادداشت
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره ویرایش قرارداد"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 min-h-0 flex-col overflow-hidden"
        >
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="edit-order-buyer"
                  className="block text-xs font-semibold text-slate-700"
                >
                  خریدار / طرف قرارداد
                </label>
                <select
                  id="edit-order-buyer"
                  value={selectedPartyKey}
                  onChange={(e) => setSelectedPartyKey(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  {counterparties.map((cp) => (
                    <option key={`cp:${cp.id}`} value={`cp:${cp.id}`}>
                      {cp.fullName} —{' '}
                      {cp.phone ? toPersianDigits(cp.phone) : 'بدون شماره'}
                    </option>
                  ))}
                  {unlinkedBuyers.map((b) => (
                    <option key={`buyer:${b.id}`} value={`buyer:${b.id}`}>
                      {b.fullName} — {toPersianDigits(b.phone)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <JalaliDatePicker
                  label="تاریخ قرارداد"
                  value={saleDateJalali}
                  onChange={setSaleDateJalali}
                />
              </div>
            </div>

            {order.saleType === 'share' ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="edit-order-shares"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    تعداد سهم
                  </label>
                  <input
                    id="edit-order-shares"
                    type="text"
                    inputMode="numeric"
                    value={sharesCount}
                    onChange={(e) => setSharesCount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold tabular-nums focus:border-sky-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-order-rate"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    قیمت هر متر مربع ({project.currency})
                  </label>
                  <PriceNumberInput
                    id="edit-order-rate"
                    value={pricePerSqm}
                    onChange={setPricePerSqm}
                    currency={project.currency}
                  />
                  {shareCalc && (
                    <span className="mt-1 block text-[11px] text-slate-500 tabular-nums">
                      هر سهم ({formatNumberFa(areaPerShare, { maxDecimals: 2 })} متر):{' '}
                      {formatCurrencyValue(shareCalc.perSharePrice, project.currency)}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="edit-order-unit-rate"
                  className="block text-xs font-semibold text-slate-700"
                >
                  {linkedUnit?.areaSqm
                    ? `قیمت هر متر مربع واحد (${formatNumberFa(linkedUnit.areaSqm, { maxDecimals: 2 })} متر) — ${project.currency}`
                    : `قیمت کل واحد (${project.currency})`}
                </label>
                <PriceNumberInput
                  id="edit-order-unit-rate"
                  value={pricePerSqm}
                  onChange={setPricePerSqm}
                  currency={project.currency}
                />
              </div>
            )}

            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 flex flex-wrap items-center justify-between gap-2 tabular-nums">
              <span className="text-xs font-semibold text-sky-900">
                مبلغ کل محاسبه‌شده قرارداد:
              </span>
              <span className="text-base font-extrabold text-emerald-800">
                {formatCurrencyValue(calculatedTotal, project.currency)}
              </span>
            </div>

            {order.saleType === 'share' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-950">
                    تعهد بازخرید سهام و هشدار
                  </span>
                  {buybackStatus.hasCommitment && (
                    <span
                      className={`text-[11px] font-bold ${
                        buybackStatus.isUrgent ? 'text-red-700' : 'text-amber-900'
                      }`}
                    >
                      {buybackStatus.label}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <JalaliDatePicker
                    label="تاریخ تعهد بازخرید / فروش"
                    value={buybackCommitmentDateJalali}
                    onChange={setBuybackCommitmentDateJalali}
                  />
                  <div>
                    <label
                      htmlFor="edit-order-alarm-days"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      هشدار چند روز قبل از سررسید؟
                    </label>
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        id="edit-order-alarm-days"
                        type="text"
                        dir="ltr"
                        inputMode="numeric"
                        value={buybackAlarmDaysBefore}
                        onChange={(e) => setBuybackAlarmDaysBefore(e.target.value)}
                        className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold tabular-nums focus:border-amber-700 focus:outline-none"
                      />
                      <span className="text-[11px] text-slate-600">روز قبل</span>
                      <div className="flex items-center gap-1 mr-auto">
                        {[7, 14, 30].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setBuybackAlarmDaysBefore(String(d))}
                            className={`rounded-md border px-2 py-1 text-[10px] font-semibold tabular-nums ${
                              Number(parseStrictNumericInput(buybackAlarmDaysBefore)) === d
                                ? 'border-amber-700 bg-amber-700 text-white'
                                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {toPersianDigits(d)} روز
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {hasSteps ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                این قرارداد دارای برنامه پرداخت مرحله‌ای است. برای تغییر مبالغ یا وضعیت اقساط از دکمه «مدیریت مراحل» استفاده کنید.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="edit-order-pay-status"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    وضعیت پرداخت
                  </label>
                  <select
                    id="edit-order-pay-status"
                    value={paymentStatus}
                    onChange={(e) =>
                      setPaymentStatus(e.target.value as ProjectSalePaymentStatus)
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                  >
                    <option value="paid">تسویه کامل</option>
                    <option value="partial">پرداخت بخشی از مبلغ</option>
                    <option value="pending">در انتظار پرداخت</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="edit-order-paid-amount"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    مبلغ دریافت‌شده ({project.currency})
                  </label>
                  <PriceNumberInput
                    id="edit-order-paid-amount"
                    value={paidAmount}
                    onChange={setPaidAmount}
                    currency={project.currency}
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="edit-order-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                یادداشت قرارداد
              </label>
              <textarea
                id="edit-order-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ذخیره...' : 'ذخیره تغییرات قرارداد'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface SellQueueModalProps {
  open: boolean;
  project: Project;
  config: ProjectSaleConfig;
  units: ProjectSaleUnit[];
  shareOrders: ProjectSaleOrder[];
  buyers: ProjectBuyerAccount[];
  counterparties?: Counterparty[];
  initialEntry?: ProjectSellQueueEntry | null;
  prefillOrder?: ProjectSaleOrder | null;
  onClose: () => void;
  onSave: (
    payload: Record<string, unknown>,
    entryId?: number
  ) => Promise<string | null>;
}

export function SellQueueModal({
  open,
  project,
  config,
  units,
  shareOrders,
  buyers,
  counterparties = [],
  initialEntry = null,
  prefillOrder = null,
  onClose,
  onSave,
}: SellQueueModalProps) {
  const isEditing = Boolean(initialEntry);
  const [sellerSelectionMode, setSellerSelectionMode] = useState<'existing' | 'new'>('existing');
  const [selectedPartyKey, setSelectedPartyKey] = useState('');
  const [sellerFullName, setSellerFullName] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');
  const [sourceOrderId, setSourceOrderId] = useState('');
  const [unitId, setUnitId] = useState('');
  const [sharesCount, setSharesCount] = useState('1');
  const [askingPricePerSqm, setAskingPricePerSqm] = useState('');
  const [commitmentDateJalali, setCommitmentDateJalali] = useState('');
  const [alarmDaysBefore, setAlarmDaysBefore] = useState(
    String(DEFAULT_BUYBACK_ALARM_DAYS)
  );
  const [status, setStatus] = useState<ProjectSellQueueStatus>('waiting');
  const [requestedDateJalali, setRequestedDateJalali] = useState(getTodayJalali());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const projectUnits = useMemo(
    () => units.filter((u) => u.projectId === project.id),
    [units, project.id]
  );

  const projectShareOrders = useMemo(
    () =>
      shareOrders.filter(
        (o) =>
          o.projectId === project.id &&
          o.saleType === 'share' &&
          o.status === 'active'
      ),
    [shareOrders, project.id]
  );

  const selectedUnit = useMemo(() => {
    const id = Number(unitId);
    return projectUnits.find((u) => u.id === id) ?? null;
  }, [projectUnits, unitId]);

  const areaPerShare = useMemo(
    () =>
      resolveAreaPerShare({
        unit: selectedUnit,
        projectAreaSqm: project.areaSqm ?? undefined,
        projectUsefulAreaSqm: project.usefulAreaSqm ?? undefined,
        totalShares: config.totalShares,
      }),
    [selectedUnit, project.areaSqm, project.usefulAreaSqm, config.totalShares]
  );

  const linkedCpIds = useMemo(
    () =>
      new Set(
        buyers
          .map((b) => b.counterpartyId)
          .filter((id): id is number => typeof id === 'number' && id > 0)
      ),
    [buyers]
  );
  const unlinkedBuyers = useMemo(
    () =>
      buyers.filter(
        (b) =>
          !(
            typeof b.counterpartyId === 'number' &&
            linkedCpIds.has(b.counterpartyId) &&
            counterparties.some((cp) => cp.id === b.counterpartyId)
          )
      ),
    [buyers, linkedCpIds, counterparties]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initialEntry) {
      setSellerSelectionMode('existing');
      setSelectedPartyKey(`buyer:${initialEntry.sellerId}`);
      setSourceOrderId(initialEntry.sourceOrderId ? String(initialEntry.sourceOrderId) : '');
      setUnitId(initialEntry.unitId ? String(initialEntry.unitId) : '');
      setSharesCount(String(initialEntry.sharesCount));
      setAskingPricePerSqm(
        initialEntry.askingPricePerSqm > 0 ? String(initialEntry.askingPricePerSqm) : ''
      );
      setCommitmentDateJalali(initialEntry.commitmentDateJalali ?? '');
      setAlarmDaysBefore(
        String(initialEntry.alarmDaysBefore ?? DEFAULT_BUYBACK_ALARM_DAYS)
      );
      setStatus(initialEntry.status);
      setRequestedDateJalali(initialEntry.requestedDateJalali || getTodayJalali());
      setNotes(initialEntry.notes ?? '');
      return;
    }

    if (prefillOrder) {
      setSellerSelectionMode('existing');
      setSelectedPartyKey(`buyer:${prefillOrder.buyerId}`);
      setSourceOrderId(String(prefillOrder.id));
      setUnitId(prefillOrder.unitId ? String(prefillOrder.unitId) : '');
      setSharesCount(String(prefillOrder.sharesCount));
      const matchedUnit = prefillOrder.unitId
        ? projectUnits.find((u) => u.id === prefillOrder.unitId) ?? null
        : null;
      const aps = resolveAreaPerShare({
        unit: matchedUnit,
        projectAreaSqm: project.areaSqm ?? undefined,
        projectUsefulAreaSqm: project.usefulAreaSqm ?? undefined,
        totalShares: config.totalShares,
      });
      const rate = computePricePerSqmFromTotal(prefillOrder.unitPriceApplied, aps);
      setAskingPricePerSqm(rate > 0 ? String(rate) : '');
      setCommitmentDateJalali(prefillOrder.buybackCommitmentDateJalali ?? '');
      setAlarmDaysBefore(
        String(prefillOrder.buybackAlarmDaysBefore ?? DEFAULT_BUYBACK_ALARM_DAYS)
      );
      setStatus('waiting');
      setRequestedDateJalali(getTodayJalali());
      setNotes(`درخواست فروش سهام قرارداد #${prefillOrder.id}`);
      return;
    }

    const defaultKey = buyers[0]
      ? `buyer:${buyers[0].id}`
      : counterparties[0]
        ? `cp:${counterparties[0].id}`
        : '';
    setSellerSelectionMode(defaultKey ? 'existing' : 'new');
    setSelectedPartyKey(defaultKey);
    setSellerFullName('');
    setSellerPhone('');
    setSourceOrderId('');
    setUnitId('');
    setSharesCount('1');
    const defaultSalePerSqm = computePricePerSqmFromTotal(
      applyInterestPercent(config.shareUnitPrice, config.interestPercent ?? 0),
      resolveAreaPerShare({
        projectAreaSqm: project.areaSqm ?? undefined,
        projectUsefulAreaSqm: project.usefulAreaSqm ?? undefined,
        totalShares: config.totalShares,
      })
    );
    setAskingPricePerSqm(defaultSalePerSqm > 0 ? String(defaultSalePerSqm) : '');
    setCommitmentDateJalali('');
    setAlarmDaysBefore(String(DEFAULT_BUYBACK_ALARM_DAYS));
    setStatus('waiting');
    setRequestedDateJalali(getTodayJalali());
    setNotes('');
  }, [
    open,
    initialEntry,
    prefillOrder,
    buyers,
    counterparties,
    projectUnits,
    project.areaSqm,
    project.usefulAreaSqm,
    config.totalShares,
    config.shareUnitPrice,
    config.interestPercent,
  ]);

  if (!open) return null;

  const sharesNum = parseStrictNumericInput(sharesCount) ?? 0;
  const rateNum = parseStrictNumericInput(askingPricePerSqm) ?? 0;
  const priceCalc = computeShareOrderFromPricePerSqm({
    pricePerSqm: rateNum,
    sharesCount: sharesNum,
    areaPerShare,
  });

  const handleSelectOrder = (nextOrderIdStr: string) => {
    setSourceOrderId(nextOrderIdStr);
    const id = Number(nextOrderIdStr);
    const found = projectShareOrders.find((o) => o.id === id);
    if (!found) return;
    setSelectedPartyKey(`buyer:${found.buyerId}`);
    setUnitId(found.unitId ? String(found.unitId) : '');
    setSharesCount(String(found.sharesCount));
    if (found.buybackCommitmentDateJalali) {
      setCommitmentDateJalali(found.buybackCommitmentDateJalali);
    }
    if (typeof found.buybackAlarmDaysBefore === 'number') {
      setAlarmDaysBefore(String(found.buybackAlarmDaysBefore));
    }
    const matchedUnit = found.unitId
      ? projectUnits.find((u) => u.id === found.unitId) ?? null
      : null;
    const aps = resolveAreaPerShare({
      unit: matchedUnit,
      projectAreaSqm: project.areaSqm ?? undefined,
      projectUsefulAreaSqm: project.usefulAreaSqm ?? undefined,
      totalShares: config.totalShares,
    });
    const rate = computePricePerSqmFromTotal(found.unitPriceApplied, aps);
    if (rate > 0) setAskingPricePerSqm(String(rate));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedShares = parseStrictNumericInput(sharesCount);
    if (parsedShares === null || !Number.isInteger(parsedShares) || parsedShares < 1) {
      setError('تعداد سهم برای فروش باید عدد صحیح بزرگ‌تر از صفر باشد.');
      return;
    }

    const parsedRate = askingPricePerSqm.trim()
      ? parseStrictNumericInput(askingPricePerSqm)
      : 0;
    if (parsedRate === null || parsedRate < 0) {
      setError('قیمت پیشنهادی هر متر معتبر نیست.');
      return;
    }

    const parsedAlarm = alarmDaysBefore.trim()
      ? parseStrictNumericInput(alarmDaysBefore)
      : DEFAULT_BUYBACK_ALARM_DAYS;
    if (
      parsedAlarm === null ||
      !Number.isInteger(parsedAlarm) ||
      parsedAlarm < 0 ||
      parsedAlarm > 365
    ) {
      setError('بازه یادآوری باید عددی بین ۰ تا ۳۶۵ روز باشد.');
      return;
    }

    if (commitmentDateJalali.trim()) {
      const parsedCb = parseJalaliDate(commitmentDateJalali.trim());
      if (!parsedCb.valid) {
        setError(
          parsedCb.error || 'تاریخ تعهد بازخرید باید در قالب معتبر شمسی YYYY/MM/DD باشد.'
        );
        return;
      }
    }

    const computed = computeShareOrderFromPricePerSqm({
      pricePerSqm: parsedRate,
      sharesCount: parsedShares,
      areaPerShare,
    });

    const payload: Record<string, unknown> = {
      projectId: project.id,
      sourceOrderId: sourceOrderId ? Number(sourceOrderId) : null,
      unitId: unitId ? Number(unitId) : null,
      sharesCount: parsedShares,
      askingPricePerSqm: parsedRate,
      askingTotalPrice: computed.totalPrice,
      commitmentDateJalali: commitmentDateJalali.trim(),
      alarmDaysBefore: parsedAlarm,
      status,
      requestedDateJalali,
      notes: notes.trim(),
    };

    if (!isEditing) {
      if (sellerSelectionMode === 'existing') {
        if (!selectedPartyKey) {
          setError('لطفاً فروشنده را انتخاب کنید.');
          return;
        }
        if (selectedPartyKey.startsWith('cp:')) {
          payload.counterpartyId = Number(selectedPartyKey.slice(3));
        } else if (selectedPartyKey.startsWith('buyer:')) {
          payload.sellerId = Number(selectedPartyKey.slice(6));
        }
      } else {
        if (!sellerFullName.trim() || sellerFullName.trim().length < 2) {
          setError('نام کامل فروشنده الزامی است.');
          return;
        }
        const normalized = normalizePhoneNumber(sellerPhone);
        if (!/^\d{8,15}$/.test(normalized)) {
          setError('شماره تماس معتبر وارد کنید.');
          return;
        }
        payload.seller = {
          fullName: sellerFullName.trim(),
          phone: sellerPhone.trim(),
        };
      }
    }

    setSaving(true);
    const err = await onSave(payload, initialEntry?.id);
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-hidden bg-slate-900/50 p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sell-queue-modal-title"
    >
      <div className="flex max-h-[calc(100dvh-1.25rem)] sm:max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h3
              id="sell-queue-modal-title"
              className="text-base font-bold text-slate-900"
            >
              {isEditing
                ? `ویرایش درخواست فروش سهام — ${initialEntry?.sellerName}`
                : 'ثبت درخواست فروش سهام در صف فروش'}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              مدیریت سهامداران متقاضی فروش یا بازخرید سهام همراه با قیمت متری و هشدار تعهد
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره صف فروش"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 min-h-0 flex-col overflow-hidden"
        >
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            {!isEditing && projectShareOrders.length > 0 && (
              <div>
                <label
                  htmlFor="sq-order-select"
                  className="block text-xs font-semibold text-slate-700"
                >
                  اتصال به قرارداد سهام قبلی (اختیاری — پر کردن خودکار)
                </label>
                <select
                  id="sq-order-select"
                  value={sourceOrderId}
                  onChange={(e) => handleSelectOrder(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  <option value="">بدون اتصال مستقیم به قرارداد</option>
                  {projectShareOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      قرارداد #{toPersianDigits(o.id)} — {o.buyerName} (
                      {formatNumberFa(o.sharesCount)} سهم
                      {o.unitTitle ? ` از ${o.unitTitle}` : ''})
                      {o.buybackCommitmentDateJalali
                        ? ` · تعهد: ${formatJalaliDisplay(o.buybackCommitmentDateJalali)}`
                        : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!isEditing && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    مشخصات سهامدار فروشنده
                  </span>
                  {(buyers.length > 0 || counterparties.length > 0) && (
                    <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => setSellerSelectionMode('existing')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          sellerSelectionMode === 'existing'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600'
                        }`}
                      >
                        انتخاب از حساب‌ها
                      </button>
                      <button
                        type="button"
                        onClick={() => setSellerSelectionMode('new')}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          sellerSelectionMode === 'new'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600'
                        }`}
                      >
                        فروشنده جدید
                      </button>
                    </div>
                  )}
                </div>

                {sellerSelectionMode === 'existing' ? (
                  <select
                    aria-label="انتخاب فروشنده"
                    value={selectedPartyKey}
                    onChange={(e) => setSelectedPartyKey(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  >
                    {buyers.map((b) => (
                      <option key={`buyer:${b.id}`} value={`buyer:${b.id}`}>
                        {b.fullName} — {toPersianDigits(b.phone)}
                      </option>
                    ))}
                    {counterparties
                      .filter((cp) => !linkedCpIds.has(cp.id))
                      .map((cp) => (
                        <option key={`cp:${cp.id}`} value={`cp:${cp.id}`}>
                          {cp.fullName} —{' '}
                          {cp.phone ? toPersianDigits(cp.phone) : 'بدون شماره'}
                        </option>
                      ))}
                    {unlinkedBuyers.length === 0 && buyers.length === 0 && counterparties.length === 0 && (
                      <option value="">حسابی یافت نشد</option>
                    )}
                  </select>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      placeholder="نام کامل فروشنده"
                      value={sellerFullName}
                      onChange={(e) => setSellerFullName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                    />
                    <input
                      type="tel"
                      dir="ltr"
                      placeholder="09123456789"
                      value={sellerPhone}
                      onChange={(e) => setSellerPhone(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums focus:border-sky-700 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="sq-unit"
                  className="block text-xs font-semibold text-slate-700"
                >
                  واحد مرتبط (اختیاری)
                </label>
                <select
                  id="sq-unit"
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  <option value="">سهام عمومی پروژه</option>
                  {projectUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.title} (طبقه {toPersianDigits(u.floorNumber)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="sq-shares"
                  className="block text-xs font-semibold text-slate-700"
                >
                  تعداد سهم برای فروش
                </label>
                <input
                  id="sq-shares"
                  type="text"
                  inputMode="numeric"
                  value={sharesCount}
                  onChange={(e) => setSharesCount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="sq-status"
                  className="block text-xs font-semibold text-slate-700"
                >
                  وضعیت
                </label>
                <select
                  id="sq-status"
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as ProjectSellQueueStatus)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
                >
                  <option value="waiting">در صف فروش</option>
                  <option value="matched">تطبیق‌یافته با خریدار</option>
                  <option value="sold">فروخته‌شده / بازخریدشده</option>
                  <option value="canceled">انصراف</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="sq-price-per-sqm"
                  className="block text-xs font-semibold text-slate-700"
                >
                  قیمت پیشنهادی هر متر مربع ({project.currency})
                </label>
                <PriceNumberInput
                  id="sq-price-per-sqm"
                  value={askingPricePerSqm}
                  onChange={setAskingPricePerSqm}
                  currency={project.currency}
                />
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 flex flex-col justify-center tabular-nums">
                <span className="text-[11px] text-sky-900">
                  مبلغ کل پیشنهادی ({formatNumberFa(priceCalc.totalAreaSold, { maxDecimals: 2 })} متر):
                </span>
                <strong className="text-sm font-extrabold text-emerald-800">
                  {formatCurrencyValue(priceCalc.totalPrice, project.currency)}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <JalaliDatePicker
                label="تاریخ تعهد بازخرید"
                value={commitmentDateJalali}
                onChange={setCommitmentDateJalali}
              />
              <div>
                <label
                  htmlFor="sq-alarm-days"
                  className="block text-xs font-semibold text-slate-700"
                >
                  یادآوری (روز قبل)
                </label>
                <input
                  id="sq-alarm-days"
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  value={alarmDaysBefore}
                  onChange={(e) => setAlarmDaysBefore(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold tabular-nums focus:border-amber-700 focus:outline-none"
                />
              </div>
              <JalaliDatePicker
                label="تاریخ ثبت در صف"
                value={requestedDateJalali}
                onChange={setRequestedDateJalali}
              />
            </div>

            <div>
              <label
                htmlFor="sq-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                توضیحات
              </label>
              <textarea
                id="sq-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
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
              className="rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? 'در حال ذخیره...' : isEditing ? 'ذخیره تغییرات' : 'ثبت در صف فروش'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


