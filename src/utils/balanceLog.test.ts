import test from 'node:test';
import assert from 'node:assert/strict';
import type { BalanceLogEntry } from '../types/app';
import {
  BALANCE_LOG_SOURCE_OPTIONS,
  computeBalanceDeltaSnapshot,
  filterBalanceLogs,
  getBalanceLogSourceLabel,
  summarizeBalanceLogs,
} from './balanceLog';

test('computeBalanceDeltaSnapshot rounds accurately and detects negligible noise', () => {
  const inc = computeBalanceDeltaSnapshot(1_000_000_000, 1_350_000_000);
  assert.equal(inc.previousBalance, 1_000_000_000);
  assert.equal(inc.newBalance, 1_350_000_000);
  assert.equal(inc.delta, 350_000_000);
  assert.equal(inc.hasChange, true);

  const dec = computeBalanceDeltaSnapshot(500_000_000, 420_000_000);
  assert.equal(dec.delta, -80_000_000);
  assert.equal(dec.hasChange, true);

  const unchanged = computeBalanceDeltaSnapshot(100, 100.004);
  assert.equal(unchanged.hasChange, false);
});

test('filterBalanceLogs and summarizeBalanceLogs handle source, bank account, search, and net sums', () => {
  const entries: BalanceLogEntry[] = [
    {
      id: 3,
      userId: 1,
      source: 'project_sale',
      delta: 200_000_000,
      previousBalance: 100_000_000,
      newBalance: 300_000_000,
      bankAccountId: 1,
      bankAccountName: 'جاری ملت',
      referenceType: 'order',
      referenceId: 14,
      projectId: 2,
      projectName: 'برج سرو',
      partyName: 'علی رضایی',
      actorName: 'مدیر',
      description: 'فروش واحد ۲ قرارداد #14',
      dateJalali: '1405/09/10',
    },
    {
      id: 2,
      userId: 1,
      source: 'check_cleared',
      delta: -50_000_000,
      previousBalance: 150_000_000,
      newBalance: 100_000_000,
      bankAccountId: 2,
      bankAccountName: 'تجارت',
      referenceType: 'check',
      referenceId: 9,
      projectId: null,
      projectName: '',
      partyName: 'فولاد کاوه',
      actorName: 'حسابدار',
      description: 'پاس شدن چک صادره #9',
      dateJalali: '1405/09/09',
    },
    {
      id: 1,
      userId: 1,
      source: 'manual_adjust',
      delta: 150_000_000,
      previousBalance: 0,
      newBalance: 150_000_000,
      bankAccountId: 1,
      bankAccountName: 'جاری ملت',
      referenceType: 'manual',
      referenceId: null,
      projectId: null,
      projectName: '',
      partyName: '',
      actorName: 'مدیر',
      description: 'شارژ اولیه صندوق',
      dateJalali: '1405/09/01',
    },
  ];

  assert.ok(BALANCE_LOG_SOURCE_OPTIONS.length >= 11);
  assert.equal(getBalanceLogSourceLabel('project_sale'), 'فروش واحد / سهم');

  const onlySales = filterBalanceLogs(entries, { source: 'project_sale' });
  assert.equal(onlySales.length, 1);
  assert.equal(onlySales[0].id, 3);

  const byBank = filterBalanceLogs(entries, { bankAccountId: 1 });
  assert.equal(byBank.length, 2);

  const bySearch = filterBalanceLogs(entries, { search: 'فولاد' });
  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].id, 2);

  const summary = summarizeBalanceLogs(entries);
  assert.equal(summary.count, 3);
  assert.equal(summary.totalInflow, 350_000_000);
  assert.equal(summary.totalOutflow, 50_000_000);
  assert.equal(summary.netDelta, 300_000_000);
});
