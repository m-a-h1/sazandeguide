import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  PricingVersion,
  Project,
  ProjectBuyerAccount,
  ProjectSaleConfig,
  ProjectSaleOrder,
  ProjectSaleUnit,
  ProjectWaitlistEntry,
} from '../types/app';
import {
  applyInterestPercent,
  buildEvenPaymentSteps,
  checkShareOrderCapacity,
  checkUnitSaleEligibility,
  checkUnitShareOrderCapacity,
  computeAllProjectsSalesOverview,
  computeBuybackAlarmStatus,
  computeFloorBasedUnitPrice,
  computeLatestVersionCostBasis,
  computeOrderPaymentSummaryFromSteps,
  computePricePerSqmFromTotal,
  computeProjectSalesSummary,
  computeShareOrderFromPricePerSqm,
  computeTotalPriceFromPerSqm,
  computeUnitSoldSummary,
  DEFAULT_BUYBACK_ALARM_DAYS,
  deriveDefaultProjectSalesPlan,
  generateScaffoldUnitsForProject,
  getLatestPricingVersionForProject,
  getUnitEffectivePrice,
  getUnitSalePrice,
  normalizePhoneNumber,
  resolveAreaPerShare,
  resolveEffectiveProjectSaleConfig,
  validateBulkUnitsInput,
  validateBuybackFields,
  validateBuyerInput,
  validatePaymentStepsInput,
  validateSaleConfigInput,
  validateSaleOrderInput,
  validateSellQueueInput,
} from './projectSales';
import {
  formatNumericInputWithCommas,
  parseStrictNumericInput,
} from './pricing';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 1,
    name: 'برج مسکونی بهار',
    address: 'تهران',
    description: '',
    areaSqm: 1000,
    usefulAreaSqm: 800,
    floors: 4,
    units: 8,
    startDateJalali: '1405/01/01',
    endDateJalali: '1406/12/29',
    status: 'در حال ساخت',
    currency: 'تومان',
    taxPercent: 0,
    landPrice: 0,
    partnershipPercent: null,
    pdfAuditNote: '',
    draftCategoryRates: {},
    ...overrides,
  };
}

test('deriveDefaultProjectSalesPlan creates 800 shares across 4 floors and 8 units of 100 sqm', () => {
  const project = makeProject();
  const plan = deriveDefaultProjectSalesPlan(project);
  assert.equal(plan.floors, 4);
  assert.equal(plan.plannedUnits, 8);
  assert.equal(plan.totalShares, 800);
  assert.equal(plan.defaultUnitAreaSqm, 100);
  assert.equal(plan.floorPrices.length, 4);
});

test('generateScaffoldUnitsForProject assigns units across floors with differing floor prices', () => {
  const project = makeProject();
  const config: ProjectSaleConfig = {
    builderId: 10,
    projectId: 1,
    salesEnabled: true,
    totalShares: 800,
    shareUnitPrice: 80_000_000,
    interestPercent: 0,
    defaultUnitAreaSqm: 100,
    floorPrices: [
      { floorNumber: 1, label: 'طبقه ۱', pricePerSqm: 70_000_000, notes: '' },
      { floorNumber: 2, label: 'طبقه ۲', pricePerSqm: 75_000_000, notes: '' },
      { floorNumber: 3, label: 'طبقه ۳', pricePerSqm: 82_000_000, notes: '' },
      { floorNumber: 4, label: 'طبقه ۴', pricePerSqm: 95_000_000, notes: '' },
    ],
    notes: '',
  };

  const units = generateScaffoldUnitsForProject({
    project,
    config,
    builderId: 10,
  });

  assert.equal(units.length, 8);
  const sumShares = units.reduce((acc, u) => acc + u.shareEquivalent, 0);
  assert.equal(sumShares, 800);

  const floor1Units = units.filter((u) => u.floorNumber === 1);
  const floor4Units = units.filter((u) => u.floorNumber === 4);
  assert.equal(floor1Units.length, 2);
  assert.equal(floor4Units.length, 2);
  assert.equal(floor1Units[0].fixedPrice, 7_000_000_000);
  assert.equal(floor4Units[0].fixedPrice, 9_500_000_000);
  assert.ok(floor4Units[0].fixedPrice > floor1Units[0].fixedPrice);
});

test('normalizePhoneNumber & validateBuyerInput normalize Persian digits and +98 prefix', () => {
  assert.equal(normalizePhoneNumber('۰۹۱۲-۳۴۵ ۶۷۸۹'), '09123456789');
  assert.equal(normalizePhoneNumber('+98 912 111 2233'), '09121112233');
  assert.equal(normalizePhoneNumber('00989351234567'), '09351234567');

  const validBuyer = validateBuyerInput({
    fullName: 'علی رضایی',
    phone: '۰۹۱۲۳۴۵۶۷۸۹',
  });
  assert.equal(validBuyer.valid, true);
  assert.equal(validBuyer.data?.phone, '09123456789');

  const badPhone = validateBuyerInput({
    fullName: 'سارا محمدی',
    phone: '123',
  });
  assert.equal(badPhone.valid, false);
});

