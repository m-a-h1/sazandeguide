import type { BalanceLogEntry, BalanceLogSource } from '../types/app';

export const BALANCE_LOG_SOURCE_LABELS: Record<BalanceLogSource, string> = {
  project_sale: 'فروش واحد / سهم',
  project_sale_reversal: 'برگشت / لغو فروش',
  check_cleared: 'وصول / پاس شدن چک',
  check_reversed: 'برگشت / لغو / حذف چک',
  invoice_payment: 'پرداخت فاکتور',
  invoice_reversal: 'بازگشت پرداخت فاکتور',
  manual_set: 'تنظیم مستقیم موجودی',
  manual_adjust: 'اصلاح دستی موجودی',
  bank_account_create: 'افزودن حساب بانکی',
  bank_account_update: 'ویرایش موجودی حساب',
  bank_account_delete: 'حذف حساب بانکی',
};

export const BALANCE_LOG_SOURCE_OPTIONS: Array<{
  value: BalanceLogSource;
  label: string;
}> = (
  Object.entries(BALANCE_LOG_SOURCE_LABELS) as Array<[BalanceLogSource, string]>
).map(([value, label]) => ({ value, label }));

export function getBalanceLogSourceLabel(source: BalanceLogSource): string {
  return BALANCE_LOG_SOURCE_LABELS[source] ?? source;
}

export function roundBalanceAmount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function computeBalanceDeltaSnapshot(
  previousBalance: number,
  newBalance: number
): {
  previousBalance: number;
  newBalance: number;
  delta: number;
  hasChange: boolean;
} {
  const prev = roundBalanceAmount(previousBalance);
  const next = roundBalanceAmount(newBalance);
  const delta = roundBalanceAmount(next - prev);
  return {
    previousBalance: prev,
    newBalance: next,
    delta,
    hasChange: Math.abs(delta) >= 0.01,
  };
}

export function filterBalanceLogs(
  entries: BalanceLogEntry[],
  filters: {
    source?: BalanceLogSource | 'all';
    search?: string;
    bankAccountId?: number | null;
  }
): BalanceLogEntry[] {
  const source = filters.source ?? 'all';
  const query = (filters.search ?? '').trim().toLowerCase();
  const bankId =
    typeof filters.bankAccountId === 'number' && filters.bankAccountId > 0
      ? filters.bankAccountId
      : null;

  return entries.filter((entry) => {
    if (source !== 'all' && entry.source !== source) return false;
    if (bankId !== null && entry.bankAccountId !== bankId) return false;
    if (!query) return true;
    const haystack = [
      entry.description,
      entry.partyName,
      entry.projectName,
      entry.bankAccountName,
      entry.actorName,
      getBalanceLogSourceLabel(entry.source),
      entry.dateJalali,
      entry.referenceId ? `#${entry.referenceId}` : '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function summarizeBalanceLogs(entries: BalanceLogEntry[]): {
  count: number;
  totalInflow: number;
  totalOutflow: number;
  netDelta: number;
} {
  let totalInflow = 0;
  let totalOutflow = 0;
  for (const e of entries) {
    if (e.delta > 0) totalInflow += e.delta;
    else if (e.delta < 0) totalOutflow += Math.abs(e.delta);
  }
  const inflow = roundBalanceAmount(totalInflow);
  const outflow = roundBalanceAmount(totalOutflow);
  return {
    count: entries.length,
    totalInflow: inflow,
    totalOutflow: outflow,
    netDelta: roundBalanceAmount(inflow - outflow),
  };
}
