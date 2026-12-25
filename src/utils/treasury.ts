import type {
  CheckDirection,
  CheckStatus,
  ComputedInvoiceSummary,
  ExpenseImageAttachment,
  InvoiceStatus,
  MoneyTrailEntry,
  ObligationTimeframe,
  PaymentMethod,
  SupplierLedgerSummary,
  TreasuryCheck,
  TreasuryInvoice,
  UpcomingObligation,
} from '../types/app';
import { sanitizeImageAttachments } from './detailedExpense';
import {
  compareJalaliDates,
  diffJalaliDays,
  getTodayJalali,
  normalizeDigits,
  parseJalaliDate,
} from './jalali';

export const CHECK_DIRECTION_OPTIONS: Array<{
  value: CheckDirection;
  label: string;
  shortLabel: string;
}> = [
  { value: 'issued', label: 'چک صادره (پرداختی به دیگران)', shortLabel: 'صادره' },
  { value: 'received', label: 'چک دریافتی (از خریداران / کارفرما)', shortLabel: 'دریافتی' },
];

export const CHECK_STATUS_OPTIONS: Array<{
  value: CheckStatus;
  label: string;
}> = [
  { value: 'pending', label: 'در انتظار وصول' },
  { value: 'cleared', label: 'پاس شده / وصول شده' },
  { value: 'bounced', label: 'برگشت خورده' },
  { value: 'transferred', label: 'خرج‌شده / انتقال به غیر' },
  { value: 'canceled', label: 'باطل شده' },
];

export const INVOICE_STATUS_OPTIONS: Array<{
  value: InvoiceStatus;
  label: string;
}> = [
  { value: 'unpaid', label: 'پرداخت‌نشده' },
  { value: 'partial', label: 'پرداخت جزئی' },
  { value: 'overdue', label: 'سررسید گذشته' },
  { value: 'paid', label: 'تسویه کامل' },
];

export const PAYMENT_METHOD_OPTIONS: Array<{
  value: PaymentMethod;
  label: string;
}> = [
  { value: 'bank_transfer', label: 'حواله بانکی / کارت به کارت' },
  { value: 'cash', label: 'پرداخت نقدی' },
  { value: 'check', label: 'پرداخت از طریق چک ثبت‌شده' },
];

export const CONSTRUCTION_STAGE_OPTIONS: string[] = [
  'تخریب و گودبرداری',
  'فونداسیون و پی',
  'سازه و اسکلت',
  'سفت‌کاری و دیوارچینی',
  'تأسیسات مکانیکی و برقی',
  'نازک‌کاری و نما',
  'زمین و مجوزها',
  'اداری و فروش',
  'عمومی / متفرقه',
];

export function isCheckDirection(value: unknown): value is CheckDirection {
  return value === 'issued' || value === 'received';
}

export function isCheckStatus(value: unknown): value is CheckStatus {
  return (
    value === 'pending' ||
    value === 'cleared' ||
    value === 'bounced' ||
    value === 'transferred' ||
    value === 'canceled'
  );
}

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return value === 'cash' || value === 'bank_transfer' || value === 'check';
}

export function getCheckDirectionLabel(direction: CheckDirection): string {
  return direction === 'issued' ? 'صادره' : 'دریافتی';
}

export function getCheckStatusLabel(status: CheckStatus): string {
  switch (status) {
    case 'pending':
      return 'در انتظار وصول';
    case 'cleared':
      return 'پاس شده / وصول شده';
    case 'bounced':
      return 'برگشت خورده';
    case 'transferred':
      return 'خرج‌شده / انتقال به غیر';
    case 'canceled':
      return 'باطل شده';
  }
}

export function getInvoiceStatusLabel(status: InvoiceStatus): string {
  switch (status) {
    case 'unpaid':
      return 'پرداخت‌نشده';
    case 'partial':
      return 'پرداخت جزئی';
    case 'paid':
      return 'تسویه کامل';
    case 'overdue':
      return 'سررسید گذشته';
  }
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'cash':
      return 'نقدی';
    case 'bank_transfer':
      return 'حواله بانکی';
    case 'check':
      return 'چک';
  }
}

/**
 * Signed liquid cash contribution of a single check:
 * - Only cleared checks affect liquid cash balance:
 *   received & cleared -> +amount
 *   issued & cleared   -> -amount
 * - Any other status contributes 0.
 */
export function getCheckCashContribution(
  direction: CheckDirection,
  status: CheckStatus,
  amount: number
): number {
  if (status !== 'cleared' || !Number.isFinite(amount) || amount <= 0) {
    return 0;
  }
  return direction === 'received' ? amount : -amount;
}

/**
 * Computes exact cashBalance delta when a check is created, edited, changes status, or deleted.
 */
