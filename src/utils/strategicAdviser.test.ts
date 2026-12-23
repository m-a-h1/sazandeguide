import assert from 'node:assert/strict';
import test from 'node:test';
import {
  authorizeAdviserScope,
  buildInflationHedgePlan,
  computePortfolioCashTimeline,
  computeSalesVelocityAnalytics,
  rankWarehouseShortagesForHedging,
  validateStrategySettingsPatch,
} from './strategicAdviser';

test('authorizeAdviserScope allows portfolio scope for admin even when vault is locked', () => {
  const allowed = authorizeAdviserScope({
    actorType: 'builder_admin',
    builderId: 10,
    vaultUnlocked: false,
    targetType: 'portfolio',
    targetId: 0,
    recordOwnerBuilderId: 10,
  });
  assert.equal(allowed.allowed, true);

  const nonAdmin = authorizeAdviserScope({
    actorType: 'team_user',
    builderId: 10,
    vaultUnlocked: true,
    targetType: 'portfolio',
    targetId: 0,
    recordOwnerBuilderId: 10,
  });
  assert.equal(nonAdmin.allowed, false);
  assert.equal(nonAdmin.status, 403);

  const lockedVault = authorizeAdviserScope({
    actorType: 'builder_admin',
    builderId: 10,
    vaultUnlocked: false,
    targetType: 'property_asset',
    targetId: 5,
    recordOwnerBuilderId: 10,
  });
  assert.equal(lockedVault.allowed, false);
  assert.equal(lockedVault.status, 403);
});

test('validateStrategySettingsPatch validates bounds cleanly', () => {
  const bad = validateStrategySettingsPatch({ planningHorizonMonths: 0 });
  assert.equal(bad.valid, false);

  const good = validateStrategySettingsPatch({
    planningHorizonMonths: 6,
    cashSafetyBufferAmount: 2_000_000_000,
    maxIdleCashAmount: 3_000_000_000,
    annualInflationAssumptionPercent: 45,
  });
  assert.equal(good.valid, true);
  assert.equal(good.data?.planningHorizonMonths, 6);
  assert.equal(good.data?.annualInflationAssumptionPercent, 45);
});

test('computePortfolioCashTimeline deduplicates synced receipts and detects shortfall & delay sensitivity', () => {
  const res = computePortfolioCashTimeline({
    asOfDateJalali: '1405/04/01',
    availableCash: 5_000_000_000,
    safetyBufferAmount: 2_000_000_000,
    horizonMonths: 6,
    rawEntries: [
      {
        id: 'tx:1',
        source: 'treasury_transaction',
        direction: 'inflow',
        amount: 1_000_000_000,
        dueDateJalali: '1405/03/20',
        confirmed: true,
        description: 'Already in bank',
      },
      {
        id: 'check:1',
        source: 'treasury_check',
        direction: 'outflow',
        amount: 4_000_000_000,
        dueDateJalali: '1405/05/01',
        confirmed: true,
        description: 'چک میلگرد',
        linkedCheckId: 1,
      },
      {
        id: 'order:1:step:1',
        source: 'project_sale_step',
        direction: 'inflow',
        amount: 2_500_000_000,
        dueDateJalali: '1405/04/20',
        confirmed: false,
        description: 'قسط خریدار',
      },
    ],
  });

  // Spendable = 5B - 2B = 3B. Tx:1 excluded as duplicate.
  assert.equal(res.excludedDuplicatesCount, 1);
  assert.equal(res.spendableOpeningCash, 3_000_000_000);
  // Base timeline: 3B + 2.5B (1405/04/20) - 4B (1405/05/01) = +1.5B (no shortfall)
  assert.equal(res.earliestShortfall, null);
  assert.equal(res.netHorizonBalanceAfterBuffer, 1_500_000_000);
  // +30 day delay pushes buyer installment to 1405/05/20 -> shortfall of 1B on 1405/05/01
  assert.equal(res.delaySensitivity[0].earliestShortfall?.amount, 1_000_000_000);
  assert.equal(res.delaySensitivity[0].earliestShortfall?.dateJalali, '1405/05/01');
});