test('computeProjectSalesSummary tracks direct shares, whole unit sales, shareholders, and waitlist accurately', () => {
  const project = makeProject();
  const config: ProjectSaleConfig = {
    builderId: 1,
    projectId: 1,
    salesEnabled: true,
    totalShares: 800,
    shareUnitPrice: 80_000_000,
    interestPercent: 0,
    defaultUnitAreaSqm: 100,
    floorPrices: [
      { floorNumber: 1, label: 'طبقه ۱', pricePerSqm: 70_000_000, notes: '' },
      { floorNumber: 4, label: 'طبقه ۴', pricePerSqm: 95_000_000, notes: '' },
    ],
    notes: '',
  };

  const buyers: ProjectBuyerAccount[] = [
    { id: 1, builderId: 1, fullName: 'امیرحسین کریمی', phone: '09121111111', nationalId: '', notes: '' },
    { id: 2, builderId: 1, fullName: 'مریم اکبری', phone: '09122222222', nationalId: '', notes: '' },
    { id: 3, builderId: 1, fullName: 'رضا موسوی', phone: '09123333333', nationalId: '', notes: '' },
  ];

  const units: ProjectSaleUnit[] = [
    {
      id: 11,
      builderId: 1,
      projectId: 1,
      unitCode: 'F1-U1',
      title: 'واحد ۱ (طبقه ۱)',
      floorNumber: 1,
      areaSqm: 100,
      shareEquivalent: 100,
      fixedPrice: 7_000_000_000,
      status: 'available',
      buyerId: null,
      soldDateJalali: '',
      notes: '',
    },
    {
      id: 18,
      builderId: 1,
      projectId: 1,
      unitCode: 'F4-U2',
      title: 'واحد ۸ (طبقه ۴)',
      floorNumber: 4,
      areaSqm: 100,
      shareEquivalent: 100,
      fixedPrice: 9_500_000_000,
      status: 'sold',
      buyerId: 2,
      soldDateJalali: '1405/03/10',
      notes: '',
    },
  ];

  const orders: ProjectSaleOrder[] = [
    {
      id: 101,
      builderId: 1,
      projectId: 1,
      buyerId: 1,
      buyerName: 'امیرحسین کریمی',
      buyerPhone: '09121111111',
      saleType: 'share',
      sharesCount: 60,
      unitId: null,
      unitTitle: '',
      floorNumber: null,
      unitPriceApplied: 80_000_000,
      totalAmount: 4_800_000_000,
      paidAmount: 4_800_000_000,
      paymentStatus: 'paid',
      saleDateJalali: '1405/03/01',
      status: 'active',
      notes: '',
    },
    {
      id: 102,
      builderId: 1,
      projectId: 1,
      buyerId: 2,
      buyerName: 'مریم اکبری',
      buyerPhone: '09122222222',
      saleType: 'unit',
      sharesCount: 100,
      unitId: 18,
      unitTitle: 'واحد ۸ (طبقه ۴)',
      floorNumber: 4,
      unitPriceApplied: 9_500_000_000,
      totalAmount: 9_500_000_000,
      paidAmount: 5_000_000_000,
      paymentStatus: 'partial',
      saleDateJalali: '1405/03/10',
      status: 'active',
      notes: '',
    },
    {
      id: 103,
      builderId: 1,
      projectId: 1,
      buyerId: 1,
      buyerName: 'امیرحسین کریمی',
      buyerPhone: '09121111111',
      saleType: 'share',
      sharesCount: 20,
      unitId: null,
      unitTitle: '',
      floorNumber: null,
      unitPriceApplied: 80_000_000,
      totalAmount: 1_600_000_000,
      paidAmount: 0,
      paymentStatus: 'pending',
      saleDateJalali: '1405/03/11',
      status: 'canceled',
      notes: '',
    },
  ];

  const waitlist: ProjectWaitlistEntry[] = [
    {
      id: 201,
      builderId: 1,
      projectId: 1,
      buyerId: 3,
      buyerName: 'رضا موسوی',
      buyerPhone: '09123333333',
      interestType: 'share',
      requestedShares: 40,
      preferredFloor: null,
      preferredUnitId: null,
      preferredUnitTitle: '',
      maxBudget: null,
      status: 'waiting',
      convertedOrderId: null,
      requestedDateJalali: '1405/03/12',
      notes: '',
    },
    {
      id: 202,
      builderId: 1,
      projectId: 1,
      buyerId: 1,
      buyerName: 'امیرحسین کریمی',
      buyerPhone: '09121111111',
      interestType: 'unit',
      requestedShares: 100,
      preferredFloor: 1,
      preferredUnitId: 11,
      preferredUnitTitle: 'واحد ۱ (طبقه ۱)',
      maxBudget: null,
      status: 'converted',
      convertedOrderId: 101,
      requestedDateJalali: '1405/02/20',
      notes: '',
    },
  ];

  const summary = computeProjectSalesSummary({
    project,
    config,
    units,
    orders,
    waitlist,
    buyers,
  });

  // Canceled order 103 must be ignored
  assert.equal(summary.directSharesSold, 60);
  assert.equal(summary.unitSharesSold, 100);
  assert.equal(summary.totalSharesSold, 160);
  assert.equal(summary.remainingShares, 640);
  assert.equal(summary.soldPercent, 20);
  assert.equal(summary.soldUnitsCount, 1);
  assert.equal(summary.availableUnitsCount, 1);
  assert.equal(summary.activeWaitlistCount, 1);
  assert.equal(summary.totalWaitlistRequestedShares, 40);
  assert.equal(summary.totalRevenue, 14_300_000_000);
  assert.equal(summary.shareholdersCount, 2);
  assert.equal(summary.shareholders[0].buyerId, 2);
  assert.equal(summary.shareholders[0].totalEquivalentShares, 100);
  assert.equal(summary.shareholders[0].ownershipPercent, 12.5);
  assert.equal(summary.shareholders[1].buyerId, 1);
  assert.equal(summary.shareholders[1].directShares, 60);

  // Capacity checks
  assert.equal(
    checkShareOrderCapacity({ requestedShares: 641, summary }).ok,
    false
  );
  assert.equal(
    checkShareOrderCapacity({ requestedShares: 60, summary }).ok,
    true
  );
  assert.equal(
    checkUnitSaleEligibility({ unit: units[1], summary }).ok,
    false
  );
  assert.equal(
    checkUnitSaleEligibility({ unit: units[0], summary }).ok,
    true
  );

  // Effective unit price falls back to floor price when unit fixedPrice is 0
  assert.equal(
    getUnitEffectivePrice({ ...units[0], fixedPrice: 0 }, config),
    7_000_000_000
  );
});