export function computeCheckCashBalanceDelta(
  previous: { direction: CheckDirection; status: CheckStatus; amount: number } | null,
  next: { direction: CheckDirection; status: CheckStatus; amount: number } | null
): number {
  const prevContrib = previous
    ? getCheckCashContribution(previous.direction, previous.status, previous.amount)
    : 0;
  const nextContrib = next
    ? getCheckCashContribution(next.direction, next.status, next.amount)
    : 0;
  return nextContrib - prevContrib;
}

export interface CheckBalanceSnapshot {
  direction: CheckDirection;
  status: CheckStatus;
  amount: number;
  bankAccountId?: number | null;
}

export function computeCheckAccountAdjustments(
  previous: CheckBalanceSnapshot | null,
  next: CheckBalanceSnapshot | null
): {
  accountDeltas: Array<{ bankAccountId: number; delta: number }>;
  unlinkedDelta: number;
} {
  const accountMap = new Map<number, number>();
  let unlinkedDelta = 0;

  if (previous) {
    const prevContrib = getCheckCashContribution(
      previous.direction,
      previous.status,
      previous.amount
    );
    if (prevContrib !== 0) {
      if (typeof previous.bankAccountId === 'number' && previous.bankAccountId > 0) {
        accountMap.set(
          previous.bankAccountId,
          (accountMap.get(previous.bankAccountId) ?? 0) - prevContrib
        );
      } else {
        unlinkedDelta -= prevContrib;
      }
    }
  }

  if (next) {
    const nextContrib = getCheckCashContribution(
      next.direction,
      next.status,
      next.amount
    );
    if (nextContrib !== 0) {
      if (typeof next.bankAccountId === 'number' && next.bankAccountId > 0) {
        accountMap.set(
          next.bankAccountId,
          (accountMap.get(next.bankAccountId) ?? 0) + nextContrib
        );
      } else {
        unlinkedDelta += nextContrib;
      }
    }
  }

  const accountDeltas = Array.from(accountMap.entries())
    .map(([bankAccountId, delta]) => ({
      bankAccountId,
      delta: Math.round(delta * 100) / 100,
    }))
    .filter((entry) => entry.delta !== 0);

  return {
    accountDeltas,
    unlinkedDelta: Math.round(unlinkedDelta * 100) / 100,
  };
}

function parseOptionalPositiveId(
  raw: unknown,
  errorLabel: string
): { valid: boolean; value: number | null; error?: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { valid: true, value: null };
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { valid: false, value: null, error: errorLabel };
  }
  return { valid: true, value: parsed };
}

export const DEFAULT_ISSUED_CHECK_ALARM_DAYS = 14;

export type CheckAlarmState = 'none' | 'upcoming' | 'alarm' | 'due' | 'overdue';

export interface CheckAlarmStatus {
  state: CheckAlarmState;
  isAlarm: boolean;
  needsConfirmation: boolean;
  daysRemaining: number | null;
  alarmDaysBefore: number;
  label: string;
}

