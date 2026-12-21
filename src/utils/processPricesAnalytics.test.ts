import assert from 'node:assert/strict';
import test from 'node:test';
import type { ExpenseItem } from '../types/app';
import type { WorkflowActivity } from './executiveAssistant';
import { computeProjectPricesReport } from './processPricesAnalytics';

function makeActivity(overrides: Partial<WorkflowActivity> & { key: string; title: string }): WorkflowActivity {
  return {
    phaseLabel: 'فاز ۱',
    status: 'in_progress',
    ownerName: 'سرپرست',
    defaultDurationDays: 5,
    estimatedDurationDays: 5,
    durationBasis: '',
    durationConfidence: 'medium',
    estimatedCost: null,
    costBasis: '',
    plannedStartDateJalali: '1405/01/10',
    plannedEndDateJalali: '1405/01/15',
    actualStartDateJalali: '',
    actualEndDateJalali: '',
    forecastEndDateJalali: '',
    dependencies: [],
    conditionTag: '',
    conditionRule: '',
    reminderRule: {
      enabled: false,
      leadDaysBeforeEnd: 2,
      reminderDateJalali: '',
      label: '',
      status: 'open',
      supersededReason: '',
      previousReminderDates: [],
    },
    sensitiveGate: {
      required: false,
      type: null,
      approved: false,
      approvedByName: '',
      approvedAt: '',
      evidenceNote: '',
    },
    origin: 'base_template',
    addedReason: '',
    sourceReportId: null,
    isSafetyMandatory: false,
    suggestedFromExperienceOnly: false,
    reverted: false,
    ...overrides,
  };
}

function makeExpense(overrides: Partial<ExpenseItem> & { id: number; baseAmount: number }): ExpenseItem {
  return {
    projectId: 1,
    categoryId: 1,
    categoryName: 'مصالح',
    subcategory: '',
    dateJalali: '1405/01/12',
    title: 'خرید مصالح',
    overridePercent: null,
    source: 'جزئیات',
    entryMode: 'detailed',
    unitType: 'service',
    quantity: 1,
    itemCount: null,
    weightUnit: null,
    unitPrice: overrides.baseAmount,
    description: '',
    images: [],
    ...overrides,
  };
}

test('computeProjectPricesReport aggregates per-step expenses, unlinked, and orphaned totals accurately', () => {
  const activities = [
    makeActivity({ key: 'excavation', title: 'گودبرداری', phaseLabel: 'آماده‌سازی', estimatedCost: 100_000_000 }),
    makeActivity({ key: 'foundation', title: 'فونداسیون', phaseLabel: 'سازه', estimatedCost: 300_000_000 }),
    makeActivity({ key: 'facade', title: 'نما', phaseLabel: 'نازک‌کاری', estimatedCost: null }),
  ];

  const expenses = [
    makeExpense({ id: 1, baseAmount: 120_000_000, processStepKey: 'excavation', processStepTitle: 'گودبرداری', dateJalali: '1405/01/15' }),
    makeExpense({ id: 2, baseAmount: 80_000_000, processStepKey: 'foundation', processStepTitle: 'فونداسیون', dateJalali: '1405/01/20' }),
    makeExpense({ id: 3, baseAmount: 50_000_000, processStepKey: 'foundation', processStepTitle: 'فونداسیون', source: 'دستی', entryMode: 'general', unitType: null, dateJalali: '1405/01/22' }),
    makeExpense({ id: 4, baseAmount: 25_000_000, processStepKey: 'deleted_step', processStepTitle: 'مرحله قدیمی' }),
    makeExpense({ id: 5, baseAmount: 15_000_000, processStepKey: null }),
  ];

  const report = computeProjectPricesReport({ activities, expenses });

  assert.equal(report.totalLinkedStepExpense, 250_000_000);
  assert.equal(report.totalOrphanedStepExpense, 25_000_000);
  assert.equal(report.totalAllStepsExpense, 275_000_000);
  assert.equal(report.totalUnlinkedExpense, 15_000_000);
  assert.equal(report.grandTotalExpense, 290_000_000);

  const exc = report.rows.find((r) => r.key === 'excavation')!;
  assert.equal(exc.actualExpenseTotal, 120_000_000);
  assert.equal(exc.varianceAmount, 20_000_000);
  assert.equal(exc.varianceStatus, 'over');
  assert.equal(exc.shareOfStepsTotalPercent, 48);

  const fnd = report.rows.find((r) => r.key === 'foundation')!;
  assert.equal(fnd.actualExpenseTotal, 130_000_000);
  assert.equal(fnd.detailedCount, 1);
  assert.equal(fnd.generalCount, 1);
  assert.equal(fnd.varianceAmount, -170_000_000);
  assert.equal(fnd.varianceStatus, 'under');
  // Sorted newest first
  assert.equal(fnd.expenses[0].id, 3);
  assert.equal(fnd.expenses[1].id, 2);

  const fac = report.rows.find((r) => r.key === 'facade')!;
  assert.equal(fac.varianceStatus, 'no_estimate');
  assert.equal(fac.actualExpenseTotal, 0);

  assert.equal(report.overBudgetCount, 1);
  assert.equal(report.underBudgetCount, 1);
  assert.equal(report.stepsWithEstimateCount, 2);
  assert.equal(report.totalEstimatedCost, 400_000_000);
  assert.equal(report.estimatedStepsActualTotal, 250_000_000);
  assert.equal(report.estimatedStepsVarianceAmount, -150_000_000);
  assert.equal(report.topSpendingSteps[0].key, 'foundation');
  assert.equal(report.overBudgetSteps[0].key, 'excavation');
  assert.equal(report.phaseBreakdown.length, 3);
  assert.equal(report.orphanedExpenses.length, 1);
  assert.equal(report.unlinkedExpenses.length, 1);
});

test('computeProjectPricesReport handles empty workflow and expenses safely', () => {
  const report = computeProjectPricesReport({ activities: [], expenses: [] });
  assert.equal(report.grandTotalExpense, 0);
  assert.equal(report.rows.length, 0);
  assert.equal(report.estimatedStepsVarianceAmount, null);
  assert.equal(report.estimatedStepsVariancePercent, null);
  assert.equal(report.topSpendingSteps.length, 0);
});