test('computeAllProjectsSalesOverview aggregates multiple projects accurately', () => {
  const p1 = makeProject({ id: 1, name: 'پروژه الف', usefulAreaSqm: 800, units: 8, floors: 4 });
  const p2 = makeProject({ id: 2, name: 'پروژه ب', usefulAreaSqm: 500, units: 5, floors: 5 });

  const overview = computeAllProjectsSalesOverview({
    projects: [p1, p2],
    configs: [],
    units: [],
    orders: [
      {
        id: 1,
        builderId: 1,
        projectId: 1,
        buyerId: 1,
        buyerName: 'خریدار ۱',
        buyerPhone: '09120000001',
        saleType: 'share',
        sharesCount: 200,
        unitId: null,
        unitTitle: '',
        floorNumber: null,
        unitPriceApplied: 10_000_000,
        totalAmount: 2_000_000_000,
        paidAmount: 2_000_000_000,
        paymentStatus: 'paid',
        saleDateJalali: '1405/03/01',
        status: 'active',
        notes: '',
      },
    ],
    waitlist: [
      {
        id: 1,
        builderId: 1,
        projectId: 2,
        buyerId: 2,
        buyerName: 'متقاضی ۲',
        buyerPhone: '09120000002',
        interestType: 'share',
        requestedShares: 50,
        preferredFloor: null,
        preferredUnitId: null,
        preferredUnitTitle: '',
        maxBudget: null,
        status: 'waiting',
        convertedOrderId: null,
        requestedDateJalali: '1405/03/05',
        notes: '',
      },
    ],
    buyers: [],
  });

  assert.equal(overview.totalProjects, 2);
  assert.equal(overview.totalShares, 1300);
  assert.equal(overview.totalSharesSold, 200);
  assert.equal(overview.totalRemainingShares, 1100);
  assert.equal(overview.totalActiveWaitlist, 1);
  assert.equal(overview.revenueByCurrency[0].amount, 2_000_000_000);
});

test('validateSaleConfigInput and validateSaleOrderInput reject invalid payloads cleanly', () => {
  assert.equal(
    validateSaleConfigInput({ totalShares: 0, shareUnitPrice: 100 }).valid,
    false
  );
  assert.equal(
    validateSaleConfigInput({ totalShares: 800, shareUnitPrice: -5 }).valid,
    false
  );
  assert.equal(
    validateSaleOrderInput({ saleType: 'share', sharesCount: 0 }).valid,
    false
  );
  assert.equal(
    validateSaleOrderInput({ saleType: 'unit', unitId: null }).valid,
    false
  );
});

test('validateBulkUnitsInput supports custom uneven square meters per house and floor rate calculation', () => {
  const config: ProjectSaleConfig = {
    builderId: 1,
    projectId: 1,
    salesEnabled: true,
    totalShares: 800,
    shareUnitPrice: 80_000_000,
    interestPercent: 0,
    defaultUnitAreaSqm: 100,
    floorPrices: [
      { floorNumber: 1, label: 'طبقه ۱', pricePerSqm: 70_000_000, notes: '' },
      { floorNumber: 4, label: 'طبقه ۴', pricePerSqm: 95_000_000, notes: '' },
    ],
    notes: '',
  };

  assert.equal(computeFloorBasedUnitPrice(85, 1, config), 5_950_000_000);
  assert.equal(computeFloorBasedUnitPrice(115, 4, config), 10_925_000_000);

  const bulkResult = validateBulkUnitsInput([
    {
      id: 1,
      title: 'واحد ۱ (کوچک)',
      floorNumber: 1,
      areaSqm: 85.5,
      shareEquivalent: 86,
      fixedPrice: 5_985_000_000,
    },
    {
      id: 2,
      title: 'واحد ۲ (بزرگ)',
      floorNumber: 4,
      areaSqm: 114.5,
      shareEquivalent: 115,
      fixedPrice: 10_877_500_000,
    },
  ]);

  assert.equal(bulkResult.valid, true);
  assert.equal(bulkResult.totalAreaSqm, 200);
  assert.equal(bulkResult.totalShareEquivalent, 201);
  assert.equal(bulkResult.items?.[0].areaSqm, 85.5);
  assert.equal(bulkResult.items?.[1].areaSqm, 114.5);

  const invalidBulk = validateBulkUnitsInput([
    { title: 'واحد خراب', floorNumber: 1, areaSqm: 0 },
  ]);
  assert.equal(invalidBulk.valid, false);
});

