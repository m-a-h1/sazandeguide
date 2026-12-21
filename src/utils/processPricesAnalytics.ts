import type { ExpenseItem } from '../types/app';
import type {
  WorkflowActivity,
  WorkflowActivityStatus,
} from './executiveAssistant';

export type BudgetVarianceStatus =
  | 'over'
  | 'under'
  | 'on_budget'
  | 'no_estimate';

export interface StepPriceRow {
  key: string;
  title: string;
  phaseLabel: string;
  status: WorkflowActivityStatus;
  ownerName: string;
  estimatedCost: number | null;
  costBasis: string;
  actualExpenseTotal: number;
  detailedExpenseTotal: number;
  generalExpenseTotal: number;
  expenseCount: number;
  detailedCount: number;
  generalCount: number;
  expenses: ExpenseItem[];
  shareOfStepsTotalPercent: number;
  shareOfGrandTotalPercent: number;
  varianceAmount: number | null;
  variancePercent: number | null;
  varianceStatus: BudgetVarianceStatus;
}

export interface PhasePriceSummary {
  phaseLabel: string;
  stepCount: number;
  estimatedTotal: number;
  actualTotal: number;
  expenseCount: number;
  shareOfStepsTotalPercent: number;
}

export interface ProjectPricesReport {
  rows: StepPriceRow[];
  orphanedExpenses: ExpenseItem[];
  unlinkedExpenses: ExpenseItem[];
  totalLinkedStepExpense: number;
  totalOrphanedStepExpense: number;
  totalAllStepsExpense: number;
  totalUnlinkedExpense: number;
  grandTotalExpense: number;
  totalEstimatedCost: number;
  estimatedStepsActualTotal: number;
  estimatedStepsVarianceAmount: number | null;
  estimatedStepsVariancePercent: number | null;
  stepsWithEstimateCount: number;
  stepsWithExpenseCount: number;
  overBudgetCount: number;
  underBudgetCount: number;
  onBudgetCount: number;
  maxStepExpense: number;
  topSpendingSteps: StepPriceRow[];
  overBudgetSteps: StepPriceRow[];
  phaseBreakdown: PhasePriceSummary[];
}

function compareExpensesNewestFirst(a: ExpenseItem, b: ExpenseItem): number {
  const dateDiff = (b.dateJalali || '').localeCompare(a.dateJalali || '');
  if (dateDiff !== 0) return dateDiff;
  return b.id - a.id;
}

function safeAmount(exp: ExpenseItem): number {
  return typeof exp.baseAmount === 'number' && Number.isFinite(exp.baseAmount)
    ? exp.baseAmount
    : 0;
}

function isDetailed(exp: ExpenseItem): boolean {
  return exp.entryMode === 'detailed' || exp.source === 'جزئیات' || Boolean(exp.unitType);
}

