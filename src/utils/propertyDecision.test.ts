import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizeDecisionToolCall,
  buildSellVsHoldComparison,
  deduplicateCashFlowEntries,
  sanitizePropertyForAi,
  validateDecisionProfilePatch,
  validateMarketEvidenceInput,
} from './propertyDecision';

test('authorizeDecisionToolCall enforces admin-only, ownership, and vault unlock', () => {
  assert.equal(
    authorizeDecisionToolCall({
      actorType: 'team_user',
      builderId: 1,
      vaultUnlocked: true,
      targetType: 'project',
      targetId: 10,
      recordOwnerBuilderId: 1,
    }).allowed,
    false
  );

  assert.equal(
    authorizeDecisionToolCall({
      actorType: 'builder_admin',
      builderId: 1,
      vaultUnlocked: true,
      targetType: 'project',
      targetId: 10,
      recordOwnerBuilderId: 2,
    }).allowed,
    false
  );

  assert.equal(
    authorizeDecisionToolCall({
      actorType: 'builder_admin',
      builderId: 1,
      vaultUnlocked: false,
      targetType: 'property_asset',
      targetId: 5,
      recordOwnerBuilderId: 1,
    }).allowed,
    false
  );

  assert.equal(
    authorizeDecisionToolCall({
      actorType: 'builder_admin',
      builderId: 1,
      vaultUnlocked: true,
      targetType: 'property_asset',
      targetId: 5,
      recordOwnerBuilderId: 1,
    }).allowed,
    true
  );
});

test('buildSellVsHoldComparison never coerces missing required inputs to 0', () => {
  const res = buildSellVsHoldComparison({
    asOfDateJalali: '1405/01/01',
    currency: 'تومان',
    availableCash: null,
    committedCashAmount: null,
    offerGrossAmount: null,
    sellingCostPercent: null,
    monthlyRentIncome: null,
    monthlyHoldingCost: null,
    remainingConstructionCost: null,
    holdingHorizonMonths: null,
    annualDiscountRatePercent: null,
  });

  assert.equal(res.status, 'missing_inputs');
  assert.equal(res.decisionSignal, 'requires_assumption');
  assert.equal(res.breakEvenFutureSalePrice, null);
  assert.ok(res.missingFields.length >= 6);
});

test('buildSellVsHoldComparison rejects currency mismatch and unset currency', () => {
  const unset = buildSellVsHoldComparison({
    asOfDateJalali: '1405/01/01',
    currency: 'تعیین‌نشده',
    availableCash: 1000,
    committedCashAmount: 0,
    offerGrossAmount: 5000,
    sellingCostPercent: 2,
    monthlyRentIncome: 0,
    monthlyHoldingCost: 0,
    remainingConstructionCost: 0,
    holdingHorizonMonths: 6,
    annualDiscountRatePercent: 30,
  });
  assert.equal(unset.status, 'currency_mismatch');

  const mismatch = buildSellVsHoldComparison({
    asOfDateJalali: '1405/01/01',
    currency: 'تومان',
    evidenceCurrency: 'ریال',
    availableCash: 1000,
    committedCashAmount: 0,
    offerGrossAmount: 5000,
    sellingCostPercent: 2,
    monthlyRentIncome: 0,
    monthlyHoldingCost: 0,
    remainingConstructionCost: 0,
    holdingHorizonMonths: 6,
    annualDiscountRatePercent: 30,
  });
  assert.equal(mismatch.status, 'currency_mismatch');
});