test('step-by-step payment schedule builder, validation, and status transitions work accurately', () => {
  const generated = buildEvenPaymentSteps({
    totalAmount: 1_000_000_000,
    stepCount: 4,
    startDateJalali: '1405/09/15',
    downPaymentAmount: 400_000_000,
    firstStepPaid: true,
  });
  assert.equal(generated.length, 4);
  assert.equal(generated[0].amount, 400_000_000);
  assert.equal(generated[0].status, 'paid');
  assert.equal(generated[0].paidAmount, 400_000_000);
  assert.equal(generated[1].status, 'pending');
  assert.equal(
    generated.reduce((s, step) => s + step.amount, 0),
    1_000_000_000
  );

  const partialCheck = validatePaymentStepsInput(generated, 1_000_000_000);
  assert.equal(partialCheck.valid, true);
  assert.equal(partialCheck.summary?.paidAmount, 400_000_000);
  assert.equal(partialCheck.summary?.remainingAmount, 600_000_000);
  assert.equal(partialCheck.summary?.paymentStatus, 'partial');
  assert.equal(partialCheck.summary?.completedStepsCount, 1);

  // Marking all remaining steps done updates status to 'paid'
  const allPaid = generated.map((s) => ({
    ...s,
    status: 'paid' as const,
    paidDateJalali: '1405/12/01',
  }));
  const fullSummary = computeOrderPaymentSummaryFromSteps(
    validatePaymentStepsInput(allPaid, 1_000_000_000).steps!,
    1_000_000_000
  );
  assert.equal(fullSummary.paidAmount, 1_000_000_000);
  assert.equal(fullSummary.remainingAmount, 0);
  assert.equal(fullSummary.paymentStatus, 'paid');

  // Mismatch with contract total should be rejected
  const mismatch = validatePaymentStepsInput(
    [{ title: 'مرحله ۱', amount: 500_000_000, status: 'pending' }],
    1_000_000_000
  );
  assert.equal(mismatch.valid, false);
});

test('formatNumericInputWithCommas and parseStrictNumericInput round-trip Persian and English digits cleanly', () => {
  assert.equal(formatNumericInputWithCommas('80000000'), '80,000,000');
  assert.equal(formatNumericInputWithCommas('۱۲۵۰۰۰۰۰'), '12,500,000');
  assert.equal(
    formatNumericInputWithCommas('1250000.5', { allowDecimal: true }),
    '1,250,000.5'
  );
  assert.equal(parseStrictNumericInput('80,000,000'), 80_000_000);
  assert.equal(parseStrictNumericInput('۱۲٬۵۰۰٬۰۰۰'), 12_500_000);
});

function makeVersion(overrides: Partial<PricingVersion> = {}): PricingVersion {
  return {
    id: 1,
    projectId: 1,
    name: 'نسخه اول',
    versionDateJalali: '1405/04/01',
    description: '',
    baseReferenceType: 'BASE',
    parentVersionId: null,
    parentVersionName: null,
    categoryRatesSnapshot: {},
    taxPercentSnapshot: 10,
    landPriceSnapshot: 2_000_000_000,
    partnershipPercentSnapshot: null,
    totalBaseAmount: 6_000_000_000,
    totalReferenceAmount: 6_000_000_000,
    totalEstimatedAmount: 8_000_000_000,
    diffFromBaseAmount: 2_000_000_000,
    diffFromBasePercent: 33.33,
    itemsSnapshot: [],
    ...overrides,
  };
}