test('computeSalesVelocityAnalytics computes monthly pace and marks seasonal sales not_connected', () => {
  const analytics = computeSalesVelocityAnalytics({
    asOfDateJalali: '1405/04/10',
    orders: [
      {
        id: 1,
        projectId: 1,
        saleType: 'unit',
        sharesCount: 0,
        totalAmount: 10_000_000_000,
        paidAmount: 4_000_000_000,
        saleDateJalali: '1405/03/15',
        status: 'active',
      },
      {
        id: 2,
        projectId: 1,
        saleType: 'share',
        sharesCount: 5,
        totalAmount: 2_000_000_000,
        paidAmount: 2_000_000_000,
        saleDateJalali: '1405/04/01',
        status: 'active',
      },
      {
        id: 3,
        projectId: 1,
        saleType: 'share',
        sharesCount: 2,
        totalAmount: 1_000_000_000,
        paidAmount: 0,
        saleDateJalali: '1405/04/02',
        status: 'canceled',
      },
    ],
    waitlist: [
      { id: 1, projectId: 1, interestType: 'share', requestedShares: 4, maxBudget: 3_000_000_000, status: 'waiting' },
      { id: 2, projectId: 1, interestType: 'unit', requestedShares: null, maxBudget: 9_000_000_000, status: 'contacted' },
      { id: 3, projectId: 1, interestType: 'share', requestedShares: 1, maxBudget: 500_000_000, status: 'converted' },
    ],
    units: [{ status: 'sold' }, { status: 'available' }, { status: 'reserved' }],
  });

  assert.equal(analytics.activeOrdersCount, 2);
  assert.equal(analytics.totalContractValue, 12_000_000_000);
  assert.equal(analytics.collectionRatioPercent, 50);
  assert.equal(analytics.distinctActiveMonths, 2);
  assert.equal(analytics.avgOrdersPerActiveMonth, 1);
  assert.equal(analytics.waitlist.activeCount, 2);
  assert.equal(analytics.waitlist.recordedBudgetTotal, 12_000_000_000);
  assert.equal(analytics.inventory.availableUnitsCount, 1);
  assert.equal(analytics.seasonalSales.status, 'not_connected');
  assert.equal(analytics.seasonalSales.seasonalSummary, null);
});

test('rankWarehouseShortagesForHedging & buildInflationHedgePlan prioritize materials first', () => {
  const shortages = rankWarehouseShortagesForHedging(
    [
      {
        id: 1,
        projectId: 1,
        projectName: 'پروژه الف',
        materialId: null,
        materialName: 'آجر سفال',
        category: 'دیوارچینی',
        unit: 'قالب',
        requiredQuantity: 1000,
        allocatedQuantity: 0,
        status: 'needed',
        processStepTitle: 'دیوارچینی',
        neededByDateJalali: '1405/05/01',
        alarmLeadDays: 5,
      },
      {
        id: 2,
        projectId: 1,
        projectName: 'پروژه الف',
        materialId: 9,
        materialName: 'میلگرد ۱۶',
        category: 'آرماتور',
        unit: 'تن',
        requiredQuantity: 20,
        allocatedQuantity: 5,
        status: 'partially_allocated',
        processStepTitle: 'فونداسیون',
        neededByDateJalali: '1405/04/12',
        alarmLeadDays: 5,
        freeStockAvailable: 3,
      },
      {
        id: 3,
        projectId: 1,
        projectName: 'پروژه الف',
        materialId: 5,
        materialName: 'سیمان',
        category: 'سیمان',
        unit: 'کیسه',
        requiredQuantity: 100,
        allocatedQuantity: 100,
        status: 'allocated',
        neededByDateJalali: '1405/04/11',
        alarmLeadDays: 5,
      },
    ],
    '1405/04/10'
  );

  assert.equal(shortages.length, 2);
  assert.equal(shortages[0].materialName, 'میلگرد ۱۶');
  assert.equal(shortages[0].shortageQuantity, 15);
  assert.equal(shortages[0].severity, 'urgent');

  const plan = buildInflationHedgePlan({
    availableCash: 8_000_000_000,
    safetyBufferAmount: 2_000_000_000,
    maxIdleCashAmount: 3_000_000_000,
    horizonMonths: 12,
    annualInflationAssumptionPercent: 50,
    rankedShortages: shortages,
  });

  assert.equal(plan.excessCashToConvert, 5_000_000_000);
  assert.ok(plan.estimatedPurchasingPowerLossIfHeld > 1_000_000_000);
  assert.equal(plan.priorities[0].category, 'warehouse_materials');
  assert.equal(plan.priorities[1].category, 'land_and_real_assets');
});