export function resolveCheckAlarmDaysBefore(
  direction: CheckDirection,
  raw: unknown
): number {
  if (direction === 'received') return 0;
  if (raw === null || raw === undefined || raw === '') {
    return DEFAULT_ISSUED_CHECK_ALARM_DAYS;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_ISSUED_CHECK_ALARM_DAYS;
  return Math.max(0, Math.min(365, Math.round(num)));
}

/**
 * Pure alarm evaluator for Treasury checks:
 * - Only pending checks trigger alarms.
 * - Issued (outgoing / پرداختی) checks alarm `alarmDaysBefore` days before due date (default 14 days / 2 weeks), on due date, and when overdue.
 * - Received (incoming / دریافتی) checks ONLY alarm on due date or overdue.
 * - `needsConfirmation` becomes true when due date has arrived or passed (daysRemaining <= 0), signaling Island Chat confirmation to update total balance.
 */
export function computeCheckAlarmStatus(
  check: Pick<TreasuryCheck, 'direction' | 'status' | 'dueDateJalali' | 'alarmDaysBefore'>,
  todayJalali: string = getTodayJalali()
): CheckAlarmStatus {
  const alarmDaysBefore = resolveCheckAlarmDaysBefore(
    check.direction,
    check.alarmDaysBefore
  );

  if (check.status !== 'pending') {
    return {
      state: 'none',
      isAlarm: false,
      needsConfirmation: false,
      daysRemaining: null,
      alarmDaysBefore,
      label: '',
    };
  }

  const daysRemaining = diffJalaliDays(todayJalali, check.dueDateJalali);
  if (daysRemaining === null) {
    return {
      state: 'none',
      isAlarm: false,
      needsConfirmation: false,
      daysRemaining: null,
      alarmDaysBefore,
      label: '',
    };
  }

  if (daysRemaining < 0) {
    const overdueDays = Math.abs(daysRemaining);
    return {
      state: 'overdue',
      isAlarm: true,
      needsConfirmation: true,
      daysRemaining,
      alarmDaysBefore,
      label: `سررسید گذشته (${overdueDays.toLocaleString('fa-IR')} روز)`,
    };
  }

  if (daysRemaining === 0) {
    return {
      state: 'due',
      isAlarm: true,
      needsConfirmation: true,
      daysRemaining: 0,
      alarmDaysBefore,
      label: 'سررسید امروز (نیازمند تأیید موجودی)',
    };
  }

  if (check.direction === 'issued' && daysRemaining <= alarmDaysBefore) {
    return {
      state: 'alarm',
      isAlarm: true,
      needsConfirmation: false,
      daysRemaining,
      alarmDaysBefore,
      label: `هشدار سررسید (${daysRemaining.toLocaleString('fa-IR')} روز مانده)`,
    };
  }

  return {
    state: 'upcoming',
    isAlarm: false,
    needsConfirmation: false,
    daysRemaining,
    alarmDaysBefore,
    label: `${daysRemaining.toLocaleString('fa-IR')} روز مانده`,
  };
}

export interface ValidatedCheckInput {
  direction: CheckDirection;
  checkNumber: string;
  sayadId: string;
  bankName: string;
  branch: string;
  bankAccountId: number | null;
  bankAccountName: string;
  amount: number;
  issueDateJalali: string;
  dueDateJalali: string;
  settlementDateJalali: string;
  partyId: number | null;
  partyName: string;
  projectId: number | null;
  categoryName: string;
  status: CheckStatus;
  transferredTo: string;
  description: string;
  alarmDaysBefore: number;
  linkedOrderId: number | null;
  linkedStepId: number | null;
  sourceType: 'manual' | 'project_sale_step';
}

export function validateCheckInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: ValidatedCheckInput;
  error?: string;
} {
  if (!isCheckDirection(raw.direction)) {
    return {
      valid: false,
      error: 'نوع چک باید «صادره» یا «دریافتی» باشد.',
    };
  }

  const checkNumber = normalizeDigits(
    typeof raw.checkNumber === 'string' ? raw.checkNumber.trim() : ''
  );
  if (!checkNumber) {
    return { valid: false, error: 'شماره چک الزامی است.' };
  }

  const sayadId = normalizeDigits(
    typeof raw.sayadId === 'string' ? raw.sayadId.replace(/\s|-/g, '').trim() : ''
  );
  if (sayadId && !/^\d{16}$/.test(sayadId)) {
    return {
      valid: false,
      error: 'شناسه صیادی (در صورت وارد کردن) باید دقیقاً ۱۶ رقم باشد.',
    };
  }

  const bankAccountNameRaw =
    typeof raw.bankAccountName === 'string' ? raw.bankAccountName.trim() : '';
  const bankName =
    (typeof raw.bankName === 'string' ? raw.bankName.trim() : '') ||
    bankAccountNameRaw;

  const branch = typeof raw.branch === 'string' ? raw.branch.trim().slice(0, 120) : '';

  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      valid: false,
      error: 'مبلغ چک باید عددی معتبر و بزرگ‌تر از صفر باشد.',
    };
  }

  const issueCheck = parseJalaliDate(
    typeof raw.issueDateJalali === 'string' ? raw.issueDateJalali : ''
  );
  if (!issueCheck.valid || !issueCheck.normalized) {
    return {
      valid: false,
      error: `تاریخ صدور چک نامعتبر است: ${issueCheck.error ?? ''}`,
    };
  }

  const dueCheck = parseJalaliDate(
    typeof raw.dueDateJalali === 'string' ? raw.dueDateJalali : ''
  );
  if (!dueCheck.valid || !dueCheck.normalized) {
    return {
      valid: false,
      error: `تاریخ سررسید چک نامعتبر است: ${dueCheck.error ?? ''}`,
    };
  }

  const status: CheckStatus = isCheckStatus(raw.status) ? raw.status : 'pending';

  let settlementDateJalali = '';
  if (status === 'cleared') {
    const rawSettlement =
      typeof raw.settlementDateJalali === 'string' && raw.settlementDateJalali.trim()
        ? raw.settlementDateJalali
        : getTodayJalali();
    const settlementCheck = parseJalaliDate(rawSettlement);
    if (!settlementCheck.valid || !settlementCheck.normalized) {
      return {
        valid: false,
        error: `تاریخ وصول چک نامعتبر است: ${settlementCheck.error ?? ''}`,
      };
    }
    settlementDateJalali = settlementCheck.normalized;
  }

  const partyIdCheck = parseOptionalPositiveId(
    raw.partyId,
    'طرف‌حساب انتخاب‌شده نامعتبر است.'
  );
  if (!partyIdCheck.valid) {
    return { valid: false, error: partyIdCheck.error };
  }

  const partyName = typeof raw.partyName === 'string' ? raw.partyName.trim() : '';
  if (!partyIdCheck.value && !partyName) {
    return {
      valid: false,
      error:
        raw.direction === 'issued'
          ? 'انتخاب ذینفع (در وجه) الزامی است.'
          : 'انتخاب صادرکننده (از طرف) الزامی است.',
    };
  }

  const bankAccountCheck = parseOptionalPositiveId(
    raw.bankAccountId,
    'حساب بانکی انتخاب‌شده نامعتبر است.'
  );
  if (!bankAccountCheck.valid) {
    return { valid: false, error: bankAccountCheck.error };
  }
  const bankAccountName =
    typeof raw.bankAccountName === 'string'
      ? raw.bankAccountName.trim().slice(0, 140)
      : '';

  const projectIdCheck = parseOptionalPositiveId(
    raw.projectId,
    'پروژهٔ انتخاب‌شده نامعتبر است.'
  );
  if (!projectIdCheck.valid) {
    return { valid: false, error: projectIdCheck.error };
  }

  const categoryName =
    typeof raw.categoryName === 'string' ? raw.categoryName.trim().slice(0, 100) : '';
  const transferredTo =
    status === 'transferred' && typeof raw.transferredTo === 'string'
      ? raw.transferredTo.trim().slice(0, 160)
      : '';
  const description =
    typeof raw.description === 'string' ? raw.description.trim().slice(0, 1000) : '';

  let alarmDaysBefore = resolveCheckAlarmDaysBefore(raw.direction, raw.alarmDaysBefore);
  if (
    raw.direction === 'issued' &&
    raw.alarmDaysBefore !== undefined &&
    raw.alarmDaysBefore !== null &&
    raw.alarmDaysBefore !== ''
  ) {
    const parsedAlarm = Number(raw.alarmDaysBefore);
    if (!Number.isFinite(parsedAlarm) || parsedAlarm < 0 || parsedAlarm > 365) {
      return {
        valid: false,
        error: 'بازه هشدار چک خروجی باید بین ۰ تا ۳۶۵ روز باشد.',
      };
    }
    alarmDaysBefore = Math.round(parsedAlarm);
  }

  const linkedOrderIdCheck = parseOptionalPositiveId(
    raw.linkedOrderId,
    'شناسه قرارداد متصل نامعتبر است.'
  );
  if (!linkedOrderIdCheck.valid) {
    return { valid: false, error: linkedOrderIdCheck.error };
  }
  const linkedStepIdCheck = parseOptionalPositiveId(
    raw.linkedStepId,
    'شناسه مرحله پرداخت متصل نامعتبر است.'
  );
  if (!linkedStepIdCheck.valid) {
    return { valid: false, error: linkedStepIdCheck.error };
  }
  const sourceType: 'manual' | 'project_sale_step' =
    raw.sourceType === 'project_sale_step' ? 'project_sale_step' : 'manual';

  return {
    valid: true,
    data: {
      direction: raw.direction,
      checkNumber: checkNumber.slice(0, 80),
      sayadId,
      bankName: bankName.slice(0, 100),
      branch,
      bankAccountId: bankAccountCheck.value,
      bankAccountName,
      amount: Math.round(amount * 100) / 100,
      issueDateJalali: issueCheck.normalized,
      dueDateJalali: dueCheck.normalized,
      settlementDateJalali,
      partyId: partyIdCheck.value,
      partyName: partyName.slice(0, 160),
      projectId: projectIdCheck.value,
      categoryName,
      status,
      transferredTo,
      description,
      alarmDaysBefore,
      linkedOrderId: linkedOrderIdCheck.value,
      linkedStepId: linkedStepIdCheck.value,
      sourceType,
    },
  };
}