test('buildSellVsHoldComparison computes shortfall, break-even price with discount rate, and late payment sensitivity', () => {
  const res = buildSellVsHoldComparison({
    asOfDateJalali: '1405/01/01',
    currency: 'تومان',
    availableCash: 500_000_000,
    committedCashAmount: 100_000_000, // usable = 400M
    offerGrossAmount: 10_000_000_000,
    sellingCostPercent: 3, // net = 9.7B
    offerPaymentSteps: [
      { title: 'پیش‌پرداخت', amount: 4_000_000_000, dueDateJalali: '1405/01/01', confirmed: true },
      { title: 'تحویل', amount: 6_000_000_000, dueDateJalali: '1405/04/01', confirmed: true },
    ],
    monthlyRentIncome: 50_000_000,
    monthlyHoldingCost: 20_000_000,
    remainingConstructionCost: 0,
    holdingHorizonMonths: 12,
    annualDiscountRatePercent: 30,
    expectedAnnualAppreciationPercent: 40,
    datedObligations: [
      {
        id: 'chk:1',
        source: 'treasury_check',
        direction: 'outflow',
        amount: 600_000_000,
        dueDateJalali: '1405/02/01',
        confirmed: true,
        description: 'چک فولاد',
        linkedCheckId: 1,
      },
    ],
    datedExpectedReceipts: [
      {
        id: 'step:1',
        source: 'project_sale_step',
        direction: 'inflow',
        amount: 300_000_000,
        dueDateJalali: '1405/01/15',
        confirmed: false,
        description: 'قسط خریدار واحد ۱',
      },
    ],
    buyerDelayScenariosDays: [30, 90],
    lateReceiptDelayDays: 60,
  });

  assert.equal(res.status, 'complete');
  assert.equal(res.usableCashStart, 400_000_000);
  assert.ok(res.sellNow);
  assert.equal(res.sellNow.sellingCosts, 300_000_000);
  assert.equal(res.sellNow.netProceeds, 9_700_000_000);
  assert.ok(res.sellNow.presentValueNetProceeds !== null && res.sellNow.presentValueNetProceeds < 9_700_000_000);

  assert.ok(res.hold);
  assert.equal(res.hold.earliestShortfall, null);
  assert.ok(res.breakEvenFutureSalePrice !== null && res.breakEvenFutureSalePrice > 10_000_000_000);

  // When expected receipt arrives 60 days late, a shortfall occurs on 1405/02/01!
  const delayedReceipt = res.latePaymentSensitivity.find(
    (s) => s.affectedType === 'expected_receipts'
  );
  assert.ok(delayedReceipt);
  assert.ok(delayedReceipt.earliestShortfall !== null);
  assert.equal(delayedReceipt.earliestShortfall?.dateJalali, '1405/02/01');
  assert.ok(delayedReceipt.earliestShortfall!.amount > 0);
});

test('deduplicateCashFlowEntries prevents double-counting synced sales and duplicate checks', () => {
  const dedup = deduplicateCashFlowEntries([
    {
      id: 'tx:1',
      source: 'treasury_transaction',
      direction: 'inflow',
      amount: 500,
      dueDateJalali: '1405/01/10',
      confirmed: true,
      description: 'واریزی فروش همگام‌شده',
    },
    {
      id: 'ord:1',
      source: 'project_sale_order',
      direction: 'inflow',
      amount: 800,
      treasurySyncedAmount: 500,
      dueDateJalali: '1405/01/10',
      confirmed: true,
      description: 'قرارداد فروش #1',
    },
    {
      id: 'chk:7:a',
      source: 'treasury_check',
      direction: 'outflow',
      amount: 200,
      dueDateJalali: '1405/02/01',
      confirmed: true,
      description: 'چک #7',
      linkedCheckId: 7,
    },
    {
      id: 'chk:7:b',
      source: 'treasury_check',
      direction: 'outflow',
      amount: 200,
      dueDateJalali: '1405/02/01',
      confirmed: true,
      description: 'چک #7 تکراری',
      linkedCheckId: 7,
    },
  ]);

  assert.equal(dedup.entries.length, 2);
  const residualOrder = dedup.entries.find((e) => e.id === 'ord:1');
  assert.equal(residualOrder?.amount, 300);
  assert.ok(dedup.excludedDuplicates.length >= 2);
});

test('sanitizePropertyForAi strips PII and bank numbers recursively', () => {
  const sanitized = sanitizePropertyForAi({
    name: 'برج آفتاب',
    buyerPhone: '09120000000',
    phone: '09121111111',
    nationalId: '0012345678',
    address: 'تهران',
    cardNumber: '60379911',
    sheba: 'IR1234',
    nested: {
      accountNumber: '12345',
      amount: 999,
    },
  });

  assert.equal('buyerPhone' in sanitized, false);
  assert.equal('phone' in sanitized, false);
  assert.equal('nationalId' in sanitized, false);
  assert.equal('address' in sanitized, false);
  assert.equal('cardNumber' in sanitized, false);
  assert.equal('sheba' in sanitized, false);
  assert.equal('accountNumber' in sanitized.nested, false);
  assert.equal(sanitized.nested.amount, 999);
});

test('validators accept valid profile patches and market evidence and reject invalid values', () => {
  const bad = validateDecisionProfilePatch({ sellingCostPercent: 99 });
  assert.equal(bad.valid, false);

  const good = validateDecisionProfilePatch({
    monthlyRentIncome: '۵۰,۰۰۰,۰۰۰',
    annualDiscountRatePercent: 32,
  });
  assert.equal(good.valid, true);
  assert.equal(good.data?.monthlyRentIncome, 50_000_000);

  const badEv = validateMarketEvidenceInput({ kind: 'wrong', title: 'تست' });
  assert.equal(badEv.valid, false);

  const goodEv = validateMarketEvidenceInput({
    kind: 'formal_offer',
    title: 'پیشنهاد خریدار نقدی',
    priceTotal: 15_000_000_000,
    currency: 'تومان',
    evidenceDateJalali: '1405/03/15',
  });
  assert.equal(goodEv.valid, true);
  assert.equal(goodEv.data?.kind, 'formal_offer');
});
