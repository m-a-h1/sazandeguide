import assert from 'node:assert/strict';
import test from 'node:test';
import type { PropertyAsset } from '../types/app';
import {
  formatVaultCountdown,
  getPropertyTypeLabel,
  summarizePropertiesPortfolio,
  validatePropertyAssetInput,
} from './properties';

test('validatePropertyAssetInput validates real estate types (land, building, unit, commercial)', () => {
  for (const type of ['land', 'building', 'unit', 'commercial'] as const) {
    const missingArea = validatePropertyAssetInput({
      type,
      title: `ملک نمونه ${type}`,
      estimatedTotalValue: 15_000_000_000,
      areaSqm: 0,
    });
    assert.equal(missingArea.valid, false);

    const valid = validatePropertyAssetInput({
      type,
      title: `ملک معتبر ${getPropertyTypeLabel(type)}`,
      estimatedTotalValue: 25_000_000_000,
      purchaseValue: 18_000_000_000,
      areaSqm: 320.5,
      usefulAreaSqm: 260,
      floorsOrUnitNo: 'طبقه ۳',
      documentStatus: 'سند تک‌برگ',
      locationOrHolder: 'تهران - الهیه',
      acquisitionDateJalali: '1403/08/15',
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.data?.areaSqm, 320.5);
    assert.equal(valid.data?.usefulAreaSqm, 260);
    assert.equal(valid.data?.acquisitionDateJalali, '1403/08/15');
  }
});

test('validatePropertyAssetInput validates gold weight, coins, karat, and dollar amounts', () => {
  const missingGoldMetrics = validatePropertyAssetInput({
    type: 'gold',
    title: 'شمش ذخیره',
    estimatedTotalValue: 5_000_000_000,
  });
  assert.equal(missingGoldMetrics.valid, false);

  const badKarat = validatePropertyAssetInput({
    type: 'gold',
    title: 'طلای آب‌شده',
    estimatedTotalValue: 4_000_000_000,
    weightGrams: 120,
    karat: 28,
  });
  assert.equal(badKarat.valid, false);

  const validGold = validatePropertyAssetInput({
    type: 'gold',
    title: 'طلای آب‌شده ۱۸ عیار',
    estimatedTotalValue: 4_500_000_000,
    weightGrams: 125.45,
    karat: 18,
    coinCount: 4,
  });
  assert.equal(validGold.valid, true);
  assert.equal(validGold.data?.weightGrams, 125.45);
  assert.equal(validGold.data?.karat, 18);
  assert.equal(validGold.data?.coinCount, 4);

  const missingDollar = validatePropertyAssetInput({
    type: 'dollar',
    title: 'دلار نقدی',
    estimatedTotalValue: 3_000_000_000,
    currencyAmount: 0,
  });
  assert.equal(missingDollar.valid, false);

  const validDollar = validatePropertyAssetInput({
    type: 'dollar',
    title: 'ذخیره ارزی صندوق',
    estimatedTotalValue: 3_500_000_000,
    currencyAmount: 50000,
  });
  assert.equal(validDollar.valid, true);
  assert.equal(validDollar.data?.currencyAmount, 50000);
});

test('validatePropertyAssetInput rejects negative values and invalid Jalali dates', () => {
  const negativeValue = validatePropertyAssetInput({
    type: 'other',
    title: 'ماشین‌آلات',
    estimatedTotalValue: -100,
  });
  assert.equal(negativeValue.valid, false);

  const badDate = validatePropertyAssetInput({
    type: 'other',
    title: 'ماشین‌آلات',
    estimatedTotalValue: 1_000_000_000,
    acquisitionDateJalali: '1403/13/99',
  });
  assert.equal(badDate.valid, false);
});

test('summarizePropertiesPortfolio aggregates total value, category metrics, and share percentages', () => {
  const base: Omit<
    PropertyAsset,
    'id' | 'type' | 'title' | 'estimatedTotalValue'
  > = {
    builderId: 1,
    purchaseValue: null,
    areaSqm: null,
    usefulAreaSqm: null,
    weightGrams: null,
    karat: null,
    coinCount: null,
    currencyAmount: null,
    quantity: null,
    unitLabel: '',
    unitPrice: null,
    floorsOrUnitNo: '',
    documentStatus: '',
    locationOrHolder: '',
    acquisitionDateJalali: '',
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };

  const assets: PropertyAsset[] = [
    {
      ...base,
      id: 1,
      type: 'land',
      title: 'زمین شمالی',
      estimatedTotalValue: 50_000_000_000,
      purchaseValue: 30_000_000_000,
      areaSqm: 500,
    },
    {
      ...base,
      id: 2,
      type: 'commercial',
      title: 'مغازه بر خیابان',
      estimatedTotalValue: 25_000_000_000,
      areaSqm: 120.5,
    },
    {
      ...base,
      id: 3,
      type: 'gold',
      title: 'طلای آب‌شده',
      estimatedTotalValue: 15_000_000_000,
      weightGrams: 250.25,
      karat: 18,
    },
    {
      ...base,
      id: 4,
      type: 'dollar',
      title: 'دلار نقد',
      estimatedTotalValue: 10_000_000_000,
      currencyAmount: 100000,
    },
  ];

  const summary = summarizePropertiesPortfolio(assets);
  assert.equal(summary.totalValue, 100_000_000_000);
  assert.equal(summary.totalPurchaseValue, 30_000_000_000);
  assert.equal(summary.totalCount, 4);
  assert.equal(summary.totalRealEstateSqm, 620.5);
  assert.equal(summary.totalGoldGrams, 250.25);
  assert.equal(summary.totalDollarAmount, 100000);

  const landBucket = summary.breakdownByType.find((b) => b.type === 'land');
  const goldBucket = summary.breakdownByType.find((b) => b.type === 'gold');
  assert.equal(landBucket?.sharePercent, 50);
  assert.equal(goldBucket?.sharePercent, 15);
});

test('formatVaultCountdown formats 10-minute session timer in Persian digits', () => {
  assert.equal(formatVaultCountdown(600_000), '۱۰:۰۰');
  assert.equal(formatVaultCountdown(599_000), '۰۹:۵۹');
  assert.equal(formatVaultCountdown(0), '۰۰:۰۰');
  assert.equal(formatVaultCountdown(-5_000), '۰۰:۰۰');
});