export interface ValidatedInvoiceInput {
  invoiceNumber: string;
  title: string;
  supplierId: number | null;
  supplierName: string;
  totalAmount: number;
  issueDateJalali: string;
  dueDateJalali: string;
  projectId: number | null;
  constructionStage: string;
  description: string;
  images: ExpenseImageAttachment[];
}

export function validateInvoiceInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: ValidatedInvoiceInput;
  error?: string;
} {
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) {
    return { valid: false, error: 'عنوان فاکتور یا قرارداد الزامی است.' };
  }

  const supplierIdCheck = parseOptionalPositiveId(
    raw.supplierId,
    'تأمین‌کننده یا طرف‌حساب انتخاب‌شده نامعتبر است.'
  );
  if (!supplierIdCheck.valid) {
    return { valid: false, error: supplierIdCheck.error };
  }

  const supplierName =
    typeof raw.supplierName === 'string' ? raw.supplierName.trim() : '';
  if (!supplierIdCheck.value && !supplierName) {
    return { valid: false, error: 'انتخاب تأمین‌کننده یا پیمانکار الزامی است.' };
  }

  const totalAmount = Number(raw.totalAmount);
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    return {
      valid: false,
      error: 'مبلغ کل فاکتور یا قرارداد باید عددی بزرگ‌تر از صفر باشد.',
    };
  }

  const issueCheck = parseJalaliDate(
    typeof raw.issueDateJalali === 'string' ? raw.issueDateJalali : ''
  );
  if (!issueCheck.valid || !issueCheck.normalized) {
    return {
      valid: false,
      error: `تاریخ صدور فاکتور نامعتبر است: ${issueCheck.error ?? ''}`,
    };
  }

  const dueCheck = parseJalaliDate(
    typeof raw.dueDateJalali === 'string' ? raw.dueDateJalali : ''
  );
  if (!dueCheck.valid || !dueCheck.normalized) {
    return {
      valid: false,
      error: `تاریخ سررسید تسویه نامعتبر است: ${dueCheck.error ?? ''}`,
    };
  }

  const projectIdCheck = parseOptionalPositiveId(
    raw.projectId,
    'پروژهٔ انتخاب‌شده نامعتبر است.'
  );
  if (!projectIdCheck.valid) {
    return { valid: false, error: projectIdCheck.error };
  }

  const invoiceNumber = normalizeDigits(
    typeof raw.invoiceNumber === 'string' ? raw.invoiceNumber.trim().slice(0, 80) : ''
  );
  const constructionStage =
    typeof raw.constructionStage === 'string'
      ? raw.constructionStage.trim().slice(0, 120)
      : '';
  const description =
    typeof raw.description === 'string' ? raw.description.trim().slice(0, 2000) : '';
  const images = sanitizeImageAttachments(raw.images);

  return {
    valid: true,
    data: {
      invoiceNumber,
      title: title.slice(0, 200),
      supplierId: supplierIdCheck.value,
      supplierName: supplierName.slice(0, 160),
      totalAmount: Math.round(totalAmount * 100) / 100,
      issueDateJalali: issueCheck.normalized,
      dueDateJalali: dueCheck.normalized,
      projectId: projectIdCheck.value,
      constructionStage,
      description,
      images,
    },
  };
}

