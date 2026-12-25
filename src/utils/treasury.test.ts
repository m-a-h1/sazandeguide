import test from 'node:test';
import assert from 'node:assert/strict';
import type { TreasuryCheck, TreasuryInvoice } from '../types/app';
import {
  buildMoneyTrail,
  buildSupplierSummaries,
  buildUpcomingObligations,
  computeCheckAccountAdjustments,
  computeCheckAlarmStatus,
  computeCheckCashBalanceDelta,
  computeInvoiceSummary,
  DEFAULT_ISSUED_CHECK_ALARM_DAYS,
  findRemovedLinkedCheckIds,
  validateCheckInput,
  validateInvoiceInput,
  validateInvoicePaymentInput,
} from './treasury';

test('computeCheckCashBalanceDelta updates liquid cash balance on check settlement and reversal', () => {
  // Pending check has zero impact
  assert.equal(
    computeCheckCashBalanceDelta(null, {
      direction: 'issued',
      status: 'pending',
      amount: 100_000_000,
    }),
    0
  );

  // Marking issued check as cleared subtracts from cash balance
  assert.equal(
    computeCheckCashBalanceDelta(
      { direction: 'issued', status: 'pending', amount: 100_000_000 },
      { direction: 'issued', status: 'cleared', amount: 100_000_000 }
    ),
    -100_000_000
  );

  // Marking received check as cleared adds to cash balance
  assert.equal(
    computeCheckCashBalanceDelta(
      { direction: 'received', status: 'pending', amount: 250_000_000 },
      { direction: 'received', status: 'cleared', amount: 250_000_000 }
    ),
    250_000_000
  );

  // Reverting a cleared issued check back to bounced restores the cash balance
  assert.equal(
    computeCheckCashBalanceDelta(
      { direction: 'issued', status: 'cleared', amount: 100_000_000 },
      { direction: 'issued', status: 'bounced', amount: 100_000_000 }
    ),
    100_000_000
  );
});

test('computeCheckAccountAdjustments handles moving cleared check between bank accounts accurately', () => {
  const moved = computeCheckAccountAdjustments(
    { direction: 'issued', status: 'cleared', amount: 100_000_000, bankAccountId: 1 },
    { direction: 'issued', status: 'cleared', amount: 120_000_000, bankAccountId: 2 }
  );
  assert.deepEqual(moved.accountDeltas, [
    { bankAccountId: 1, delta: 100_000_000 },
    { bankAccountId: 2, delta: -120_000_000 },
  ]);
  assert.equal(moved.unlinkedDelta, 0);

  const sameAcc = computeCheckAccountAdjustments(
    { direction: 'received', status: 'pending', amount: 80_000_000, bankAccountId: 3 },
    { direction: 'received', status: 'cleared', amount: 80_000_000, bankAccountId: 3 }
  );
  assert.deepEqual(sameAcc.accountDeltas, [{ bankAccountId: 3, delta: 80_000_000 }]);
});

test('validateCheckInput validates Sayad 16-digit rule, dates, and settlement date on cleared status', () => {
  const invalidSayad = validateCheckInput({
    direction: 'issued',
    checkNumber: '458912',
    sayadId: '12345',
    bankName: 'ملت',
    amount: 50_000_000,
    issueDateJalali: '1405/09/01',
    dueDateJalali: '1405/09/20',
    partyName: 'فولاد البرز',
    status: 'pending',
  });
  assert.equal(invalidSayad.valid, false);

  const validCleared = validateCheckInput({
    direction: 'received',
    checkNumber: '990123',
    sayadId: '۱۲۳۴۵۶۷۸۹۰۱۲۳۴۵۶',
    bankName: 'تجارت',
    branch: 'مرکزی',
    amount: 300_000_000,
    issueDateJalali: '۱۴۰۵/۰۹/۰۱',
    dueDateJalali: '۱۴۰۵/۰۹/۱۵',
    settlementDateJalali: '۱۴۰۵/۰۹/۱۶',
    partyName: 'خریدار واحد ۳',
    status: 'cleared',
  });
  assert.equal(validCleared.valid, true);
  assert.equal(validCleared.data?.sayadId, '1234567890123456');
  assert.equal(validCleared.data?.settlementDateJalali, '1405/09/16');
  assert.equal(validCleared.data?.projectId, null);

  const withoutManualBank = validateCheckInput({
    direction: 'issued',
    checkNumber: '77100',
    bankAccountId: 2,
    bankAccountName: 'جاری ملت',
    amount: 120_000_000,
    issueDateJalali: '1405/09/01',
    dueDateJalali: '1405/09/25',
    partyId: 5,
    partyName: 'فولاد البرز',
    status: 'pending',
  });
  assert.equal(withoutManualBank.valid, true);
  assert.equal(withoutManualBank.data?.bankAccountId, 2);
  assert.equal(withoutManualBank.data?.bankName, 'جاری ملت');

  const withoutAnyBank = validateCheckInput({
    direction: 'received',
    checkNumber: '77101',
    amount: 50_000_000,
    issueDateJalali: '1405/09/01',
    dueDateJalali: '1405/09/25',
    partyName: 'خریدار واحد ۲',
    status: 'pending',
  });
  assert.equal(withoutAnyBank.valid, true);
  assert.equal(withoutAnyBank.data?.bankName, '');
});

