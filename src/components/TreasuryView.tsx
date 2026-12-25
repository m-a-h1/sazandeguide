'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileText,
  History,
  Image as ImageIcon,
  Landmark,
  Plus,
  Receipt,
  Search,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import type {
  BankAccount,
  CheckDirection,
  CheckStatus,
  ExpenseImageAttachment,
  InvoiceStatus,
  ObligationTimeframe,
  PaymentMethod,
  TreasuryCheck,
  TreasuryInvoice,
} from '../types/app';
import {
  compareJalaliDates,
  formatJalaliDisplay,
  getTodayJalali,
  isJalaliInRange,
} from '../utils/jalali';
import { formatCurrencyValue, formatNumberFa } from '../utils/pricing';
import {
  buildMoneyTrail,
  buildSupplierSummaries,
  buildUpcomingObligations,
  CHECK_STATUS_OPTIONS,
  computeCheckAlarmStatus,
  computeInvoiceSummary,
  getCheckDirectionLabel,
  getCheckStatusLabel,
  getInvoiceStatusLabel,
  getPaymentMethodLabel,
  getTimeframeLabel,
  INVOICE_STATUS_OPTIONS,
} from '../utils/treasury';
import { BankAccountFormModal } from './BankAccountFormModal';
import { CheckFormModal } from './CheckFormModal';
import { CheckStatusModal } from './CheckStatusModal';
import { ImageLightboxModal } from './ImageLightboxModal';
import { InvoiceFormModal } from './InvoiceFormModal';
import { InvoicePaymentModal } from './InvoicePaymentModal';
import { BalanceLogPanel } from './BalanceLogPanel';
import { TreasuryCashBalanceModal } from './TreasuryCashBalanceModal';

export type TreasuryTab =
  | 'timeline'
  | 'accounts'
  | 'checks'
  | 'invoices'
  | 'trail'
  | 'balance_log';

interface TreasuryViewProps {
  externalCheckModalNonce?: number;
  externalInvoiceModalNonce?: number;
}

function getCheckStatusTextClass(status: CheckStatus): string {
  switch (status) {
    case 'pending':
      return 'text-amber-800';
    case 'cleared':
      return 'text-emerald-800';
    case 'bounced':
      return 'text-rose-800';
    case 'transferred':
      return 'text-sky-800';
    case 'canceled':
      return 'text-slate-500';
  }
}

function getInvoiceStatusTextClass(status: InvoiceStatus): string {
  switch (status) {
    case 'paid':
      return 'text-emerald-800';
    case 'partial':
      return 'text-sky-800';
    case 'overdue':
      return 'text-rose-800';
    case 'unpaid':
      return 'text-amber-800';
  }
}

function formatDueCountdown(daysUntilDue: number): string {
  if (daysUntilDue < 0) {
    return `${formatNumberFa(Math.abs(daysUntilDue))} روز تأخیر`;
  }
  if (daysUntilDue === 0) return 'امروز';
  if (daysUntilDue === 1) return 'فردا (۱ روز دیگر)';
  return `${formatNumberFa(daysUntilDue)} روز دیگر`;
}