test('sales pricing automatically follows the latest pricing version and computes original cost + interest prices', () => {
  const project = makeProject({ usefulAreaSqm: 800, units: 8, floors: 4 });
  const v1 = makeVersion({
    id: 1,
    name: 'نسخه بهار',
    totalEstimatedAmount: 8_000_000_000,
    taxPercentSnapshot: 10, // +800M tax = 8.8B construction + tax
    landPriceSnapshot: 1_200_000_000, // +1.2B land = 10B total / 800 sqm = 12,500,000/sqm
  });
  const v2 = makeVersion({
    id: 2,
    name: 'نسخه پاییز (افزایش قیمت)',
    totalEstimatedAmount: 10_000_000_000,
    taxPercentSnapshot: 10, // +1B tax = 11B
    landPriceSnapshot: 1_000_000_000, // +1B = 12B total / 800 sqm = 15,000,000/sqm
  });

  const latest = getLatestPricingVersionForProject(1, [v1, v2]);
  assert.equal(latest?.id, 2);

  const costBasisV1 = computeLatestVersionCostBasis(project, v1, 800);
  assert.equal(costBasisV1.totalCostWithLandAndTax, 10_000_000_000);
  assert.equal(costBasisV1.costPerSqm, 12_500_000);
  assert.equal(costBasisV1.costPerShare, 12_500_000);

  const costBasisV2 = computeLatestVersionCostBasis(project, v2, 800);
  assert.equal(costBasisV2.totalCostWithLandAndTax, 12_000_000_000);
  assert.equal(costBasisV2.costPerSqm, 15_000_000);

  // Stored config follows latest version, with 20% interest, and Floor 4 custom override preserved
  const savedConfig: ProjectSaleConfig = {
    builderId: 1,
    projectId: 1,
    salesEnabled: true,
    totalShares: 800,
    shareUnitPrice: 12_500_000,
    interestPercent: 20,
    followLatestVersion: true,
    defaultUnitAreaSqm: 100,
    floorPrices: [
      { floorNumber: 1, label: 'طبقه ۱', pricePerSqm: 12_500_000, isCustomPrice: false, notes: '' },
      { floorNumber: 2, label: 'طبقه ۲', pricePerSqm: 12_500_000, isCustomPrice: false, notes: '' },
      { floorNumber: 3, label: 'طبقه ۳', pricePerSqm: 12_500_000, isCustomPrice: false, notes: '' },
      { floorNumber: 4, label: 'طبقه ۴', pricePerSqm: 18_000_000, isCustomPrice: true, notes: '' },
    ],
    notes: '',
  };

  const effective = resolveEffectiveProjectSaleConfig(project, savedConfig, 1, latest);
  assert.equal(effective.shareUnitPrice, 15_000_000);
  assert.equal(effective.floorPrices[0].pricePerSqm, 15_000_000);
  assert.equal(effective.floorPrices[3].pricePerSqm, 18_000_000); // custom floor kept

  // Units: auto-priced unsold unit tracks v2 (15M * 100 = 1.5B cost, 1.8B with 20% interest);
  // sold unit stays frozen at its sold fixedPrice!
  const autoAvailableUnit: ProjectSaleUnit = {
    id: 1,
    builderId: 1,
    projectId: 1,
    unitCode: 'F1-U1',
    title: 'واحد ۱ (طبقه ۱)',
    floorNumber: 1,
    areaSqm: 100,
    shareEquivalent: 100,
    fixedPrice: 1_250_000_000,
    autoPriceFromVersion: true,
    status: 'available',
    buyerId: null,
    soldDateJalali: '',
    notes: '',
  };
  const soldUnit: ProjectSaleUnit = {
    id: 2,
    builderId: 1,
    projectId: 1,
    unitCode: 'F1-U2',
    title: 'واحد ۲ (طبقه ۱)',
    floorNumber: 1,
    areaSqm: 100,
    shareEquivalent: 100,
    fixedPrice: 1_250_000_000,
    autoPriceFromVersion: true,
    status: 'sold',
    buyerId: 9,
    soldDateJalali: '1405/04/10',
    notes: '',
  };

  assert.equal(getUnitEffectivePrice(autoAvailableUnit, effective), 1_500_000_000);
  assert.equal(getUnitSalePrice(autoAvailableUnit, effective), 1_800_000_000);
  assert.equal(getUnitEffectivePrice(soldUnit, effective), 1_250_000_000);

  // Summary exposes both cost and after-interest prices for shares and floors
  const summary = computeProjectSalesSummary({
    project,
    config: savedConfig,
    units: [autoAvailableUnit, soldUnit],
    orders: [],
    waitlist: [],
    buyers: [],
    latestVersion: latest,
  });
  assert.equal(summary.latestVersionName, 'نسخه پاییز (افزایش قیمت)');
  assert.equal(summary.versionTotalCost, 12_000_000_000);
  assert.equal(summary.versionCostPerSqm, 15_000_000);
  assert.equal(summary.shareUnitPrice, 15_000_000);
  assert.equal(summary.shareSaleUnitPrice, 18_000_000);
  assert.equal(summary.floorSummaries[0].pricePerSqm, 15_000_000);
  assert.equal(summary.floorSummaries[0].salePricePerSqm, 18_000_000);
  assert.equal(summary.floorSummaries[3].pricePerSqm, 18_000_000);
  assert.equal(summary.floorSummaries[3].salePricePerSqm, 21_600_000);

  assert.equal(applyInterestPercent(15_000_000, 20), 18_000_000);

  // Validator validates interestPercent bounds
  const okCfg = validateSaleConfigInput({
    totalShares: 800,
    shareUnitPrice: 15_000_000,
    interestPercent: 20,
    followLatestVersion: true,
    floorPrices: [],
  });
  assert.equal(okCfg.valid, true);
  assert.equal(okCfg.data?.interestPercent, 20);
  assert.equal(
    validateSaleConfigInput({ totalShares: 800, interestPercent: -5 }).valid,
    false
  );
  assert.equal(
    validateSaleConfigInput({ totalShares: 800, interestPercent: 1200 }).valid,
    false
  );
});