export interface ValidatedInvoicePaymentInput {
  dateJalali: string;
  amount: number;
  method: PaymentMethod;
  checkId: number | null;
  bankAccountId: number | null;
  bankAccountName: string;
  referenceNumber: string;
  note: string;
  deductedFromCash: boolean;
}

export function validateInvoicePaymentInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: ValidatedInvoicePaymentInput;
  error?: string;
} {
  const dateCheck = parseJalaliDate(
    typeof raw.dateJalali === 'string' ? raw.dateJalali : ''
  );
  if (!dateCheck.valid || !dateCheck.normalized) {
    return {
      valid: false,
      error: `تاریخ پرداخت نامعتبر است: ${dateCheck.error ?? ''}`,
    };
  }

  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      valid: false,
      error: 'مبلغ پرداخت باید عددی مثبت و بزرگ‌تر از صفر باشد.',
    };
  }

  if (!isPaymentMethod(raw.method)) {
    return {
      valid: false,
      error: 'روش پرداخت باید نقدی، حواله بانکی یا چک باشد.',
    };
  }

  let checkId: number | null = null;
  if (raw.method === 'check') {
    const parsedCheckId = Number(raw.checkId);
    if (!Number.isInteger(parsedCheckId) || parsedCheckId <= 0) {
      return {
        valid: false,
        error: 'برای پرداخت از طریق چک، انتخاب چک ثبت‌شده الزامی است.',
      };
    }
    checkId = parsedCheckId;
  }

  let bankAccountId: number | null = null;
  if (raw.method !== 'check') {
    const bankCheck = parseOptionalPositiveId(
      raw.bankAccountId,
      'حساب بانکی انتخاب‌شده نامعتبر است.'
    );
    if (!bankCheck.valid) {
      return { valid: false, error: bankCheck.error };
    }
    bankAccountId = bankCheck.value;
  }
  const bankAccountName =
    raw.method !== 'check' && typeof raw.bankAccountName === 'string'
      ? raw.bankAccountName.trim().slice(0, 140)
      : '';

  const referenceNumber = normalizeDigits(
    typeof raw.referenceNumber === 'string' ? raw.referenceNumber.trim().slice(0, 100) : ''
  );
  const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 400) : '';
  // Cash/bank transfer can deduct from selected bank account (or builder balance); check payments update balance only when the check clears
  const deductedFromCash =
    raw.method === 'check' ? false : Boolean(raw.deductedFromCash);

  return {
    valid: true,
    data: {
      dateJalali: dateCheck.normalized,
      amount: Math.round(amount * 100) / 100,
      method: raw.method,
      checkId,
      bankAccountId,
      bankAccountName,
      referenceNumber,
      note,
      deductedFromCash,
    },
  };
}