export function TreasuryView({
  externalCheckModalNonce = 0,
  externalInvoiceModalNonce = 0,
}: TreasuryViewProps) {
  const {
    projects,
    projectCategories,
    cashBalance,
    bankAccounts,
    counterparties,
    checks,
    invoices,
    builderCurrency,
    updateCashBalance,
    createBankAccount,
    updateBankAccount,
    deleteBankAccount,
    createCheck,
    updateCheck,
    deleteCheck,
    createInvoice,
    updateInvoice,
    deleteInvoice,
    addInvoicePayment,
    deleteInvoicePayment,
  } = useWorkspace();

  const [tab, setTab] = useState<TreasuryTab>('timeline');

  // Modals
  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [adjustingAccountId, setAdjustingAccountId] = useState<number | null>(
    null
  );
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [checkModalOpen, setCheckModalOpen] = useState(false);
  const [editingCheck, setEditingCheck] = useState<TreasuryCheck | null>(null);
  const [statusCheck, setStatusCheck] = useState<TreasuryCheck | null>(null);

  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<TreasuryInvoice | null>(
    null
  );
  const [payingInvoice, setPayingInvoice] = useState<TreasuryInvoice | null>(
    null
  );

  // Lightbox for invoice document images
  const [lightboxState, setLightboxState] = useState<{
    images: ExpenseImageAttachment[];
    index: number;
    title: string;
    dateJalali: string;
    amount: number;
  } | null>(null);

  // Inline deletion confirm (avoids window.confirm)
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'account'; id: number; label: string }
    | { kind: 'check'; id: number; label: string }
    | { kind: 'invoice'; id: number; label: string }
    | { kind: 'payment'; invoiceId: number; paymentId: number; label: string }
    | null
  >(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // External triggers from top header CTA
  const lastCheckNonceRef = React.useRef(externalCheckModalNonce);
  React.useEffect(() => {
    if (externalCheckModalNonce !== lastCheckNonceRef.current) {
      lastCheckNonceRef.current = externalCheckModalNonce;
      setEditingCheck(null);
      setCheckModalOpen(true);
    }
  }, [externalCheckModalNonce]);

  const lastInvoiceNonceRef = React.useRef(externalInvoiceModalNonce);
  React.useEffect(() => {
    if (externalInvoiceModalNonce !== lastInvoiceNonceRef.current) {
      lastInvoiceNonceRef.current = externalInvoiceModalNonce;
      setEditingInvoice(null);
      setInvoiceModalOpen(true);
    }
  }, [externalInvoiceModalNonce]);

  // Filters: Timeline
  const [timelineProjectFilter, setTimelineProjectFilter] =
    useState<string>('all');

  // Filters: Checks
  const [checkDirectionFilter, setCheckDirectionFilter] = useState<
    'all' | CheckDirection
  >('all');
  const [checkStatusFilter, setCheckStatusFilter] = useState<
    'all' | CheckStatus
  >('all');
  const [checkProjectFilter, setCheckProjectFilter] = useState<string>('all');
  const [checkDateFrom, setCheckDateFrom] = useState('');
  const [checkDateTo, setCheckDateTo] = useState('');
  const [checkSearch, setCheckSearch] = useState('');

  // Filters: Invoices
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<
    'all' | InvoiceStatus
  >('all');
  const [invoiceProjectFilter, setInvoiceProjectFilter] =
    useState<string>('all');
  const [invoiceDateFrom, setInvoiceDateFrom] = useState('');
  const [invoiceDateTo, setInvoiceDateTo] = useState('');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [expandedInvoiceIds, setExpandedInvoiceIds] = useState<
    Record<number, boolean>
  >({});

  // Filters: Money Trail & Counterparties
  const [selectedPartyName, setSelectedPartyName] = useState<string>('all');
  const [trailMethodFilter, setTrailMethodFilter] = useState<
    'all' | PaymentMethod
  >('all');
  const [trailProjectFilter, setTrailProjectFilter] = useState<string>('all');
  const [trailSearch, setTrailSearch] = useState('');

  const todayJalali = getTodayJalali();
  const checksById = useMemo(
    () => new Map(checks.map((c) => [c.id, c])),
    [checks]
  );

  // Builder-wide KPI Metrics
  const kpis = useMemo(() => {
    let pendingIssuedSum = 0;
    let pendingIssuedCount = 0;
    let pendingReceivedSum = 0;
    let pendingReceivedCount = 0;
    let urgentChecksCount = 0;
    let dueChecksConfirmationCount = 0;

    for (const c of checks) {
      if (c.status !== 'pending') continue;
      if (c.direction === 'issued') {
        pendingIssuedSum += c.amount;
        pendingIssuedCount += 1;
      } else {
        pendingReceivedSum += c.amount;
        pendingReceivedCount += 1;
      }
      const alarm = computeCheckAlarmStatus(c, todayJalali);
      if (alarm.isAlarm) urgentChecksCount += 1;
      if (alarm.needsConfirmation) dueChecksConfirmationCount += 1;
    }

    let totalOutstandingInvoices = 0;
    let openInvoicesCount = 0;
    let overdueInvoicesCount = 0;

    for (const inv of invoices) {
      const s = computeInvoiceSummary(inv, checksById, todayJalali);
      if (s.remainingBalance > 0) {
        totalOutstandingInvoices += s.remainingBalance;
        openInvoicesCount += 1;
      }
      if (s.status === 'overdue') overdueInvoicesCount += 1;
    }

    const timeline = buildUpcomingObligations({
      checks,
      invoices,
      todayJalali,
    });

    return {
      pendingIssuedSum,
      pendingIssuedCount,
      pendingReceivedSum,
      pendingReceivedCount,
      urgentChecksCount,
      dueChecksConfirmationCount,
      totalOutstandingInvoices,
      openInvoicesCount,
      overdueInvoicesCount,
      next30NetCashFlow: timeline.next30NetCashFlow,
      next30Inflow: timeline.next30Inflow,
      next30Outflow: timeline.next30Outflow,
    };
  }, [checks, invoices, checksById, todayJalali]);

  // Timeline data (filtered optionally by project)
  const timelineData = useMemo(() => {
    const filterByProject = (projectId: number | null) => {
      if (timelineProjectFilter === 'all') return true;
      if (timelineProjectFilter === 'general') return projectId === null;
      return projectId === Number(timelineProjectFilter);
    };
    return buildUpcomingObligations({
      checks: checks.filter((c) => filterByProject(c.projectId)),
      invoices: invoices.filter((inv) => filterByProject(inv.projectId)),
      todayJalali,
    });
  }, [checks, invoices, timelineProjectFilter, todayJalali]);

  // Filtered Checks
  const filteredChecks = useMemo(() => {
    const q = checkSearch.trim().toLowerCase();
    return checks
      .filter((c) => {
        if (checkDirectionFilter !== 'all' && c.direction !== checkDirectionFilter) {
          return false;
        }
        if (checkStatusFilter !== 'all' && c.status !== checkStatusFilter) {
          return false;
        }
        if (checkProjectFilter === 'general' && c.projectId !== null) {
          return false;
        }
        if (
          checkProjectFilter !== 'all' &&
          checkProjectFilter !== 'general' &&
          c.projectId !== Number(checkProjectFilter)
        ) {
          return false;
        }
        if (
          (checkDateFrom.trim() || checkDateTo.trim()) &&
          !isJalaliInRange(c.dueDateJalali, checkDateFrom, checkDateTo)
        ) {
          return false;
        }
        if (q) {
          const hay = [
            c.checkNumber,
            c.sayadId,
            c.partyName,
            c.bankName,
            c.bankAccountName,
            c.categoryName,
            c.projectName,
            c.description,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => compareJalaliDates(a.dueDateJalali, b.dueDateJalali));
  }, [
    checks,
    checkDirectionFilter,
    checkStatusFilter,
    checkProjectFilter,
    checkDateFrom,
    checkDateTo,
    checkSearch,
  ]);

  // Invoices with computed summary + filtering
  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return invoices
      .map((inv) => ({
        invoice: inv,
        summary: computeInvoiceSummary(inv, checksById, todayJalali),
      }))
      .filter(({ invoice, summary }) => {
        if (invoiceStatusFilter !== 'all' && summary.status !== invoiceStatusFilter) {
          return false;
        }
        if (invoiceProjectFilter === 'general' && invoice.projectId !== null) {
          return false;
        }
        if (
          invoiceProjectFilter !== 'all' &&
          invoiceProjectFilter !== 'general' &&
          invoice.projectId !== Number(invoiceProjectFilter)
        ) {
          return false;
        }
        if (
          (invoiceDateFrom.trim() || invoiceDateTo.trim()) &&
          !isJalaliInRange(invoice.dueDateJalali, invoiceDateFrom, invoiceDateTo)
        ) {
          return false;
        }
        if (q) {
          const hay = [
            invoice.title,
            invoice.invoiceNumber,
            invoice.supplierName,
            invoice.constructionStage,
            invoice.projectName,
            invoice.description,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        compareJalaliDates(a.invoice.dueDateJalali, b.invoice.dueDateJalali)
      );
  }, [
    invoices,
    checksById,
    todayJalali,
    invoiceStatusFilter,
    invoiceProjectFilter,
    invoiceDateFrom,
    invoiceDateTo,
    invoiceSearch,
  ]);

  // Money Trail & Supplier Summaries
  const supplierSummaries = useMemo(
    () => buildSupplierSummaries({ checks, invoices, todayJalali }),
    [checks, invoices, todayJalali]
  );

  const moneyTrailEntries = useMemo(() => {
    const all = buildMoneyTrail({ checks, invoices });
    const q = trailSearch.trim().toLowerCase();
    return all.filter((entry) => {
      if (selectedPartyName !== 'all' && entry.partyName !== selectedPartyName) {
        return false;
      }
      if (trailMethodFilter !== 'all' && entry.method !== trailMethodFilter) {
        return false;
      }
      if (trailProjectFilter === 'general' && entry.projectId !== null) {
        return false;
      }
      if (
        trailProjectFilter !== 'all' &&
        trailProjectFilter !== 'general' &&
        entry.projectId !== Number(trailProjectFilter)
      ) {
        return false;
      }
      if (q) {
        const hay = [
          entry.partyName,
          entry.invoiceTitle ?? '',
          entry.checkNumber ?? '',
          entry.sayadId ?? '',
          entry.bankAccountName ?? '',
          entry.referenceNumber,
          entry.note,
          entry.projectName,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    checks,
    invoices,
    selectedPartyName,
    trailMethodFilter,
    trailProjectFilter,
    trailSearch,
  ]);

  const categorySuggestions = useMemo(
    () => Array.from(new Set(projectCategories.map((c) => c.name))),
    [projectCategories]
  );

  const executePendingDelete = async () => {
    if (!pendingDelete) return;
    setDeletingBusy(true);
    if (pendingDelete.kind === 'account') {
      await deleteBankAccount(pendingDelete.id);
    } else if (pendingDelete.kind === 'check') {
      await deleteCheck(pendingDelete.id);
    } else if (pendingDelete.kind === 'invoice') {
      await deleteInvoice(pendingDelete.id);
    } else if (pendingDelete.kind === 'payment') {
      await deleteInvoicePayment(pendingDelete.invoiceId, pendingDelete.paymentId);
    }
    setDeletingBusy(false);
    setPendingDelete(null);
  };

  const timeframeOrder: ObligationTimeframe[] = [
    'overdue',
    'today',
    'next7',
    'next30',
    'later',
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            خزانه‌داری، چک‌ها و جریان نقد
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            مدیریت یکپارچهٔ چک‌های صادره و دریافتی، فاکتورها و قراردادهای پرداخت مرحله‌ای و سررسیدهای کل کسب‌وکار سازنده
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingAccount(null);
              setAccountModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Building2 className="h-4 w-4 text-slate-600" />
            حساب بانکی جدید
          </button>

          <button
            type="button"
            onClick={() => {
              setAdjustingAccountId(null);
              setCashModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Wallet className="h-4 w-4 text-slate-600" />
            تنظیم موجودی نقدی
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingInvoice(null);
              setInvoiceModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 text-slate-600" />
            ثبت فاکتور / قرارداد
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingCheck(null);
              setCheckModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            ثبت چک جدید
          </button>
        </div>
      </div>

      {/* Inline Delete Confirmation Banner */}
      {pendingDelete && (
        <div
          role="alertdialog"
          aria-label="تأیید حذف"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950"
        >
          <div className="font-semibold">
            آیا از حذف «{pendingDelete.label}» مطمئن هستید؟ در صورت تأثیر روی موجودی نقدی، تعدیل معکوس به‌صورت خودکار اعمال می‌شود.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={deletingBusy}
              onClick={() => setPendingDelete(null)}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={deletingBusy}
              onClick={executePendingDelete}
              className="rounded-lg bg-rose-800 px-3.5 py-1.5 font-semibold text-white hover:bg-rose-900 disabled:opacity-50 whitespace-nowrap"
            >
              {deletingBusy ? 'در حال حذف...' : 'تأیید و حذف'}
            </button>
          </div>
        </div>
      )}

      {/* 4 Builder-Wide KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>موجودی کل خزانه (جمع حساب‌ها)</span>
            <Wallet className="h-4 w-4 text-slate-400" />
          </div>
          <div
            className={`mt-2 text-lg font-extrabold tabular-nums ${
              cashBalance >= 0 ? 'text-slate-900' : 'text-rose-800'
            }`}
          >
            {formatCurrencyValue(cashBalance, builderCurrency)}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="tabular-nums">
              {bankAccounts.length > 0
                ? `مجموع ${formatNumberFa(bankAccounts.length)} حساب بانکی`
                : 'بدون حساب بانکی ثبت‌شده'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTab('accounts')}
                className="font-semibold text-slate-700 hover:underline whitespace-nowrap"
              >
                حساب‌ها
              </button>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <button
                type="button"
                onClick={() => {
                  setAdjustingAccountId(null);
                  setCashModalOpen(true);
                }}
                className="font-semibold text-sky-800 hover:underline whitespace-nowrap"
              >
                تعدیل موجودی
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>چک‌های در انتظار وصول</span>
            <Landmark className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-lg font-extrabold text-slate-900 tabular-nums">
            {formatCurrencyValue(
              kpis.pendingIssuedSum + kpis.pendingReceivedSum,
              builderCurrency
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
            <span className="text-rose-800">
              صادره: {formatCurrencyValue(kpis.pendingIssuedSum, builderCurrency)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-800">
              دریافتی:{' '}
              {formatCurrencyValue(kpis.pendingReceivedSum, builderCurrency)}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>مانده بدهی فاکتورها و قراردادها</span>
            <Receipt className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 text-lg font-extrabold text-slate-900 tabular-nums">
            {formatCurrencyValue(kpis.totalOutstandingInvoices, builderCurrency)}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-600 tabular-nums">
            {formatNumberFa(kpis.openInvoicesCount)} فاکتور باز
            {kpis.overdueInvoicesCount > 0 && (
              <span className="text-rose-800 font-semibold">
                {' '}
                · {formatNumberFa(kpis.overdueInvoicesCount)} مورد سررسید گذشته
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>خالص جریان نقد ۳۰ روز آینده</span>
            <CalendarClock className="h-4 w-4 text-slate-400" />
          </div>
          <div
            className={`mt-2 text-lg font-extrabold tabular-nums ${
              kpis.next30NetCashFlow >= 0 ? 'text-emerald-800' : 'text-rose-800'
            }`}
          >
            {kpis.next30NetCashFlow > 0 ? '+' : ''}
            {formatCurrencyValue(kpis.next30NetCashFlow, builderCurrency)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
            <span>
              ورودی: {formatCurrencyValue(kpis.next30Inflow, builderCurrency)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              خروجی: {formatCurrencyValue(kpis.next30Outflow, builderCurrency)}
            </span>
          </div>
        </div>
      </div>

      {kpis.urgentChecksCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              {formatNumberFa(kpis.urgentChecksCount)} چک در بازه هشدار یا سررسید قرار دارد.
              {kpis.dueChecksConfirmationCount > 0 && (
                <>
                  {' '}
                  ({formatNumberFa(kpis.dueChecksConfirmationCount)} چک سررسید شده منتظر تأیید اعمال در موجودی از طریق چت جزیره برای مدیر/حسابدار است.)
                </>
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTab('checks')}
            className="rounded-lg bg-amber-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 cursor-pointer"
          >
            مشاهده چک‌ها
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200">
        {(
          [
            {
              id: 'timeline',
              label: 'جریان نقد و سررسیدها',
              icon: CalendarClock,
              count: timelineData.obligations.length,
            },
            {
              id: 'accounts',
              label: 'حساب‌های بانکی',
              icon: Building2,
              count: bankAccounts.length,
            },
            {
              id: 'checks',
              label: 'مدیریت چک‌ها',
              icon: Landmark,
              count: checks.length,
            },
            {
              id: 'invoices',
              label: 'فاکتورها و پرداخت مرحله‌ای',
              icon: Receipt,
              count: invoices.length,
            },
            {
              id: 'trail',
              label: 'ردگیری پول و طرف‌حساب‌ها',
              icon: Users,
              count: supplierSummaries.length,
            },
            {
              id: 'balance_log',
              label: 'گزارش تغییرات موجودی',
              icon: History,
              count: null,
            },
          ] as Array<{
            id: TreasuryTab;
            label: string;
            icon: React.ComponentType<{ className?: string }>;
            count: number | null;
          }>
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
              {item.count !== null && (
                <span className="text-[11px] text-slate-400 tabular-nums">
                  ({formatNumberFa(item.count)})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: CASH FLOW TIMELINE & DUE DATE ALERTS */}
      {tab === 'timeline' && (
        <div className="space-y-5">
          {/* 3-Day Urgent & Overdue Alert Banner */}
          {(timelineData.urgent3Days.length > 0 ||
            timelineData.overdueItems.length > 0) && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>
                    هشدار سررسیدهای فوری (سررسید گذشته و ۳ روز آینده)
                  </span>
                </div>
                <span className="text-xs font-semibold text-amber-900 tabular-nums">
                  {formatNumberFa(
                    timelineData.overdueItems.length +
                      timelineData.urgent3Days.length
                  )}{' '}
                  تعهد نیازمند پیگیری فوری
                </span>
              </div>

              <div className="divide-y divide-amber-200/80 rounded-lg border border-amber-200 bg-white">
                {[...timelineData.overdueItems, ...timelineData.urgent3Days].map(
                  (item) => (
                    <div
                      key={`alert-${item.uid}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                          <span
                            className={
                              item.daysUntilDue < 0
                                ? 'text-rose-800'
                                : 'text-amber-800'
                            }
                          >
                            {formatDueCountdown(item.daysUntilDue)}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span>{item.title}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 tabular-nums">
                          {item.partyName} · {item.projectName} · سررسید{' '}
                          {formatJalaliDisplay(item.dueDateJalali)}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`font-extrabold tabular-nums ${
                            item.direction === 'inflow'
                              ? 'text-emerald-800'
                              : 'text-rose-800'
                          }`}
                        >
                          {item.direction === 'inflow' ? '+' : '−'}
                          {formatCurrencyValue(item.amount, builderCurrency)}
                        </span>

                        {item.kind === 'check' && item.checkId && (
                          <button
                            type="button"
                            onClick={() => {
                              const found = checksById.get(item.checkId!);
                              if (found) setStatusCheck(found);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                          >
                            تغییر وضعیت چک
                          </button>
                        )}
                        {item.kind === 'invoice' && item.invoiceId && (
                          <button
                            type="button"
                            onClick={() => {
                              const found = invoices.find(
                                (i) => i.id === item.invoiceId
                              );
                              if (found) setPayingInvoice(found);
                            }}
                            className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                          >
                            ثبت پرداخت
                          </button>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          )}

          {/* Project filter on timeline */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="text-xs font-semibold text-slate-700">
              زمان‌بندی تعهدات مالی (چک‌های در انتظار + مانده فاکتورها)
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="timeline-project-filter"
                className="text-xs text-slate-500 whitespace-nowrap"
              >
                فیلتر پروژه:
              </label>
              <select
                id="timeline-project-filter"
                value={timelineProjectFilter}
                onChange={(e) => setTimelineProjectFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همه پروژه‌ها و عمومی</option>
                <option value="general">فقط عمومی (بدون پروژه)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {timelineData.obligations.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-500">
              در حال حاضر هیچ چک در انتظار وصول یا فاکتور تسویه‌نشده‌ای برای نمایش در تقویم جریان نقد وجود ندارد.
            </div>
          ) : (
            <div className="space-y-4">
              {timeframeOrder.map((tf) => {
                const groupItems = timelineData.grouped[tf];
                if (groupItems.length === 0) return null;

                const groupOutflow = groupItems
                  .filter((i) => i.direction === 'outflow')
                  .reduce((s, i) => s + i.amount, 0);
                const groupInflow = groupItems
                  .filter((i) => i.direction === 'inflow')
                  .reduce((s, i) => s + i.amount, 0);

                return (
                  <div
                    key={tf}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-xs font-bold ${
                            tf === 'overdue'
                              ? 'text-rose-800'
                              : tf === 'today'
                                ? 'text-amber-800'
                                : 'text-slate-900'
                          }`}
                        >
                          {getTimeframeLabel(tf)}
                        </span>
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          ({formatNumberFa(groupItems.length)} مورد)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold tabular-nums">
                        {groupOutflow > 0 && (
                          <span className="text-rose-800">
                            خروجی:{' '}
                            {formatCurrencyValue(groupOutflow, builderCurrency)}
                          </span>
                        )}
                        {groupInflow > 0 && (
                          <span className="text-emerald-800">
                            ورودی:{' '}
                            {formatCurrencyValue(groupInflow, builderCurrency)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {groupItems.map((item) => (
                        <div
                          key={item.uid}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-slate-50/70"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            <div
                              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                                item.direction === 'inflow'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {item.direction === 'inflow' ? (
                                <ArrowDownLeft className="h-4 w-4" />
                              ) : (
                                <ArrowUpRight className="h-4 w-4" />
                              )}
                            </div>

                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-slate-900">
                                  {item.title}
                                </span>
                                {item.isUrgent3Days && (
                                  <span className="font-semibold text-amber-800">
                                    · سررسید ۳ روز آینده
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 tabular-nums">
                                <span>{item.partyName}</span>
                                <span className="mx-1.5 text-slate-300">·</span>
                                <span>{item.projectName}</span>
                                {item.subtitle && (
                                  <>
                                    <span className="mx-1.5 text-slate-300">
                                      ·
                                    </span>
                                    <span>{item.subtitle}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-4 shrink-0">
                            <div className="text-left tabular-nums">
                              <div
                                className={`text-sm font-extrabold ${
                                  item.direction === 'inflow'
                                    ? 'text-emerald-800'
                                    : 'text-rose-800'
                                }`}
                              >
                                {item.direction === 'inflow' ? '+' : '−'}
                                {formatCurrencyValue(
                                  item.amount,
                                  builderCurrency
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatJalaliDisplay(item.dueDateJalali)} ·{' '}
                                {formatDueCountdown(item.daysUntilDue)}
                              </div>
                            </div>

                            {item.kind === 'check' && item.checkId && (
                              <button
                                type="button"
                                onClick={() => {
                                  const found = checksById.get(item.checkId!);
                                  if (found) setStatusCheck(found);
                                }}
                                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                              >
                                تغییر وضعیت
                              </button>
                            )}

                            {item.kind === 'invoice' && item.invoiceId && (
                              <button
                                type="button"
                                onClick={() => {
                                  const found = invoices.find(
                                    (i) => i.id === item.invoiceId
                                  );
                                  if (found) setPayingInvoice(found);
                                }}
                                className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                              >
                                ثبت پرداخت
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BANK ACCOUNTS */}
      {tab === 'accounts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="space-y-0.5">
              <div className="text-xs font-bold text-slate-900">
                حساب‌های بانکی و منابع نقدی خزانه
              </div>
              <div className="text-[11px] text-slate-600 tabular-nums">
                مجموع موجودی {formatNumberFa(bankAccounts.length)} حساب بانکی:{' '}
                <span className="font-extrabold text-slate-900">
                  {formatCurrencyValue(cashBalance, builderCurrency)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              تعریف حساب بانکی جدید
            </button>
          </div>

          {bankAccounts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center space-y-3">
              <p className="text-sm text-slate-600">
                هنوز هیچ حساب بانکی یا صندوقی ثبت نشده است. با تعریف حساب‌های بانکی، می‌توانید پرداخت فاکتورها و پاس شدن چک‌ها را به تفکیک هر حساب مدیریت کنید.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingAccount(null);
                  setAccountModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                ثبت اولین حساب بانکی
              </button>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">عنوان حساب</th>
                      <th className="px-4 py-2.5">بانک و شعبه</th>
                      <th className="px-4 py-2.5">شماره حساب / کارت / شبا</th>
                      <th className="px-4 py-2.5">توضیحات</th>
                      <th className="px-4 py-2.5">موجودی فعلی</th>
                      <th className="px-4 py-2.5 text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bankAccounts.map((acc) => {
                      const details = [
                        acc.accountNumber ? `حساب: ${acc.accountNumber}` : '',
                        acc.cardNumber ? `کارت: ${acc.cardNumber}` : '',
                        acc.sheba ? `شبا: ${acc.sheba}` : '',
                      ].filter(Boolean);

                      return (
                        <tr key={acc.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 font-bold text-slate-900">
                            {acc.title}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <span>{acc.bankName}</span>
                            {acc.branch && (
                              <span className="text-[11px] text-slate-500">
                                {' '}
                                · {acc.branch}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[11px] text-slate-600 tabular-nums">
                            {details.length > 0 ? details.join(' · ') : '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-600 max-w-xs truncate">
                            {acc.description || '—'}
                          </td>
                          <td
                            className={`px-4 py-3 font-extrabold tabular-nums whitespace-nowrap ${
                              acc.balance >= 0 ? 'text-slate-900' : 'text-rose-800'
                            }`}
                          >
                            {formatCurrencyValue(acc.balance, builderCurrency)}
                          </td>
                          <td className="px-4 py-3 text-left">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjustingAccountId(acc.id);
                                  setCashModalOpen(true);
                                }}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                              >
                                تعدیل موجودی
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAccount(acc);
                                  setAccountModalOpen(true);
                                }}
                                aria-label={`ویرایش حساب ${acc.title}`}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDelete({
                                    kind: 'account',
                                    id: acc.id,
                                    label: `حساب بانکی «${acc.title}»`,
                                  })
                                }
                                aria-label={`حذف حساب ${acc.title}`}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CHECKS MANAGEMENT */}
      {tab === 'checks' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
            <div className="lg:col-span-2">
              <label
                htmlFor="chk-filter-search"
                className="block text-[11px] font-semibold text-slate-600"
              >
                جستجو (شماره چک، صیادی، طرف حساب، بانک)
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="chk-filter-search"
                  type="text"
                  value={checkSearch}
                  onChange={(e) => setCheckSearch(e.target.value)}
                  placeholder="جستجو..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-3 pr-8 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="chk-filter-dir"
                className="block text-[11px] font-semibold text-slate-600"
              >
                نوع چک
              </label>
              <select
                id="chk-filter-dir"
                value={checkDirectionFilter}
                onChange={(e) =>
                  setCheckDirectionFilter(
                    e.target.value as 'all' | CheckDirection
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همه چک‌ها</option>
                <option value="issued">صادره (پرداختی)</option>
                <option value="received">دریافتی</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="chk-filter-status"
                className="block text-[11px] font-semibold text-slate-600"
              >
                وضعیت چک
              </label>
              <select
                id="chk-filter-status"
                value={checkStatusFilter}
                onChange={(e) =>
                  setCheckStatusFilter(e.target.value as 'all' | CheckStatus)
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همه وضعیت‌ها</option>
                {CHECK_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="chk-filter-project"
                className="block text-[11px] font-semibold text-slate-600"
              >
                پروژه
              </label>
              <select
                id="chk-filter-project"
                value={checkProjectFilter}
                onChange={(e) => setCheckProjectFilter(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همه پروژه‌ها و عمومی</option>
                <option value="general">عمومی (کل سازنده)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label
                  htmlFor="chk-filter-from"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  از سررسید
                </label>
                <input
                  id="chk-filter-from"
                  type="text"
                  value={checkDateFrom}
                  onChange={(e) => setCheckDateFrom(e.target.value)}
                  placeholder="1405/01/01"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="chk-filter-to"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  تا سررسید
                </label>
                <input
                  id="chk-filter-to"
                  type="text"
                  value={checkDateTo}
                  onChange={(e) => setCheckDateTo(e.target.value)}
                  placeholder="1405/12/29"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Checks Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 tabular-nums">
              <span>
                نمایش {formatNumberFa(filteredChecks.length)} چک از{' '}
                {formatNumberFa(checks.length)}
              </span>
              <div className="flex flex-wrap items-center gap-3 font-semibold">
                <span className="text-rose-800">
                  جمع صادره فیلترشده:{' '}
                  {formatCurrencyValue(
                    filteredChecks
                      .filter((c) => c.direction === 'issued')
                      .reduce((s, c) => s + c.amount, 0),
                    builderCurrency
                  )}
                </span>
                <span className="text-emerald-800">
                  جمع دریافتی فیلترشده:{' '}
                  {formatCurrencyValue(
                    filteredChecks
                      .filter((c) => c.direction === 'received')
                      .reduce((s, c) => s + c.amount, 0),
                    builderCurrency
                  )}
                </span>
              </div>
            </div>

            {filteredChecks.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                چکی مطابق با فیلترهای انتخاب‌شده یافت نشد.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5">شماره / صیادی</th>
                      <th className="px-3.5 py-2.5">نوع و بانک</th>
                      <th className="px-3.5 py-2.5">در وجه / از طرف</th>
                      <th className="px-3.5 py-2.5">پروژه و بابت</th>
                      <th className="px-3.5 py-2.5">سررسید</th>
                      <th className="px-3.5 py-2.5">مبلغ</th>
                      <th className="px-3.5 py-2.5">وضعیت</th>
                      <th className="px-3.5 py-2.5 text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredChecks.map((chk) => {
                      const alarm = computeCheckAlarmStatus(chk, todayJalali);
                      return (
                        <tr key={chk.id} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-3 tabular-nums">
                            <div className="font-bold text-slate-900">
                              #{chk.checkNumber}
                            </div>
                            {chk.sayadId && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                صیادی: {chk.sayadId}
                              </div>
                            )}
                            {chk.linkedOrderId && (
                              <div className="mt-0.5 inline-flex items-center rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                                متصل به قرارداد فروش #{chk.linkedOrderId.toLocaleString('fa-IR')}
                              </div>
                            )}
                          </td>

                          <td className="px-3.5 py-3">
                            <div
                              className={`font-semibold ${
                                chk.direction === 'issued'
                                  ? 'text-rose-800'
                                  : 'text-emerald-800'
                              }`}
                            >
                              {getCheckDirectionLabel(chk.direction)}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-600">
                              {chk.bankAccountName || chk.bankName || 'حساب تعیین‌نشده'}
                              {chk.branch ? ` (${chk.branch})` : ''}
                            </div>
                          </td>

                          <td className="px-3.5 py-3 font-medium text-slate-900">
                            <div>{chk.partyName}</div>
                            {chk.transferredTo && (
                              <div className="mt-0.5 text-[11px] text-sky-800">
                                انتقال به: {chk.transferredTo}
                              </div>
                            )}
                          </td>

                          <td className="px-3.5 py-3 text-slate-700">
                            <div>{chk.projectName || 'عمومی (کل سازنده)'}</div>
                            {chk.categoryName && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {chk.categoryName}
                              </div>
                            )}
                          </td>

                          <td className="px-3.5 py-3 tabular-nums">
                            <div className="font-semibold text-slate-900">
                              {formatJalaliDisplay(chk.dueDateJalali)}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              صدور: {formatJalaliDisplay(chk.issueDateJalali)}
                            </div>
                            {alarm.isAlarm && (
                              <div
                                className={`mt-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  alarm.state === 'overdue'
                                    ? 'bg-rose-100 text-rose-900'
                                    : 'bg-amber-100 text-amber-950'
                                }`}
                              >
                                {alarm.label}
                              </div>
                            )}
                            {!alarm.isAlarm &&
                              chk.status === 'pending' &&
                              chk.direction === 'issued' && (
                                <div className="mt-0.5 text-[10px] text-slate-500">
                                  هشدار: {alarm.alarmDaysBefore.toLocaleString('fa-IR')} روز قبل
                                </div>
                              )}
                          </td>

                          <td className="px-3.5 py-3 font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatCurrencyValue(chk.amount, builderCurrency)}
                          </td>

                          <td className="px-3.5 py-3">
                            <div
                              className={`font-semibold ${getCheckStatusTextClass(
                                chk.status
                              )}`}
                            >
                              {getCheckStatusLabel(chk.status)}
                            </div>
                            {chk.status === 'cleared' &&
                              chk.settlementDateJalali && (
                                <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                  وصول:{' '}
                                  {formatJalaliDisplay(chk.settlementDateJalali)}
                                </div>
                              )}
                          </td>

                          <td className="px-3.5 py-3 text-left">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setStatusCheck(chk)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                              >
                                تغییر وضعیت
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCheck(chk);
                                  setCheckModalOpen(true);
                                }}
                                aria-label={`ویرایش چک ${chk.checkNumber}`}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingDelete({
                                    kind: 'check',
                                    id: chk.id,
                                    label: `چک #${chk.checkNumber}`,
                                  })
                                }
                                aria-label={`حذف چک ${chk.checkNumber}`}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: INVOICES & MULTI-STAGE PAYMENTS */}
      {tab === 'invoices' && (
        <div className="space-y-4">
          {/* Filters */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label
                htmlFor="inv-filter-search"
                className="block text-[11px] font-semibold text-slate-600"
              >
                جستجو (عنوان، شماره فاکتور، تأمین‌کننده، مرحله ساخت)
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  id="inv-filter-search"
                  type="text"
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                  placeholder="جستجو..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-3 pr-8 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="inv-filter-status"
                className="block text-[11px] font-semibold text-slate-600"
              >
                وضعیت تسویه
              </label>
              <select
                id="inv-filter-status"
                value={invoiceStatusFilter}
                onChange={(e) =>
                  setInvoiceStatusFilter(
                    e.target.value as 'all' | InvoiceStatus
                  )
                }
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همه وضعیت‌ها</option>
                {INVOICE_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-filter-project"
                className="block text-[11px] font-semibold text-slate-600"
              >
                پروژه
              </label>
              <select
                id="inv-filter-project"
                value={invoiceProjectFilter}
                onChange={(e) => setInvoiceProjectFilter(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
              >
                <option value="all">همه پروژه‌ها و عمومی</option>
                <option value="general">عمومی (کل سازنده)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label
                  htmlFor="inv-filter-from"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  از سررسید
                </label>
                <input
                  id="inv-filter-from"
                  type="text"
                  value={invoiceDateFrom}
                  onChange={(e) => setInvoiceDateFrom(e.target.value)}
                  placeholder="1405/01/01"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="inv-filter-to"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  تا سررسید
                </label>
                <input
                  id="inv-filter-to"
                  type="text"
                  value={invoiceDateTo}
                  onChange={(e) => setInvoiceDateTo(e.target.value)}
                  placeholder="1405/12/29"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {filteredInvoices.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-500">
              فاکتور یا قراردادی مطابق با فیلترهای انتخاب‌شده ثبت نشده است.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredInvoices.map(({ invoice, summary }) => {
                const isExpanded = Boolean(expandedInvoiceIds[invoice.id]);
                const progressColor =
                  summary.status === 'paid'
                    ? 'bg-emerald-600'
                    : summary.status === 'overdue'
                      ? 'bg-rose-600'
                      : 'bg-sky-700';

                return (
                  <div
                    key={invoice.id}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                  >
                    <div className="p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900">
                              {invoice.title}
                            </h3>
                            <span
                              className={`text-xs font-bold ${getInvoiceStatusTextClass(
                                summary.status
                              )}`}
                            >
                              · {getInvoiceStatusLabel(summary.status)}
                            </span>
                            {summary.bouncedOrCanceledPaymentsCount > 0 && (
                              <span className="text-[11px] font-semibold text-rose-800">
                                · دارای چک برگشتی/باطل‌شده
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 tabular-nums">
                            <span className="font-semibold text-slate-800">
                              {invoice.supplierName}
                            </span>
                            {invoice.invoiceNumber && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span>شماره {invoice.invoiceNumber}</span>
                              </>
                            )}
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span>
                              {invoice.projectName || 'عمومی (کل سازنده)'}
                            </span>
                            {invoice.constructionStage && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span>{invoice.constructionStage}</span>
                              </>
                            )}
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span>
                              سررسید: {formatJalaliDisplay(invoice.dueDateJalali)}
                            </span>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {summary.remainingBalance > 0 && (
                            <button
                              type="button"
                              onClick={() => setPayingInvoice(invoice)}
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              ثبت پرداخت
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedInvoiceIds((prev) => ({
                                ...prev,
                                [invoice.id]: !prev[invoice.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                            مراحل پرداخت ({formatNumberFa(invoice.payments.length)})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingInvoice(invoice);
                              setInvoiceModalOpen(true);
                            }}
                            aria-label={`ویرایش فاکتور ${invoice.title}`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingDelete({
                                kind: 'invoice',
                                id: invoice.id,
                                label: invoice.title,
                              })
                            }
                            aria-label={`حذف فاکتور ${invoice.title}`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Amounts & Progress Bar */}
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 text-xs tabular-nums">
                          <div>
                            <span className="text-slate-500">مبلغ کل: </span>
                            <span className="font-bold text-slate-900">
                              {formatCurrencyValue(
                                invoice.totalAmount,
                                builderCurrency
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500">
                              پرداخت‌شده تاکنون:{' '}
                            </span>
                            <span className="font-bold text-emerald-800">
                              {formatCurrencyValue(
                                summary.paidAmount,
                                builderCurrency
                              )}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500">
                              مانده بدهی:{' '}
                            </span>
                            <span
                              className={`font-extrabold ${
                                summary.remainingBalance > 0
                                  ? 'text-rose-800'
                                  : 'text-emerald-800'
                              }`}
                            >
                              {formatCurrencyValue(
                                summary.remainingBalance,
                                builderCurrency
                              )}
                            </span>
                          </div>
                          <div className="sm:text-left font-semibold text-slate-700">
                            پیشرفت تسویه:{' '}
                            {formatNumberFa(summary.progressPercent, {
                              maxDecimals: 1,
                            })}
                            ٪
                          </div>
                        </div>

                        <div
                          className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
                          role="progressbar"
                          aria-valuenow={Math.round(summary.progressPercent)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={`h-full transition-all ${progressColor}`}
                            style={{ width: `${summary.progressPercent}%` }}
                          />
                        </div>
                      </div>

                      {invoice.images.length > 0 && (
                        <div className="flex items-center gap-2 text-[11px] text-slate-600">
                          <ImageIcon className="h-3.5 w-3.5 text-slate-400" />
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxState({
                                images: invoice.images,
                                index: 0,
                                title: invoice.title,
                                dateJalali: invoice.issueDateJalali,
                                amount: invoice.totalAmount,
                              })
                            }
                            className="font-semibold text-sky-800 hover:underline"
                          >
                            مشاهده {formatNumberFa(invoice.images.length)} تصویر سند
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Expanded Multi-stage Payments & Description */}
                    {isExpanded && (
                      <div className="border-t border-slate-200 bg-slate-50/60 p-4 space-y-3">
                        {invoice.description && (
                          <div className="flex items-start gap-2 text-xs text-slate-700">
                            <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span>{invoice.description}</span>
                          </div>
                        )}

                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold text-slate-800">
                            تاریخچه پرداخت‌های مرحله‌ای
                          </h4>
                          <button
                            type="button"
                            onClick={() => setPayingInvoice(invoice)}
                            className="text-xs font-semibold text-sky-800 hover:underline"
                          >
                            + افزودن پرداخت جدید
                          </button>
                        </div>

                        {invoice.payments.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-4 text-center text-xs text-slate-500">
                            هنوز هیچ پرداخت مرحله‌ای برای این فاکتور ثبت نشده است.
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                            <table className="w-full min-w-[680px] text-right text-xs">
                              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                                <tr>
                                  <th className="px-3 py-2">تاریخ پرداخت</th>
                                  <th className="px-3 py-2">روش پرداخت</th>
                                  <th className="px-3 py-2">
                                    شماره پیگیری / چک مرتبط
                                  </th>
                                  <th className="px-3 py-2">مبلغ</th>
                                  <th className="px-3 py-2">توضیحات</th>
                                  <th className="px-3 py-2 text-left">حذف</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {invoice.payments.map((pay) => {
                                  const linkedChk =
                                    pay.method === 'check' &&
                                    typeof pay.checkId === 'number'
                                      ? checksById.get(pay.checkId)
                                      : undefined;
                                  const invalidChk =
                                    linkedChk &&
                                    (linkedChk.status === 'bounced' ||
                                      linkedChk.status === 'canceled');

                                  return (
                                    <tr key={pay.id}>
                                      <td className="px-3 py-2 tabular-nums">
                                        {formatJalaliDisplay(pay.dateJalali)}
                                      </td>
                                      <td className="px-3 py-2">
                                        <span className="font-semibold text-slate-800">
                                          {getPaymentMethodLabel(pay.method)}
                                        </span>
                                        {pay.bankAccountName && (
                                          <span className="mr-1.5 text-[11px] text-slate-600">
                                            · {pay.bankAccountName}
                                          </span>
                                        )}
                                        {pay.deductedFromCash && (
                                          <span className="mr-1.5 text-[11px] text-slate-500">
                                            (کسر از نقدی)
                                          </span>
                                        )}
                                      </td>
                                      <td className="px-3 py-2 tabular-nums">
                                        {linkedChk ? (
                                          <div className="space-y-0.5">
                                            <div className="font-semibold text-slate-800">
                                              چک #{linkedChk.checkNumber} ·{' '}
                                              <span
                                                className={getCheckStatusTextClass(
                                                  linkedChk.status
                                                )}
                                              >
                                                {getCheckStatusLabel(
                                                  linkedChk.status
                                                )}
                                              </span>
                                            </div>
                                            {linkedChk.sayadId && (
                                              <div className="text-[11px] text-slate-500">
                                                صیادی: {linkedChk.sayadId}
                                              </div>
                                            )}
                                          </div>
                                        ) : (
                                          <span>
                                            {pay.referenceNumber || '—'}
                                          </span>
                                        )}
                                      </td>
                                      <td
                                        className={`px-3 py-2 font-bold tabular-nums ${
                                          invalidChk
                                            ? 'text-slate-400 line-through'
                                            : 'text-emerald-800'
                                        }`}
                                      >
                                        {formatCurrencyValue(
                                          pay.amount,
                                          builderCurrency
                                        )}
                                      </td>
                                      <td className="px-3 py-2 text-slate-600">
                                        {pay.note || '—'}
                                      </td>
                                      <td className="px-3 py-2 text-left">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPendingDelete({
                                              kind: 'payment',
                                              invoiceId: invoice.id,
                                              paymentId: pay.id,
                                              label: `پرداخت ${formatCurrencyValue(
                                                pay.amount,
                                                builderCurrency
                                              )}`,
                                            })
                                          }
                                          aria-label="حذف ردیف پرداخت"
                                          className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: MONEY TRAIL & COUNTERPARTIES */}
      {tab === 'trail' && (
        <div className="space-y-6">
          {/* Counterparty / Supplier Ledger Directory */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <h3 className="text-xs font-bold text-slate-900">
                  دفتر کل طرف‌حساب‌ها (پیمانکاران، تأمین‌کنندگان و خریداران)
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  برای مشاهدهٔ گردش مالی کامل یک پیمانکار یا تأمین‌کننده، روی ردیف آن کلیک کنید.
                </p>
              </div>
              {selectedPartyName !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedPartyName('all')}
                  className="text-xs font-semibold text-sky-800 hover:underline"
                >
                  نمایش همه طرف‌حساب‌ها
                </button>
              )}
            </div>

            {supplierSummaries.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                هنوز هیچ طرف‌حسابی در چک‌ها یا فاکتورها ثبت نشده است.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-right text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5">نام طرف‌حساب</th>
                      <th className="px-3.5 py-2.5">تعداد فاکتور</th>
                      <th className="px-3.5 py-2.5">جمع قراردادها / فاکتورها</th>
                      <th className="px-3.5 py-2.5">پرداخت‌شده روی فاکتورها</th>
                      <th className="px-3.5 py-2.5">مانده بدهی فاکتور</th>
                      <th className="px-3.5 py-2.5">چک‌های در جریان</th>
                      <th className="px-3.5 py-2.5">آخرین فعالیت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {supplierSummaries.map((party) => {
                      const active = selectedPartyName === party.partyName;
                      return (
                        <tr
                          key={party.partyName}
                          onClick={() =>
                            setSelectedPartyName(
                              active ? 'all' : party.partyName
                            )
                          }
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-3.5 py-2.5 font-bold text-slate-900">
                            {party.partyName}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums">
                            {formatNumberFa(party.invoiceCount)}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums font-semibold">
                            {formatCurrencyValue(
                              party.totalInvoiced,
                              builderCurrency
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums text-emerald-800 font-semibold">
                            {formatCurrencyValue(
                              party.totalPaidOnInvoices,
                              builderCurrency
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums text-rose-800 font-bold">
                            {formatCurrencyValue(
                              party.totalRemainingOnInvoices,
                              builderCurrency
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums text-[11px]">
                            {party.issuedChecksPending > 0 && (
                              <span className="text-rose-800">
                                صادره:{' '}
                                {formatCurrencyValue(
                                  party.issuedChecksPending,
                                  builderCurrency
                                )}
                              </span>
                            )}
                            {party.issuedChecksPending > 0 &&
                              party.receivedChecksPending > 0 &&
                              ' · '}
                            {party.receivedChecksPending > 0 && (
                              <span className="text-emerald-800">
                                دریافتی:{' '}
                                {formatCurrencyValue(
                                  party.receivedChecksPending,
                                  builderCurrency
                                )}
                              </span>
                            )}
                            {party.issuedChecksPending === 0 &&
                              party.receivedChecksPending === 0 &&
                              '—'}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums text-slate-500">
                            {party.lastActivityDate
                              ? formatJalaliDisplay(party.lastActivityDate)
                              : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Money Trail Chronological Trace */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="trail-search"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  جستجو در ردگیری پول
                </label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    id="trail-search"
                    type="text"
                    value={trailSearch}
                    onChange={(e) => setTrailSearch(e.target.value)}
                    placeholder="نام طرف حساب، پیگیری، چک..."
                    className="w-full rounded-lg border border-slate-300 py-1.5 pl-3 pr-8 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="trail-party"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  طرف‌حساب
                </label>
                <select
                  id="trail-party"
                  value={selectedPartyName}
                  onChange={(e) => setSelectedPartyName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  <option value="all">همه طرف‌حساب‌ها</option>
                  {supplierSummaries.map((p) => (
                    <option key={p.partyName} value={p.partyName}>
                      {p.partyName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="trail-method"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  منبع / ابزار پرداخت
                </label>
                <select
                  id="trail-method"
                  value={trailMethodFilter}
                  onChange={(e) =>
                    setTrailMethodFilter(
                      e.target.value as 'all' | PaymentMethod
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  <option value="all">همه روش‌ها</option>
                  <option value="bank_transfer">حواله بانکی</option>
                  <option value="cash">نقدی</option>
                  <option value="check">چک</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="trail-project"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  پروژه
                </label>
                <select
                  id="trail-project"
                  value={trailProjectFilter}
                  onChange={(e) => setTrailProjectFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-700 focus:outline-none"
                >
                  <option value="all">همه پروژه‌ها و عمومی</option>
                  <option value="general">عمومی (کل سازنده)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-slate-800">
                گزارش ردگیری پول ({formatNumberFa(moneyTrailEntries.length)} تراکنش)
              </div>

              {moneyTrailEntries.length === 0 ? (
                <div className="px-6 py-8 text-center text-xs text-slate-500">
                  تراکنشی مطابق فیلترهای انتخاب‌شده ثبت نشده است.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-right text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3.5 py-2.5">تاریخ</th>
                        <th className="px-3.5 py-2.5">طرف‌حساب</th>
                        <th className="px-3.5 py-2.5">مبدا / بابت</th>
                        <th className="px-3.5 py-2.5">نحوه تسویه / ابزار</th>
                        <th className="px-3.5 py-2.5">شناسه مرجع / صیادی</th>
                        <th className="px-3.5 py-2.5">پروژه</th>
                        <th className="px-3.5 py-2.5">مبلغ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {moneyTrailEntries.map((entry) => (
                        <tr key={entry.uid} className="hover:bg-slate-50/70">
                          <td className="px-3.5 py-2.5 tabular-nums">
                            {formatJalaliDisplay(entry.dateJalali)}
                          </td>
                          <td className="px-3.5 py-2.5 font-bold text-slate-900">
                            {entry.partyName}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-700">
                            {entry.sourceType === 'invoice_payment' ? (
                              <span>فاکتور: {entry.invoiceTitle}</span>
                            ) : (
                              <span>چک مستقل</span>
                            )}
                            {entry.note && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {entry.note}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-slate-800">
                            <div>{entry.methodLabel}</div>
                            {entry.bankAccountName && (
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {entry.bankAccountName}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums text-slate-600">
                            {entry.referenceNumber || '—'}
                          </td>
                          <td className="px-3.5 py-2.5 text-slate-600">
                            {entry.projectName}
                          </td>
                          <td
                            className={`px-3.5 py-2.5 font-extrabold tabular-nums whitespace-nowrap ${
                              entry.direction === 'inflow'
                                ? 'text-emerald-800'
                                : 'text-rose-800'
                            }`}
                          >
                            {entry.direction === 'inflow' ? '+' : '−'}
                            {formatCurrencyValue(entry.amount, builderCurrency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'balance_log' && (
        <BalanceLogPanel
          currency={builderCurrency}
          bankAccounts={bankAccounts}
          cashBalance={cashBalance}
        />
      )}

      {/* Modals */}
      <BankAccountFormModal
        open={accountModalOpen}
        currency={builderCurrency}
        initialAccount={editingAccount}
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccount(null);
        }}
        onSave={async (payload) => {
          if (editingAccount) {
            return updateBankAccount(editingAccount.id, payload);
          }
          const created = await createBankAccount(payload);
          return Boolean(created);
        }}
      />

      <TreasuryCashBalanceModal
        open={cashModalOpen}
        currentBalance={cashBalance}
        bankAccounts={bankAccounts}
        initialAccountId={adjustingAccountId}
        currency={builderCurrency}
        onClose={() => {
          setCashModalOpen(false);
          setAdjustingAccountId(null);
        }}
        onSave={updateCashBalance}
      />

      <CheckFormModal
        open={checkModalOpen}
        projects={projects}
        counterparties={counterparties}
        bankAccounts={bankAccounts}
        categorySuggestions={categorySuggestions}
        currency={builderCurrency}
        initialCheck={editingCheck}
        onClose={() => {
          setCheckModalOpen(false);
          setEditingCheck(null);
        }}
        onSave={async (payload) => {
          if (editingCheck) {
            return updateCheck(editingCheck.id, payload);
          }
          const created = await createCheck(payload);
          return Boolean(created);
        }}
      />

      <CheckStatusModal
        open={Boolean(statusCheck)}
        check={statusCheck}
        currentBalance={cashBalance}
        bankAccounts={bankAccounts}
        currency={builderCurrency}
        onClose={() => setStatusCheck(null)}
        onSave={updateCheck}
      />

      <InvoiceFormModal
        open={invoiceModalOpen}
        projects={projects}
        counterparties={counterparties}
        currency={builderCurrency}
        initialInvoice={editingInvoice}
        onClose={() => {
          setInvoiceModalOpen(false);
          setEditingInvoice(null);
        }}
        onSave={async (payload) => {
          if (editingInvoice) {
            return updateInvoice(editingInvoice.id, payload);
          }
          const created = await createInvoice(payload);
          return Boolean(created);
        }}
      />

      <InvoicePaymentModal
        open={Boolean(payingInvoice)}
        invoice={payingInvoice}
        checks={checks}
        bankAccounts={bankAccounts}
        currentBalance={cashBalance}
        currency={builderCurrency}
        onClose={() => setPayingInvoice(null)}
        onSave={addInvoicePayment}
      />

      {lightboxState && (
        <ImageLightboxModal
          open={true}
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          title={lightboxState.title}
          dateJalali={lightboxState.dateJalali}
          amount={lightboxState.amount}
          currency={builderCurrency}
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
}