test('share sales belonging to a house block whole-house sales, enforce per-unit capacity, and restore eligibility when canceled', () => {
  const project = makeProject({ usefulAreaSqm: 200, units: 2, floors: 2 });
  const config: ProjectSaleConfig = {
    builderId: 1,
    projectId: 1,
    salesEnabled: true,
    totalShares: 200,
    shareUnitPrice: 20_000_000,
    interestPercent: 0,
    defaultUnitAreaSqm: 100,
    floorPrices: [
      { floorNumber: 1, label: 'طبقه ۱', pricePerSqm: 20_000_000, notes: '' },
      { floorNumber: 2, label: 'طبقه ۲', pricePerSqm: 22_000_000, notes: '' },
    ],
    notes: '',
  };

  const buyers: ProjectBuyerAccount[] = [
    { id: 1, builderId: 1, fullName: 'مهدی صادقی', phone: '09121110001', nationalId: '', notes: '' },
    { id: 2, builderId: 1, fullName: 'زهرا رحیمی', phone: '09121110002', nationalId: '', notes: '' },
  ];

  const unit1: ProjectSaleUnit = {
    id: 501,
    builderId: 1,
    projectId: 1,
    unitCode: 'F1-U1',
    title: 'واحد ۱ (طبقه ۱)',
    floorNumber: 1,
    areaSqm: 100,
    shareEquivalent: 100,
    fixedPrice: 2_000_000_000,
    status: 'available',
    buyerId: null,
    soldDateJalali: '',
    notes: '',
  };

  const unit2: ProjectSaleUnit = {
    id: 502,
    builderId: 1,
    projectId: 1,
    unitCode: 'F2-U1',
    title: 'واحد ۲ (طبقه ۲)',
    floorNumber: 2,
    areaSqm: 100,
    shareEquivalent: 100,
    fixedPrice: 2_200_000_000,
    status: 'available',
    buyerId: null,
    soldDateJalali: '',
    notes: '',
  };

  // Validate unitId extraction on share orders
  const parsedShareWithUnit = validateSaleOrderInput({
    saleType: 'share',
    sharesCount: 30,
    unitId: 501,
  });
  assert.equal(parsedShareWithUnit.valid, true);
  assert.equal(parsedShareWithUnit.data?.unitId, 501);

  const invalidShareUnit = validateSaleOrderInput({
    saleType: 'share',
    sharesCount: 30,
    unitId: -4,
  });
  assert.equal(invalidShareUnit.valid, false);

  const shareOrderOnUnit1: ProjectSaleOrder = {
    id: 9001,
    builderId: 1,
    projectId: 1,
    buyerId: 1,
    buyerName: 'مهدی صادقی',
    buyerPhone: '09121110001',
    saleType: 'share',
    sharesCount: 30,
    unitId: 501,
    unitTitle: 'واحد ۱ (طبقه ۱)',
    floorNumber: 1,
    unitPriceApplied: 20_000_000,
    totalAmount: 600_000_000,
    paidAmount: 600_000_000,
    paymentStatus: 'paid',
    saleDateJalali: '1405/05/01',
    status: 'active',
    notes: '',
  };

  const summary = computeProjectSalesSummary({
    project,
    config,
    units: [unit1, unit2],
    orders: [shareOrderOnUnit1],
    waitlist: [],
    buyers,
  });

  // Unit 1 breakdown shows 30 shares sold, 70 remaining, partial state, whole-sale locked
  const bd1 = summary.unitBreakdowns[501];
  const bd2 = summary.unitBreakdowns[502];
  assert.equal(bd1.directSharesSold, 30);
  assert.equal(bd1.remainingShares, 70);
  assert.equal(bd1.hasPartialShareSales, true);
  assert.equal(bd1.canSellWholeUnit, false);
  assert.equal(bd1.canSellShares, true);
  assert.equal(bd1.shareholderNames.length, 1);
  assert.equal(bd1.shareholderNames[0].fullName, 'مهدی صادقی');
  assert.equal(bd1.shareholderNames[0].sharesCount, 30);

  // Unit 2 remains completely free for whole-unit or share sale
  assert.equal(bd2.directSharesSold, 0);
  assert.equal(bd2.remainingShares, 100);
  assert.equal(bd2.hasPartialShareSales, false);
  assert.equal(bd2.canSellWholeUnit, true);
  assert.equal(bd2.canSellShares, true);

  assert.equal(summary.partialShareUnitsCount, 1);
  assert.equal(summary.availableUnitsCount, 1);
  assert.equal(summary.soldUnitsCount, 0);
  assert.equal(summary.floorSummaries[0].partialShareUnits, 1);

  // Whole-unit eligibility check rejects unit 1 and accepts unit 2
  const unit1WholeCheck = checkUnitSaleEligibility({ unit: unit1, summary });
  assert.equal(unit1WholeCheck.ok, false);
  assert.match(unit1WholeCheck.error ?? '', /سهم فروخته شده/);
  assert.equal(checkUnitSaleEligibility({ unit: unit2, summary }).ok, true);

  // Per-unit share capacity check requires unit when units exist, blocks >70, allows <=70
  assert.equal(
    checkUnitShareOrderCapacity({
      requestedShares: 10,
      unit: null,
      projectUnitsCount: 2,
      summary,
    }).ok,
    false
  );
  assert.equal(
    checkUnitShareOrderCapacity({
      requestedShares: 71,
      unit: unit1,
      projectUnitsCount: 2,
      summary,
    }).ok,
    false
  );
  assert.equal(
    checkUnitShareOrderCapacity({
      requestedShares: 70,
      unit: unit1,
      projectUnitsCount: 2,
      summary,
    }).ok,
    true
  );

  // Canceling the share order restores unit 1 to whole-unit eligibility
  const summaryAfterCancel = computeProjectSalesSummary({
    project,
    config,
    units: [unit1, unit2],
    orders: [{ ...shareOrderOnUnit1, status: 'canceled' }],
    waitlist: [],
    buyers,
  });
  assert.equal(summaryAfterCancel.unitBreakdowns[501].directSharesSold, 0);
  assert.equal(summaryAfterCancel.unitBreakdowns[501].canSellWholeUnit, true);
  assert.equal(summaryAfterCancel.partialShareUnitsCount, 0);
  assert.equal(summaryAfterCancel.availableUnitsCount, 2);
  assert.equal(
    checkUnitSaleEligibility({ unit: unit1, summary: summaryAfterCancel }).ok,
    true
  );
});