test('computeInvoiceSummary handles unpaid, partial, paid, overdue, and bounced check payments', () => {
  const checks: TreasuryCheck[] = [
    {
      id: 1,
      userId: 1,
      direction: 'issued',
      checkNumber: '111',
      sayadId: '',
      bankName: 'ملی',
      branch: '',
      bankAccountId: 1,
      bankAccountName: 'جاری ملی',
      amount: 100_000_000,
      issueDateJalali: '1405/09/01',
      dueDateJalali: '1405/09/25',
      settlementDateJalali: '',
      partyId: 1,
      partyName: 'بتن پاسارگاد',
      projectId: null,
      projectName: '',
      categoryName: '',
      status: 'pending',
      transferredTo: '',
      description: '',
    },
    {
      id: 2,
      userId: 1,
      direction: 'issued',
      checkNumber: '222',
      sayadId: '',
      bankName: 'ملی',
      branch: '',
      bankAccountId: 1,
      bankAccountName: 'جاری ملی',
      amount: 50_000_000,
      issueDateJalali: '1405/09/01',
      dueDateJalali: '1405/09/10',
      settlementDateJalali: '',
      partyId: 1,
      partyName: 'بتن پاسارگاد',
      projectId: null,
      projectName: '',
      categoryName: '',
      status: 'bounced',
      transferredTo: '',
      description: '',
    },
  ];
  const checksById = new Map(checks.map((c) => [c.id, c]));

  const baseInvoice: TreasuryInvoice = {
    id: 10,
    userId: 1,
    invoiceNumber: 'INV-10',
    title: 'تأمین بتن آماده',
    supplierId: 1,
    supplierName: 'بتن پاسارگاد',
    totalAmount: 250_000_000,
    issueDateJalali: '1405/09/01',
    dueDateJalali: '1405/09/20',
    projectId: 1,
    projectName: 'برج فردوسی',
    constructionStage: 'فونداسیون و پی',
    description: '',
    images: [],
    payments: [],
  };

  // Unpaid before due date
  const unpaid = computeInvoiceSummary(baseInvoice, checksById, '1405/09/15');
  assert.equal(unpaid.status, 'unpaid');
  assert.equal(unpaid.remainingBalance, 250_000_000);

  // Overdue when past due date with remaining balance
  const overdue = computeInvoiceSummary(baseInvoice, checksById, '1405/09/21');
  assert.equal(overdue.status, 'overdue');
  assert.equal(overdue.isOverdue, true);

  // Partial payment (100M pending check + 50M bounced check ignored + 50M cash) = 150M paid, 100M remaining
  const partialInv: TreasuryInvoice = {
    ...baseInvoice,
    payments: [
      {
        id: 1,
        dateJalali: '1405/09/02',
        amount: 50_000_000,
        method: 'cash',
        checkId: null,
        bankAccountId: 1,
        bankAccountName: 'جاری ملی',
        referenceNumber: '',
        note: 'پیش‌پرداخت',
        deductedFromCash: true,
      },
      {
        id: 2,
        dateJalali: '1405/09/05',
        amount: 100_000_000,
        method: 'check',
        checkId: 1,
        bankAccountId: null,
        bankAccountName: '',
        referenceNumber: '',
        note: 'چک قسط اول',
        deductedFromCash: false,
      },
      {
        id: 3,
        dateJalali: '1405/09/06',
        amount: 50_000_000,
        method: 'check',
        checkId: 2,
        bankAccountId: null,
        bankAccountName: '',
        referenceNumber: '',
        note: 'چک برگشتی',
        deductedFromCash: false,
      },
    ],
  };

  const partial = computeInvoiceSummary(partialInv, checksById, '1405/09/15');
  assert.equal(partial.paidAmount, 150_000_000);
  assert.equal(partial.remainingBalance, 100_000_000);
  assert.equal(partial.progressPercent, 60);
  assert.equal(partial.status, 'partial');
  assert.equal(partial.bouncedOrCanceledPaymentsCount, 1);

  // Fully paid even if due date already passed -> 'paid'
  const paidInv: TreasuryInvoice = {
    ...partialInv,
    payments: [
      ...partialInv.payments,
      {
        id: 4,
        dateJalali: '1405/09/18',
        amount: 100_000_000,
        method: 'bank_transfer',
        checkId: null,
        bankAccountId: 1,
        bankAccountName: 'جاری ملی',
        referenceNumber: 'TR-8891',
        note: 'تسویه نهایی',
        deductedFromCash: true,
      },
    ],
  };
  const paid = computeInvoiceSummary(paidInv, checksById, '1405/09/25');
  assert.equal(paid.status, 'paid');
  assert.equal(paid.remainingBalance, 0);
  assert.equal(paid.progressPercent, 100);
});