/**
 * Computes Paid to Date, Remaining Balance, Progress %, and Dynamic Status for an invoice.
 * If a payment is linked to a check whose status is 'bounced' or 'canceled',
 * that payment is excluded from paidAmount so the balance automatically re-opens.
 */
export function computeInvoiceSummary(
  invoice: Pick<TreasuryInvoice, 'totalAmount' | 'dueDateJalali' | 'payments'>,
  checksById: Map<number, TreasuryCheck>,
  todayJalali: string = getTodayJalali()
): ComputedInvoiceSummary {
  let paidAmount = 0;
  let activePaymentsCount = 0;
  let bouncedOrCanceledPaymentsCount = 0;

  for (const payment of invoice.payments ?? []) {
    if (!Number.isFinite(payment.amount) || payment.amount <= 0) continue;

    if (payment.method === 'check' && typeof payment.checkId === 'number') {
      const linkedCheck = checksById.get(payment.checkId);
      if (
        linkedCheck &&
        (linkedCheck.status === 'bounced' || linkedCheck.status === 'canceled')
      ) {
        bouncedOrCanceledPaymentsCount += 1;
        continue;
      }
    }

    paidAmount += payment.amount;
    activePaymentsCount += 1;
  }

  paidAmount = Math.round(paidAmount * 100) / 100;
  const totalAmount = Math.max(0, invoice.totalAmount);
  const remainingBalance = Math.max(
    0,
    Math.round((totalAmount - paidAmount) * 100) / 100
  );
  const progressPercent =
    totalAmount > 0 ? Math.min(100, (paidAmount / totalAmount) * 100) : 0;

  const daysDiff = diffJalaliDays(todayJalali, invoice.dueDateJalali);
  const isOverdue = remainingBalance > 0 && daysDiff !== null && daysDiff < 0;

  let status: InvoiceStatus;
  if (remainingBalance <= 0) {
    status = 'paid';
  } else if (isOverdue) {
    status = 'overdue';
  } else if (paidAmount > 0) {
    status = 'partial';
  } else {
    status = 'unpaid';
  }

  return {
    paidAmount,
    remainingBalance,
    progressPercent,
    status,
    isOverdue,
    activePaymentsCount,
    bouncedOrCanceledPaymentsCount,
  };
}

export function classifyDueTimeframe(daysUntilDue: number): ObligationTimeframe {
  if (daysUntilDue < 0) return 'overdue';
  if (daysUntilDue === 0) return 'today';
  if (daysUntilDue <= 7) return 'next7';
  if (daysUntilDue <= 30) return 'next30';
  return 'later';
}

export function getTimeframeLabel(tf: ObligationTimeframe): string {
  switch (tf) {
    case 'overdue':
      return 'سررسید گذشته (فوری)';
    case 'today':
      return 'سررسید امروز';
    case 'next7':
      return '۷ روز آینده';
    case 'next30':
      return '۳۰ روز آینده';
    case 'later':
      return 'بعد از ۳۰ روز';
  }
}