test('per-square-meter pricing helpers convert cleanly for whole units and shares', () => {
  // Whole unit conversion
  assert.equal(computeTotalPriceFromPerSqm(85_000_000, 120), 10_200_000_000);
  assert.equal(computePricePerSqmFromTotal(10_200_000_000, 120), 85_000_000);
  assert.equal(computeTotalPriceFromPerSqm(0, 120), 0);
  assert.equal(computeTotalPriceFromPerSqm(85_000_000, 0), 0);
  assert.equal(computePricePerSqmFromTotal(10_000_000_000, 0), 0);

  // Fractional area rounds cleanly
  assert.equal(computeTotalPriceFromPerSqm(100_000_000, 112.5), 11_250_000_000);

  // Area per share resolution: unit ratio preferred, then project ratio, then 1
  assert.equal(
    resolveAreaPerShare({
      unit: { areaSqm: 120, shareEquivalent: 100 },
      projectUsefulAreaSqm: 1000,
      totalShares: 500,
    }),
    1.2
  );
  assert.equal(
    resolveAreaPerShare({
      unit: null,
      projectUsefulAreaSqm: 1000,
      totalShares: 500,
    }),
    2
  );
  assert.equal(
    resolveAreaPerShare({
      unit: null,
      projectAreaSqm: 600,
      totalShares: 600,
    }),
    1
  );
  assert.equal(resolveAreaPerShare({ unit: null }), 1);

  // Share order pricing stays consistent with backend sharesCount * perSharePrice
  const order1 = computeShareOrderFromPricePerSqm({
    pricePerSqm: 80_000_000,
    sharesCount: 30,
    areaPerShare: 1,
  });
  assert.equal(order1.perSharePrice, 80_000_000);
  assert.equal(order1.totalAreaSold, 30);
  assert.equal(order1.totalPrice, 2_400_000_000);

  const order2 = computeShareOrderFromPricePerSqm({
    pricePerSqm: 100_000_000,
    sharesCount: 15,
    areaPerShare: 1.25,
  });
  assert.equal(order2.perSharePrice, 125_000_000);
  assert.equal(order2.totalAreaSold, 18.75);
  assert.equal(order2.totalPrice, 15 * order2.perSharePrice);

  // Invalid / zero inputs stay safe
  const zeroOrder = computeShareOrderFromPricePerSqm({
    pricePerSqm: -5,
    sharesCount: 10,
    areaPerShare: 1,
  });
  assert.equal(zeroOrder.perSharePrice, 0);
  assert.equal(zeroOrder.totalPrice, 0);
});