test('validateInvoiceInput and validateInvoicePaymentInput validate required fields cleanly', () => {
  assert.equal(
    validateInvoiceInput({
      title: 'قرارداد اسکلت',
      supplierName: 'مهندسی سپهر',
      totalAmount: 500_000_000,
      issueDateJalali: '1405/09/01',
      dueDateJalali: '1405/10/01',
    }).valid,
    true
  );

  assert.equal(
    validateInvoicePaymentInput({
      dateJalali: '1405/09/10',
      amount: 100_000_000,
      method: 'check',
      checkId: null,
    }).valid,
    false
  );

  const validCash = validateInvoicePaymentInput({
    dateJalali: '1405/09/10',
    amount: 75_000_000,
    method: 'bank_transfer',
    referenceNumber: '998877',
    deductedFromCash: true,
  });
  assert.equal(validCash.valid, true);
  assert.equal(validCash.data?.deductedFromCash, true);
});

test('buildUpcomingObligations groups checks & invoice balances into timeframes with 3-day urgent flags and net flow', () => {
  const today = '1405/09/10';
  const checks: TreasuryCheck[] = [
    {
      id: 1,
      userId: 1,
      direction: 'issued',
      checkNumber: '101',
      sayadId: '',
      bankName: 'ملت',
      branch: '',
      bankAccountId: 1,
      bankAccountName: 'جاری ملت',
      amount: 100_000_000,
      issueDateJalali: '1405/08/20',
      dueDateJalali: '1405/09/10', // today (urgent <= 3 days)
      settlementDateJalali: '',
      partyId: 10,
      partyName: 'آهن‌آلات کاوه',
      projectId: null,
      projectName: '',
      categoryName: '',
      status: 'pending',
      transferredTo: '',
      description: '',
    },
    {
      id: 2,
      userId: 1,
      direction: 'received',
      checkNumber: '102',
      sayadId: '',
      bankName: 'سامان',
      branch: '',
      bankAccountId: 2,
      bankAccountName: 'سامان',
      amount: 300_000_000,
      issueDateJalali: '1405/08/25',
      dueDateJalali: '1405/09/13', // +3 days (next7 & urgent <= 3 days)
      settlementDateJalali: '',
      partyId: 11,
      partyName: 'خریدار واحد ۵',
      projectId: 1,
      projectName: 'برج فردوسی',
      categoryName: '',
      status: 'pending',
      transferredTo: '',
      description: '',
    },
    {
      id: 3,
      userId: 1,
      direction: 'issued',
      checkNumber: '103',
      sayadId: '',
      bankName: 'ملی',
      branch: '',
      bankAccountId: 1,
      bankAccountName: 'جاری ملت',
      amount: 80_000_000,
      issueDateJalali: '1405/08/10',
      dueDateJalali: '1405/10/20', // +40 days (later)
      settlementDateJalali: '',
      partyId: 12,
      partyName: 'پیمانکار نما',
      projectId: null,
      projectName: '',
      categoryName: '',
      status: 'pending',
      transferredTo: '',
      description: '',
    },
  ];

  const invoices: TreasuryInvoice[] = [
    {
      id: 20,
      userId: 1,
      invoiceNumber: 'F-20',
      title: 'تاسیسات برقی',
      supplierId: 13,
      supplierName: 'الکترو پارس',
      totalAmount: 150_000_000,
      issueDateJalali: '1405/09/01',
      dueDateJalali: '1405/09/25', // +15 days (next30)
      projectId: 1,
      projectName: 'برج فردوسی',
      constructionStage: 'تأسیسات مکانیکی و برقی',
      description: '',
      images: [],
      payments: [
        {
          id: 1,
          dateJalali: '1405/09/02',
          amount: 50_000_000,
          method: 'cash',
          checkId: null,
          bankAccountId: 1,
          bankAccountName: 'جاری ملت',
          referenceNumber: '',
          note: '',
          deductedFromCash: true,
        },
      ],
    },
    {
      id: 21,
      userId: 1,
      invoiceNumber: 'F-21',
      title: 'حمل نخاله',
      supplierId: 14,
      supplierName: 'پیمانکار حمل',
      totalAmount: 40_000_000,
      issueDateJalali: '1405/08/15',
      dueDateJalali: '1405/09/05', // -5 days (overdue)
      projectId: null,
      projectName: '',
      constructionStage: 'تخریب و گودبرداری',
      description: '',
      images: [],
      payments: [],
    },
  ];

  const timeline = buildUpcomingObligations({ checks, invoices, todayJalali: today });
  assert.equal(timeline.grouped.today.length, 1);
  assert.equal(timeline.grouped.next7.length, 1);
  assert.equal(timeline.grouped.next30.length, 1);
  assert.equal(timeline.grouped.later.length, 1);
  assert.equal(timeline.grouped.overdue.length, 1);
  assert.equal(timeline.urgent3Days.length, 2);

  // Within <= 30 days: inflow 300M, outflow 100M (check) + 100M (F-20 rem) + 40M (F-21 overdue) = 240M
  assert.equal(timeline.next30Inflow, 300_000_000);
  assert.equal(timeline.next30Outflow, 240_000_000);
  assert.equal(timeline.next30NetCashFlow, 60_000_000);

  const trail = buildMoneyTrail({ checks, invoices });
  assert.ok(trail.length >= 4);
  const suppliers = buildSupplierSummaries({ checks, invoices, todayJalali: today });
  const electro = suppliers.find((s) => s.partyName === 'الکترو پارس');
  assert.ok(electro);
  assert.equal(electro.totalInvoiced, 150_000_000);
  assert.equal(electro.totalPaidOnInvoices, 50_000_000);
  assert.equal(electro.totalRemainingOnInvoices, 100_000_000);
});