export function computeProjectPricesReport(params: {
  activities: WorkflowActivity[];
  expenses: ExpenseItem[];
}): ProjectPricesReport {
  const { activities, expenses } = params;

  const activeActivities = activities.filter((a) => !a.reverted);
  const activeKeySet = new Set(activeActivities.map((a) => a.key));

  const expensesByStepKey = new Map<string, ExpenseItem[]>();
  const orphanedExpenses: ExpenseItem[] = [];
  const unlinkedExpenses: ExpenseItem[] = [];

  for (const exp of expenses) {
    const key =
      typeof exp.processStepKey === 'string' && exp.processStepKey.trim()
        ? exp.processStepKey.trim()
        : null;
    if (!key) {
      unlinkedExpenses.push(exp);
      continue;
    }
    if (!activeKeySet.has(key)) {
      orphanedExpenses.push(exp);
      continue;
    }
    const list = expensesByStepKey.get(key) ?? [];
    list.push(exp);
    expensesByStepKey.set(key, list);
  }

  orphanedExpenses.sort(compareExpensesNewestFirst);
  unlinkedExpenses.sort(compareExpensesNewestFirst);

  const totalOrphanedStepExpense = orphanedExpenses.reduce(
    (sum, e) => sum + safeAmount(e),
    0
  );
  const totalUnlinkedExpense = unlinkedExpenses.reduce(
    (sum, e) => sum + safeAmount(e),
    0
  );

  // First pass: calculate per-step sums
  const rawRows = activeActivities
    .filter(
      (a) => a.status !== 'skipped' || (expensesByStepKey.get(a.key)?.length ?? 0) > 0
    )
    .map((act) => {
      const linked = [...(expensesByStepKey.get(act.key) ?? [])].sort(
        compareExpensesNewestFirst
      );
      let actualExpenseTotal = 0;
      let detailedExpenseTotal = 0;
      let generalExpenseTotal = 0;
      let detailedCount = 0;
      let generalCount = 0;

      for (const exp of linked) {
        const amt = safeAmount(exp);
        actualExpenseTotal += amt;
        if (isDetailed(exp)) {
          detailedExpenseTotal += amt;
          detailedCount += 1;
        } else {
          generalExpenseTotal += amt;
          generalCount += 1;
        }
      }

      const estimatedCost =
        typeof act.estimatedCost === 'number' &&
        Number.isFinite(act.estimatedCost) &&
        act.estimatedCost > 0
          ? act.estimatedCost
          : null;

      let varianceAmount: number | null = null;
      let variancePercent: number | null = null;
      let varianceStatus: BudgetVarianceStatus = 'no_estimate';

      if (estimatedCost !== null) {
        varianceAmount = actualExpenseTotal - estimatedCost;
        variancePercent =
          estimatedCost > 0
            ? Math.round((varianceAmount / estimatedCost) * 1000) / 10
            : null;
        if (varianceAmount > 0) {
          varianceStatus = 'over';
        } else if (varianceAmount < 0) {
          varianceStatus = 'under';
        } else {
          varianceStatus = 'on_budget';
        }
      }

      return {
        key: act.key,
        title: act.title,
        phaseLabel: act.phaseLabel?.trim() || 'سایر مراحل',
        status: act.status,
        ownerName: act.ownerName?.trim() || '',
        estimatedCost,
        costBasis: act.costBasis?.trim() || '',
        actualExpenseTotal,
        detailedExpenseTotal,
        generalExpenseTotal,
        expenseCount: linked.length,
        detailedCount,
        generalCount,
        expenses: linked,
        varianceAmount,
        variancePercent,
        varianceStatus,
      };
    });

  const totalLinkedStepExpense = rawRows.reduce(
    (sum, r) => sum + r.actualExpenseTotal,
    0
  );
  const totalAllStepsExpense = totalLinkedStepExpense + totalOrphanedStepExpense;
  const grandTotalExpense = totalAllStepsExpense + totalUnlinkedExpense;

  const rows: StepPriceRow[] = rawRows.map((r) => ({
    ...r,
    shareOfStepsTotalPercent:
      totalLinkedStepExpense > 0
        ? Math.round((r.actualExpenseTotal / totalLinkedStepExpense) * 1000) / 10
        : 0,
    shareOfGrandTotalPercent:
      grandTotalExpense > 0
        ? Math.round((r.actualExpenseTotal / grandTotalExpense) * 1000) / 10
        : 0,
  }));

  let totalEstimatedCost = 0;
  let estimatedStepsActualTotal = 0;
  let stepsWithEstimateCount = 0;
  let stepsWithExpenseCount = 0;
  let overBudgetCount = 0;
  let underBudgetCount = 0;
  let onBudgetCount = 0;
  let maxStepExpense = 0;

  const phaseMap = new Map<
    string,
    { stepCount: number; estimatedTotal: number; actualTotal: number; expenseCount: number }
  >();

  for (const row of rows) {
    if (row.expenseCount > 0) stepsWithExpenseCount += 1;
    if (row.actualExpenseTotal > maxStepExpense) {
      maxStepExpense = row.actualExpenseTotal;
    }
    if (row.estimatedCost !== null) {
      stepsWithEstimateCount += 1;
      totalEstimatedCost += row.estimatedCost;
      estimatedStepsActualTotal += row.actualExpenseTotal;
      if (row.varianceStatus === 'over') overBudgetCount += 1;
      else if (row.varianceStatus === 'under') underBudgetCount += 1;
      else if (row.varianceStatus === 'on_budget') onBudgetCount += 1;
    }

    const phase = phaseMap.get(row.phaseLabel) ?? {
      stepCount: 0,
      estimatedTotal: 0,
      actualTotal: 0,
      expenseCount: 0,
    };
    phase.stepCount += 1;
    phase.estimatedTotal += row.estimatedCost ?? 0;
    phase.actualTotal += row.actualExpenseTotal;
    phase.expenseCount += row.expenseCount;
    phaseMap.set(row.phaseLabel, phase);
  }

  const estimatedStepsVarianceAmount =
    stepsWithEstimateCount > 0
      ? estimatedStepsActualTotal - totalEstimatedCost
      : null;
  const estimatedStepsVariancePercent =
    totalEstimatedCost > 0 && estimatedStepsVarianceAmount !== null
      ? Math.round((estimatedStepsVarianceAmount / totalEstimatedCost) * 1000) / 10
      : null;

  const topSpendingSteps = rows
    .filter((r) => r.actualExpenseTotal > 0)
    .sort((a, b) => b.actualExpenseTotal - a.actualExpenseTotal)
    .slice(0, 5);

  const overBudgetSteps = rows
    .filter((r) => r.varianceStatus === 'over' && (r.varianceAmount ?? 0) > 0)
    .sort((a, b) => (b.varianceAmount ?? 0) - (a.varianceAmount ?? 0))
    .slice(0, 5);

  const phaseBreakdown: PhasePriceSummary[] = Array.from(phaseMap.entries()).map(
    ([phaseLabel, data]) => ({
      phaseLabel,
      ...data,
      shareOfStepsTotalPercent:
        totalLinkedStepExpense > 0
          ? Math.round((data.actualTotal / totalLinkedStepExpense) * 1000) / 10
          : 0,
    })
  );

  return {
    rows,
    orphanedExpenses,
    unlinkedExpenses,
    totalLinkedStepExpense,
    totalOrphanedStepExpense,
    totalAllStepsExpense,
    totalUnlinkedExpense,
    grandTotalExpense,
    totalEstimatedCost,
    estimatedStepsActualTotal,
    estimatedStepsVarianceAmount,
    estimatedStepsVariancePercent,
    stepsWithEstimateCount,
    stepsWithExpenseCount,
    overBudgetCount,
    underBudgetCount,
    onBudgetCount,
    maxStepExpense,
    topSpendingSteps,
    overBudgetSteps,
    phaseBreakdown,
  };
}