export function buildUpcomingObligations(params: {
  checks: TreasuryCheck[];
  invoices: TreasuryInvoice[];
  todayJalali?: string;
}): {
  obligations: UpcomingObligation[];
  urgent3Days: UpcomingObligation[];
  overdueItems: UpcomingObligation[];
  grouped: Record<ObligationTimeframe, UpcomingObligation[]>;
  next30NetCashFlow: number;
  next30Outflow: number;
  next30Inflow: number;
} {
  const today = params.todayJalali ?? getTodayJalali();
  const checksById = new Map(params.checks.map((c) => [c.id, c]));
  const obligations: UpcomingObligation[] = [];

  for (const chk of params.checks) {
    if (chk.status !== 'pending') continue;
    const days = diffJalaliDays(today, chk.dueDateJalali);
    if (days === null) continue;
    const timeframe = classifyDueTimeframe(days);
    obligations.push({
      uid: `check-${chk.id}`,
      kind: 'check',
      direction: chk.direction === 'received' ? 'inflow' : 'outflow',
      title: `چک ${getCheckDirectionLabel(chk.direction)} #${chk.checkNumber}`,
      subtitle: [chk.bankName, chk.sayadId ? `صیادی: ${chk.sayadId}` : '']
        .filter(Boolean)
        .join(' · '),
      partyName: chk.partyName,
      projectId: chk.projectId,
      projectName: chk.projectName || 'عمومی (کل سازنده)',
      dueDateJalali: chk.dueDateJalali,
      daysUntilDue: days,
      timeframe,
      isUrgent3Days: days >= 0 && days <= 3,
      amount: chk.amount,
      checkId: chk.id,
    });
  }

  for (const inv of params.invoices) {
    const summary = computeInvoiceSummary(inv, checksById, today);
    if (summary.remainingBalance <= 0) continue;
    const days = diffJalaliDays(today, inv.dueDateJalali);
    if (days === null) continue;
    const timeframe = classifyDueTimeframe(days);
    obligations.push({
      uid: `invoice-${inv.id}`,
      kind: 'invoice',
      direction: 'outflow',
      title: inv.title,
      subtitle: [
        inv.invoiceNumber ? `شماره ${inv.invoiceNumber}` : 'فاکتور / قرارداد',
        inv.constructionStage || '',
        summary.paidAmount > 0
          ? `${Math.round(summary.progressPercent)}٪ پرداخت شده`
          : 'پرداخت‌نشده',
      ]
        .filter(Boolean)
        .join(' · '),
      partyName: inv.supplierName,
      projectId: inv.projectId,
      projectName: inv.projectName || 'عمومی (کل سازنده)',
      dueDateJalali: inv.dueDateJalali,
      daysUntilDue: days,
      timeframe,
      isUrgent3Days: days >= 0 && days <= 3,
      amount: summary.remainingBalance,
      invoiceId: inv.id,
    });
  }

  obligations.sort(
    (a, b) =>
      a.daysUntilDue - b.daysUntilDue ||
      compareJalaliDates(a.dueDateJalali, b.dueDateJalali) ||
      b.amount - a.amount
  );

  const grouped: Record<ObligationTimeframe, UpcomingObligation[]> = {
    overdue: [],
    today: [],
    next7: [],
    next30: [],
    later: [],
  };

  let next30Outflow = 0;
  let next30Inflow = 0;

  for (const item of obligations) {
    grouped[item.timeframe].push(item);
    if (item.daysUntilDue <= 30) {
      if (item.direction === 'inflow') {
        next30Inflow += item.amount;
      } else {
        next30Outflow += item.amount;
      }
    }
  }

  const urgent3Days = obligations.filter((o) => o.isUrgent3Days);
  const overdueItems = grouped.overdue;

  return {
    obligations,
    urgent3Days,
    overdueItems,
    grouped,
    next30NetCashFlow: next30Inflow - next30Outflow,
    next30Outflow,
    next30Inflow,
  };
}

export function buildMoneyTrail(params: {
  checks: TreasuryCheck[];
  invoices: TreasuryInvoice[];
}): MoneyTrailEntry[] {
  const checksById = new Map(params.checks.map((c) => [c.id, c]));
  const linkedCheckIds = new Set<number>();
  const entries: MoneyTrailEntry[] = [];

  for (const inv of params.invoices) {
    for (const p of inv.payments ?? []) {
      const linkedCheck =
        p.method === 'check' && typeof p.checkId === 'number'
          ? checksById.get(p.checkId)
          : undefined;
      if (linkedCheck) {
        linkedCheckIds.add(linkedCheck.id);
      }

      entries.push({
        uid: `pay-${inv.id}-${p.id}`,
        dateJalali: p.dateJalali,
        partyId: inv.supplierId ?? null,
        partyName: inv.supplierName,
        projectId: inv.projectId,
        projectName: inv.projectName || 'عمومی (کل سازنده)',
        sourceType: 'invoice_payment',
        direction: 'outflow',
        amount: p.amount,
        method: p.method,
        methodLabel: linkedCheck
          ? `چک #${linkedCheck.checkNumber} (${getCheckStatusLabel(linkedCheck.status)})`
          : getPaymentMethodLabel(p.method),
        bankAccountId: p.bankAccountId ?? linkedCheck?.bankAccountId ?? null,
        bankAccountName: p.bankAccountName || linkedCheck?.bankAccountName || '',
        invoiceId: inv.id,
        invoiceTitle: inv.title,
        checkId: linkedCheck?.id,
        checkNumber: linkedCheck?.checkNumber,
        sayadId: linkedCheck?.sayadId,
        checkStatus: linkedCheck?.status,
        referenceNumber: p.referenceNumber || linkedCheck?.sayadId || '',
        note: p.note || '',
      });
    }
  }

  for (const chk of params.checks) {
    if (linkedCheckIds.has(chk.id)) continue;
    entries.push({
      uid: `chk-${chk.id}`,
      dateJalali:
        chk.status === 'cleared' && chk.settlementDateJalali
          ? chk.settlementDateJalali
          : chk.issueDateJalali,
      partyId: chk.partyId ?? null,
      partyName: chk.partyName,
      projectId: chk.projectId,
      projectName: chk.projectName || 'عمومی (کل سازنده)',
      sourceType: 'standalone_check',
      direction: chk.direction === 'received' ? 'inflow' : 'outflow',
      amount: chk.amount,
      method: 'check',
      methodLabel: `چک ${getCheckDirectionLabel(chk.direction)} #${chk.checkNumber} (${getCheckStatusLabel(chk.status)})`,
      bankAccountId: chk.bankAccountId ?? null,
      bankAccountName: chk.bankAccountName || '',
      checkId: chk.id,
      checkNumber: chk.checkNumber,
      sayadId: chk.sayadId,
      checkStatus: chk.status,
      referenceNumber: chk.sayadId || chk.checkNumber,
      note:
        chk.transferredTo
          ? `انتقال به: ${chk.transferredTo}${chk.description ? ` — ${chk.description}` : ''}`
          : chk.description || '',
    });
  }

  entries.sort((a, b) => compareJalaliDates(b.dateJalali, a.dateJalali));
  return entries;
}