test('computeCheckAlarmStatus enforces lead time for issued checks and due-date-only alarms for received checks', () => {
  const today = '1405/09/10';
  const baseCheck: TreasuryCheck = {
    id: 1,
    userId: 1,
    direction: 'issued',
    checkNumber: '501',
    sayadId: '',
    bankName: 'ملت',
    branch: '',
    bankAccountId: 1,
    bankAccountName: 'جاری ملت',
    amount: 100_000_000,
    issueDateJalali: '1405/08/01',
    dueDateJalali: '1405/09/24', // +14 days (exact default alarm boundary)
    settlementDateJalali: '',
    partyId: null,
    partyName: 'فولاد',
    projectId: null,
    projectName: '',
    categoryName: '',
    status: 'pending',
    transferredTo: '',
    description: '',
  };

  // Issued check at default 14-day threshold -> alarm, not yet needing balance confirmation
  const issuedBoundary = computeCheckAlarmStatus(baseCheck, today);
  assert.equal(issuedBoundary.alarmDaysBefore, DEFAULT_ISSUED_CHECK_ALARM_DAYS);
  assert.equal(issuedBoundary.state, 'alarm');
  assert.equal(issuedBoundary.isAlarm, true);
  assert.equal(issuedBoundary.needsConfirmation, false);

  // Issued check 15 days out -> upcoming (no alarm)
  const issuedUpcoming = computeCheckAlarmStatus(
    { ...baseCheck, dueDateJalali: '1405/09/25' },
    today
  );
  assert.equal(issuedUpcoming.state, 'upcoming');
  assert.equal(issuedUpcoming.isAlarm, false);

  // Issued check with custom 30-day lead time -> alarm at 25 days out
  const issuedCustom = computeCheckAlarmStatus(
    { ...baseCheck, alarmDaysBefore: 30, dueDateJalali: '1405/10/05' },
    today
  );
  assert.equal(issuedCustom.alarmDaysBefore, 30);
  assert.equal(issuedCustom.state, 'alarm');
  assert.equal(issuedCustom.isAlarm, true);

  // Received check ignores lead time and stays upcoming even 1 day before due
  const receivedTomorrow = computeCheckAlarmStatus(
    {
      ...baseCheck,
      direction: 'received',
      alarmDaysBefore: 14,
      dueDateJalali: '1405/09/11',
    },
    today
  );
  assert.equal(receivedTomorrow.alarmDaysBefore, 0);
  assert.equal(receivedTomorrow.state, 'upcoming');
  assert.equal(receivedTomorrow.isAlarm, false);
  assert.equal(receivedTomorrow.needsConfirmation, false);

  // Received check on due date -> due + alarm + needsConfirmation
  const receivedDue = computeCheckAlarmStatus(
    { ...baseCheck, direction: 'received', dueDateJalali: today },
    today
  );
  assert.equal(receivedDue.state, 'due');
  assert.equal(receivedDue.isAlarm, true);
  assert.equal(receivedDue.needsConfirmation, true);

  // Received check overdue -> overdue + needsConfirmation
  const receivedOverdue = computeCheckAlarmStatus(
    { ...baseCheck, direction: 'received', dueDateJalali: '1405/09/07' },
    today
  );
  assert.equal(receivedOverdue.state, 'overdue');
  assert.equal(receivedOverdue.isAlarm, true);
  assert.equal(receivedOverdue.needsConfirmation, true);

  // Cleared or canceled check -> no alarm
  const clearedCheck = computeCheckAlarmStatus(
    { ...baseCheck, status: 'cleared', dueDateJalali: '1405/09/01' },
    today
  );
  assert.equal(clearedCheck.state, 'none');
  assert.equal(clearedCheck.isAlarm, false);
  assert.equal(clearedCheck.needsConfirmation, false);
});