test('buyback commitment alarm defaults to 14 days and classifies all states accurately', () => {
  assert.equal(DEFAULT_BUYBACK_ALARM_DAYS, 14);

  const none = computeBuybackAlarmStatus({
    commitmentDateJalali: '',
    todayJalali: '1405/06/01',
  });
  assert.equal(none.state, 'none');
  assert.equal(none.isUrgent, false);
  assert.equal(none.alarmDaysBefore, 14);

  const upcoming = computeBuybackAlarmStatus({
    commitmentDateJalali: '1405/06/25',
    alarmDaysBefore: 14,
    todayJalali: '1405/06/01',
  });
  assert.equal(upcoming.state, 'upcoming');
  assert.equal(upcoming.daysRemaining, 24);
  assert.equal(upcoming.isUrgent, false);

  const alarm = computeBuybackAlarmStatus({
    commitmentDateJalali: '1405/06/15',
    alarmDaysBefore: 14,
    todayJalali: '1405/06/01',
  });
  assert.equal(alarm.state, 'alarm');
  assert.equal(alarm.daysRemaining, 14);
  assert.equal(alarm.isUrgent, true);

  const customAlarm = computeBuybackAlarmStatus({
    commitmentDateJalali: '1405/06/25',
    alarmDaysBefore: 30,
    todayJalali: '1405/06/01',
  });
  assert.equal(customAlarm.state, 'alarm');
  assert.equal(customAlarm.isUrgent, true);

  const due = computeBuybackAlarmStatus({
    commitmentDateJalali: '1405/06/01',
    todayJalali: '1405/06/01',
  });
  assert.equal(due.state, 'due');
  assert.equal(due.daysRemaining, 0);
  assert.equal(due.isUrgent, true);

  const overdue = computeBuybackAlarmStatus({
    commitmentDateJalali: '1405/05/27',
    todayJalali: '1405/06/01',
  });
  assert.equal(overdue.state, 'overdue');
  assert.equal(overdue.daysRemaining, -5);
  assert.equal(overdue.isUrgent, true);

  assert.equal(validateBuybackFields({ buybackAlarmDaysBefore: -1 }).valid, false);
  assert.equal(validateBuybackFields({ buybackAlarmDaysBefore: 400 }).valid, false);
  assert.equal(
    validateBuybackFields({
      buybackCommitmentDateJalali: '1405/12/20',
      buybackAlarmDaysBefore: 21,
    }).data?.buybackAlarmDaysBefore,
    21
  );
});

test('computeUnitSoldSummary summarizes whole-unit and partial share sold prices', () => {
  const unit = { id: 10, areaSqm: 120, shareEquivalent: 120 };
  const empty = computeUnitSoldSummary(unit, []);
  assert.equal(empty.hasActiveSales, false);
  assert.equal(empty.soldAmount, 0);

  const baseOrder: ProjectSaleOrder = {
    id: 1,
    builderId: 1,
    projectId: 1,
    buyerId: 1,
    buyerName: 'خریدار',
    buyerPhone: '09121111111',
    saleType: 'unit',
    sharesCount: 120,
    unitId: 10,
    unitTitle: 'واحد ۱',
    floorNumber: 1,
    unitPriceApplied: 12_000_000_000,
    totalAmount: 12_000_000_000,
    paidAmount: 12_000_000_000,
    paymentStatus: 'paid',
    saleDateJalali: '1405/06/01',
    status: 'active',
    notes: '',
  };

  const wholeSold = computeUnitSoldSummary(unit, [baseOrder]);
  assert.equal(wholeSold.hasActiveSales, true);
  assert.equal(wholeSold.isWholeSold, true);
  assert.equal(wholeSold.soldAmount, 12_000_000_000);
  assert.equal(wholeSold.soldPricePerSqm, 100_000_000);

  // Canceled orders are ignored
  assert.equal(
    computeUnitSoldSummary(unit, [{ ...baseOrder, status: 'canceled' }]).hasActiveSales,
    false
  );

  // Partial share orders aggregate cleanly
  const share1: ProjectSaleOrder = {
    ...baseOrder,
    id: 2,
    saleType: 'share',
    sharesCount: 40,
    unitPriceApplied: 90_000_000,
    totalAmount: 3_600_000_000,
    saleDateJalali: '1405/06/02',
  };
  const share2: ProjectSaleOrder = {
    ...baseOrder,
    id: 3,
    saleType: 'share',
    sharesCount: 20,
    unitPriceApplied: 105_000_000,
    totalAmount: 2_100_000_000,
    saleDateJalali: '1405/06/10',
  };
  const partial = computeUnitSoldSummary(unit, [share1, share2]);
  assert.equal(partial.isWholeSold, false);
  assert.equal(partial.soldSharesCount, 60);
  assert.equal(partial.soldAmount, 5_700_000_000);
  assert.equal(partial.soldPricePerSqm, 95_000_000);
  assert.equal(partial.latestSaleDateJalali, '1405/06/10');
});

test('validateSellQueueInput validates shares, per-meter asking price, commitment date, and alarm days', () => {
  const validRes = validateSellQueueInput({
    sharesCount: 25,
    unitId: 10,
    sourceOrderId: 5,
    askingPricePerSqm: 110_000_000,
    askingTotalPrice: 2_750_000_000,
    commitmentDateJalali: '1405/09/15',
    status: 'waiting',
    requestedDateJalali: '1405/06/01',
    notes: 'فروشنده نقد می‌خواهد',
  });
  assert.equal(validRes.valid, true);
  assert.equal(validRes.data?.alarmDaysBefore, 14);
  assert.equal(validRes.data?.sharesCount, 25);

  assert.equal(validateSellQueueInput({ sharesCount: 0 }).valid, false);
  assert.equal(
    validateSellQueueInput({ sharesCount: 10, alarmDaysBefore: -5 }).valid,
    false
  );
  assert.equal(
    validateSellQueueInput({
      sharesCount: 10,
      commitmentDateJalali: 'invalid-date',
    }).valid,
    false
  );
});