export function buildSupplierSummaries(params: {
  checks: TreasuryCheck[];
  invoices: TreasuryInvoice[];
  todayJalali?: string;
}): SupplierLedgerSummary[] {
  const today = params.todayJalali ?? getTodayJalali();
  const checksById = new Map(params.checks.map((c) => [c.id, c]));
  const trail = buildMoneyTrail({
    checks: params.checks,
    invoices: params.invoices,
  });

  const map = new Map<string, SupplierLedgerSummary>();

  const ensureParty = (rawName: string): SupplierLedgerSummary => {
    const key = rawName.trim() || 'نامشخص';
    const existing = map.get(key);
    if (existing) return existing;
    const created: SupplierLedgerSummary = {
      partyName: key,
      invoiceCount: 0,
      totalInvoiced: 0,
      totalPaidOnInvoices: 0,
      totalRemainingOnInvoices: 0,
      issuedChecksPending: 0,
      issuedChecksCleared: 0,
      receivedChecksPending: 0,
      receivedChecksCleared: 0,
      lastActivityDate: '',
      trail: [],
    };
    map.set(key, created);
    return created;
  };

  for (const inv of params.invoices) {
    const summary = computeInvoiceSummary(inv, checksById, today);
    const party = ensureParty(inv.supplierName);
    party.invoiceCount += 1;
    party.totalInvoiced += inv.totalAmount;
    party.totalPaidOnInvoices += summary.paidAmount;
    party.totalRemainingOnInvoices += summary.remainingBalance;
    if (
      !party.lastActivityDate ||
      compareJalaliDates(inv.issueDateJalali, party.lastActivityDate) > 0
    ) {
      party.lastActivityDate = inv.issueDateJalali;
    }
  }

  for (const chk of params.checks) {
    const party = ensureParty(chk.partyName);
    if (chk.direction === 'issued') {
      if (chk.status === 'pending') party.issuedChecksPending += chk.amount;
      if (chk.status === 'cleared') party.issuedChecksCleared += chk.amount;
    } else {
      if (chk.status === 'pending') party.receivedChecksPending += chk.amount;
      if (chk.status === 'cleared') party.receivedChecksCleared += chk.amount;
    }
    const d = chk.settlementDateJalali || chk.issueDateJalali;
    if (!party.lastActivityDate || compareJalaliDates(d, party.lastActivityDate) > 0) {
      party.lastActivityDate = d;
    }
  }

  for (const entry of trail) {
    const party = ensureParty(entry.partyName);
    party.trail.push(entry);
    if (
      !party.lastActivityDate ||
      compareJalaliDates(entry.dateJalali, party.lastActivityDate) > 0
    ) {
      party.lastActivityDate = entry.dateJalali;
    }
  }

  return Array.from(map.values()).sort(
    (a, b) =>
      b.totalRemainingOnInvoices +
      b.issuedChecksPending -
      (a.totalRemainingOnInvoices + a.issuedChecksPending) ||
      b.totalInvoiced - a.totalInvoiced
  );
}

/**
 * Returns linked Treasury check IDs that are no longer referenced by the
 * updated contract payment schedule and should be deleted from Treasury.
 */
export function findRemovedLinkedCheckIds(
  existingCheckIds: number[],
  keepCheckIds: Iterable<number>
): number[] {
  const keepSet = new Set<number>();
  for (const id of keepCheckIds) {
    if (typeof id === 'number' && Number.isInteger(id) && id > 0) {
      keepSet.add(id);
    }
  }
  const seen = new Set<number>();
  const removed: number[] = [];
  for (const id of existingCheckIds) {
    if (
      typeof id === 'number' &&
      Number.isInteger(id) &&
      id > 0 &&
      !keepSet.has(id) &&
      !seen.has(id)
    ) {
      seen.add(id);
      removed.push(id);
    }
  }
  return removed;
}
