'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type {
  BalanceLogEntry,
  BalanceLogSource,
  BankAccount,
  ProjectCurrency,
} from '../types/app';
import {
  BALANCE_LOG_SOURCE_OPTIONS,
  filterBalanceLogs,
  getBalanceLogSourceLabel,
  summarizeBalanceLogs,
} from '../utils/balanceLog';
import { formatJalaliDisplay } from '../utils/jalali';
import { formatCurrencyValue, formatNumberFa } from '../utils/pricing';

interface BalanceLogPanelProps {
  currency: ProjectCurrency;
  bankAccounts: BankAccount[];
  cashBalance: number;
}

function formatTimeFa(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function BalanceLogPanel({
  currency,
  bankAccounts,
  cashBalance,
}: BalanceLogPanelProps) {
  const { getAuthHeaders } = useAuth();
  const [logs, setLogs] = useState<BalanceLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | BalanceLogSource>('all');
  const [bankFilter, setBankFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/treasury/balance-logs?limit=250', {
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'دریافت گزارش تغییرات موجودی انجام نشد.');
        return;
      }
      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch {
      setError('خطای ارتباط در دریافت گزارش تغییرات موجودی.');
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs, cashBalance]);

  useEffect(() => {
    const onSync = () => {
      void fetchLogs();
    };
    window.addEventListener('treasury:sync', onSync);
    return () => window.removeEventListener('treasury:sync', onSync);
  }, [fetchLogs]);

  const filtered = useMemo(
    () =>
      filterBalanceLogs(logs, {
        source: sourceFilter,
        bankAccountId: bankFilter !== 'all' ? Number(bankFilter) : null,
        search,
      }),
    [logs, sourceFilter, bankFilter, search]
  );

  const summary = useMemo(() => summarizeBalanceLogs(filtered), [filtered]);

  return (
    <div className="space-y-4">
      {/* Summary Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
          <div className="text-[11px] font-medium text-emerald-800">
            جمع افزایش‌ها ({formatNumberFa(filtered.filter((l) => l.delta > 0).length)} مورد)
          </div>
          <div className="mt-1 text-base font-extrabold text-emerald-900 tabular-nums">
            +{formatCurrencyValue(summary.totalInflow, currency)}
          </div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3">
          <div className="text-[11px] font-medium text-rose-800">
            جمع کاهش‌ها ({formatNumberFa(filtered.filter((l) => l.delta < 0).length)} مورد)
          </div>
          <div className="mt-1 text-base font-extrabold text-rose-900 tabular-nums">
            −{formatCurrencyValue(summary.totalOutflow, currency)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] font-medium text-slate-500">
            خالص تغییر در فیلتر فعلی
          </div>
          <div
            className={`mt-1 text-base font-extrabold tabular-nums ${
              summary.netDelta >= 0 ? 'text-emerald-900' : 'text-rose-900'
            }`}
          >
            {summary.netDelta > 0 ? '+' : ''}
            {formatCurrencyValue(summary.netDelta, currency)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجو در شرح، پروژه، خریدار، حساب یا کاربر..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-9 pl-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>
        <select
          value={sourceFilter}
          onChange={(e) =>
            setSourceFilter(e.target.value as 'all' | BalanceLogSource)
          }
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
        >
          <option value="all">همه منابع تغییر</option>
          {BALANCE_LOG_SOURCE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {bankAccounts.length > 0 && (
          <select
            value={bankFilter}
            onChange={(e) => setBankFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-slate-900 focus:outline-none"
          >
            <option value="all">همه حساب‌های بانکی</option>
            {bankAccounts.map((acc) => (
              <option key={acc.id} value={String(acc.id)}>
                {acc.title}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={() => void fetchLogs()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>بروزرسانی</span>
        </button>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <History className="h-4 w-4 text-slate-500" />
            <span>تاریخچه تغییرات موجودی ({formatNumberFa(filtered.length)} رکورد)</span>
          </div>
        </div>

        {error ? (
          <div className="p-6 text-center text-xs text-rose-700">{error}</div>
        ) : loading && logs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            در حال بارگذاری گزارش تغییرات موجودی...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            هنوز تغییری مطابق فیلتر انتخاب‌شده در موجودی ثبت نشده است.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">تاریخ</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">منبع</th>
                  <th className="px-3.5 py-2.5">شرح و جزئیات</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">حساب بانکی</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">تغییر</th>
                  <th className="px-3.5 py-2.5 whitespace-nowrap">موجودی قبل → بعد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((entry) => {
                  const isPositive = entry.delta > 0;
                  const timeStr = formatTimeFa(entry.createdAt);
                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-slate-700">
                        <div>{formatJalaliDisplay(entry.dateJalali)}</div>
                        {timeStr && (
                          <div className="text-[10px] text-slate-400">{timeStr}</div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${
                            isPositive
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-rose-50 text-rose-800 border border-rose-200'
                          }`}
                        >
                          {getBalanceLogSourceLabel(entry.source)}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium text-slate-900">
                          {entry.description}
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] text-slate-500">
                          {entry.projectName && <span>پروژه: {entry.projectName}</span>}
                          {entry.partyName && <span>طرف‌حساب: {entry.partyName}</span>}
                          {entry.actorName && <span>ثبت‌کننده: {entry.actorName}</span>}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-600">
                        {entry.bankAccountName || 'صندوق نقدی'}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 whitespace-nowrap font-extrabold tabular-nums ${
                          isPositive ? 'text-emerald-800' : 'text-rose-800'
                        }`}
                      >
                        {isPositive ? '+' : '−'}
                        {formatCurrencyValue(Math.abs(entry.delta), currency)}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums text-[11px] text-slate-600">
                        <span>{formatCurrencyValue(entry.previousBalance, currency)}</span>
                        <span className="mx-1.5 text-slate-400">←</span>
                        <span className="font-bold text-slate-900">
                          {formatCurrencyValue(entry.newBalance, currency)}
                        </span>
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
  );
}