test('validateCheckInput validates alarmDaysBefore and linked sale step metadata', () => {
  const issuedDefault = validateCheckInput({
    direction: 'issued',
    checkNumber: '9001',
    amount: 50_000_000,
    issueDateJalali: '1405/09/01',
    dueDateJalali: '1405/10/01',
    partyName: 'پیمانکار',
    status: 'pending',
  });
  assert.equal(issuedDefault.valid, true);
  assert.equal(issuedDefault.data?.alarmDaysBefore, DEFAULT_ISSUED_CHECK_ALARM_DAYS);
  assert.equal(issuedDefault.data?.sourceType, 'manual');

  const issuedInvalidLead = validateCheckInput({
    direction: 'issued',
    checkNumber: '9002',
    amount: 50_000_000,
    issueDateJalali: '1405/09/01',
    dueDateJalali: '1405/10/01',
    partyName: 'پیمانکار',
    status: 'pending',
    alarmDaysBefore: 400,
  });
  assert.equal(issuedInvalidLead.valid, false);

  const linkedReceived = validateCheckInput({
    direction: 'received',
    checkNumber: 'S-12-2',
    amount: 200_000_000,
    issueDateJalali: '1405/09/01',
    dueDateJalali: '1405/10/01',
    partyName: 'خریدار',
    status: 'pending',
    alarmDaysBefore: 20,
    linkedOrderId: 12,
    linkedStepId: 2,
    sourceType: 'project_sale_step',
  });
  assert.equal(linkedReceived.valid, true);
  assert.equal(linkedReceived.data?.alarmDaysBefore, 0);
  assert.equal(linkedReceived.data?.linkedOrderId, 12);
  assert.equal(linkedReceived.data?.linkedStepId, 2);
  assert.equal(linkedReceived.data?.sourceType, 'project_sale_step');
});

test('findRemovedLinkedCheckIds identifies checks to delete on contract delete, cancel, or edit', () => {
  // Delete or cancel contract -> keep none -> delete all unique positive IDs
  assert.deepEqual(findRemovedLinkedCheckIds([10, 11, 10, 0, -1], []), [10, 11]);

  // Edit removes check #11 and switches check #12 to bank transfer -> keep only #10
  assert.deepEqual(findRemovedLinkedCheckIds([10, 11, 12], [10]), [11, 12]);

  // All checks retained -> nothing removed
  assert.deepEqual(findRemovedLinkedCheckIds([10, 12], [10, 12, 99]), []);
});


