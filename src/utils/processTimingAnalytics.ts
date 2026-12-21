import {
  DEFAULT_WORK_WEEKDAYS,
  isWorkingDayJalali,
  type WorkflowActivity,
  type WorkflowActivityStatus,
} from './executiveAssistant';
import { addDaysToJalali, diffJalaliDays, parseJalaliDate } from './jalali';

export type ScheduleHealth = 'ahead' | 'behind' | 'on_track' | 'unknown';

export type DelayCauseKind =
  | 'none'
  | 'self_duration'
  | 'dependency'
  | 'self_and_dependency'
  | 'late_start'
  | 'overdue';

export interface StepTimingRow {
  key: string;
  title: string;
  phaseLabel: string;
  status: WorkflowActivityStatus;
  ownerName: string;
  estimatedDays: number | null;
  actualOrElapsedDays: number | null;
  isElapsedOnly: boolean;
  durationDeltaDays: number | null;
  plannedStartDateJalali: string;
  plannedEndDateJalali: string;
  actualStartDateJalali: string;
  actualEndDateJalali: string;
  effectiveEndDateJalali: string;
  varianceDays: number | null;
  isOverdueEstimate: boolean;
  health: ScheduleHealth;
  causeKind: DelayCauseKind;
  causeSummary: string;
  primaryBlockerKey: string | null;
  primaryBlockerTitle: string;
  inheritedDelayDays: number;
  selfDelayDays: number;
  dependencies: string[];
  estimatedCost: number | null;
}

export interface ProjectTimingReport {
  totalSteps: number;
  completedSteps: number;
  inProgressSteps: number;
  aheadCount: number;
  behindCount: number;
  onTrackCount: number;
  unknownCount: number;
  missingDataCount: number;
  completionPct: number;
  plannedStartDateJalali: string;
  actualStartDateJalali: string;
  plannedEndDateJalali: string;
  projectedEndDateJalali: string;
  totalPlannedWorkingDays: number | null;
  totalProjectedWorkingDays: number | null;
  totalPlannedCalendarDays: number | null;
  sumEstimatedStepDays: number;
  sumActualStepDays: number;
  stepsWithActualDurationCount: number;
  projectVarianceDays: number | null;
  projectStatus: ScheduleHealth;
  topDelayContributors: StepTimingRow[];
  topAheadContributors: StepTimingRow[];
  rows: StepTimingRow[];
}

/**
 * Signed working-day delta between two Jalali dates:
 * - Positive: targetJalali is AFTER baseJalali (e.g. behind/late)
 * - Negative: targetJalali is BEFORE baseJalali (e.g. ahead/early)
 * - 0: same date (or no working days in between)
 */
export function diffWorkingDaysJalali(
  baseJalali: string,
  targetJalali: string,
  workWeekdays: number[] = DEFAULT_WORK_WEEKDAYS,
  holidayDatesJalali: string[] = []
): number | null {
  const b = parseJalaliDate(baseJalali);
  const t = parseJalaliDate(targetJalali);
  if (!b.valid || !t.valid || !b.normalized || !t.normalized) return null;
  if (b.normalized === t.normalized) return 0;

  const calDiff = diffJalaliDays(b.normalized, t.normalized);
  if (calDiff === null) return null;
  if (Math.abs(calDiff) > 2500) {
    // Guard extreme ranges safely
    return calDiff;
  }

  const dir = calDiff > 0 ? 1 : -1;
  let current = b.normalized;
  let count = 0;
  for (let i = 0; i < Math.abs(calDiff); i++) {
    const next = addDaysToJalali(current, dir);
    if (!next) break;
    current = next;
    if (isWorkingDayJalali(current, workWeekdays, holidayDatesJalali)) {
      count += 1;
    }
  }
  return dir * count;
}

/**
 * Inclusive working-day duration matching computeWorkflowSchedule:
 * start === end on a working day -> 1 day.
 */
export function workingDaysSpanInclusive(
  startJalali: string,
  endJalali: string,
  workWeekdays: number[] = DEFAULT_WORK_WEEKDAYS,
  holidayDatesJalali: string[] = []
): number | null {
  const s = parseJalaliDate(startJalali);
  const e = parseJalaliDate(endJalali);
  if (!s.valid || !e.valid || !s.normalized || !e.normalized) return null;
  if (e.normalized < s.normalized) return 0;
  const calDiff = diffJalaliDays(s.normalized, e.normalized);
  if (calDiff === null || calDiff > 2500) return null;

  let current = s.normalized;
  let count = isWorkingDayJalali(current, workWeekdays, holidayDatesJalali) ? 1 : 0;
  for (let i = 0; i < calDiff; i++) {
    const next = addDaysToJalali(current, 1);
    if (!next) break;
    current = next;
    if (isWorkingDayJalali(current, workWeekdays, holidayDatesJalali)) {
      count += 1;
    }
  }
  return Math.max(1, count);
}

function normalizeValidDate(raw: string | undefined): string {
  if (!raw) return '';
  const p = parseJalaliDate(raw);
  return p.valid && p.normalized ? p.normalized : '';
}

function healthFromVariance(variance: number | null): ScheduleHealth {
  if (variance === null) return 'unknown';
  if (variance > 0) return 'behind';
  if (variance < 0) return 'ahead';
  return 'on_track';
}

export function computeProjectTimingReport(params: {
  activities: ReadonlyArray<WorkflowActivity>;
  todayJalali: string;
  workWeekdays?: number[];
  holidayDatesJalali?: string[];
}): ProjectTimingReport {
  const workWeekdays =
    params.workWeekdays && params.workWeekdays.length > 0
      ? params.workWeekdays
      : DEFAULT_WORK_WEEKDAYS;
  const holidays = params.holidayDatesJalali ?? [];
  const today = normalizeValidDate(params.todayJalali) || params.todayJalali;

  const active = params.activities.filter(
    (a) => !a.reverted && a.status !== 'skipped'
  );

  // First pass: compute raw dates, durations, and end variance for every step
  const rawByKey = new Map<string, StepTimingRow>();
  const rows: StepTimingRow[] = active.map((act) => {
    const plannedStart = normalizeValidDate(act.plannedStartDateJalali);
    const plannedEnd = normalizeValidDate(act.plannedEndDateJalali);
    const actualStart = normalizeValidDate(act.actualStartDateJalali);
    const actualEnd = normalizeValidDate(act.actualEndDateJalali);
    const forecastEnd = normalizeValidDate(act.forecastEndDateJalali);

    const estimatedDays =
      typeof act.estimatedDurationDays === 'number' &&
      Number.isFinite(act.estimatedDurationDays) &&
      act.estimatedDurationDays > 0
        ? Math.round(act.estimatedDurationDays)
        : typeof act.defaultDurationDays === 'number' &&
            Number.isFinite(act.defaultDurationDays) &&
            act.defaultDurationDays > 0
          ? Math.round(act.defaultDurationDays)
          : plannedStart && plannedEnd
            ? workingDaysSpanInclusive(plannedStart, plannedEnd, workWeekdays, holidays)
            : null;

    let actualOrElapsedDays: number | null = null;
    let isElapsedOnly = false;
    if (actualStart && actualEnd) {
      actualOrElapsedDays = workingDaysSpanInclusive(
        actualStart,
        actualEnd,
        workWeekdays,
        holidays
      );
    } else if (actualStart && act.status === 'in_progress' && today && today >= actualStart) {
      actualOrElapsedDays = workingDaysSpanInclusive(
        actualStart,
        today,
        workWeekdays,
        holidays
      );
      isElapsedOnly = true;
    }

    const durationDeltaDays =
      actualOrElapsedDays !== null && !isElapsedOnly && estimatedDays !== null
        ? actualOrElapsedDays - estimatedDays
        : null;

    let effectiveEnd = actualEnd || forecastEnd || plannedEnd;
    let varianceDays: number | null = null;
    let isOverdueEstimate = false;

    if (plannedEnd) {
      if (actualEnd) {
        varianceDays = diffWorkingDaysJalali(
          plannedEnd,
          actualEnd,
          workWeekdays,
          holidays
        );
      } else if (forecastEnd && forecastEnd !== plannedEnd) {
        varianceDays = diffWorkingDaysJalali(
          plannedEnd,
          forecastEnd,
          workWeekdays,
          holidays
        );
      } else if (
        act.status !== 'completed' &&
        today &&
        today > plannedEnd
      ) {
        varianceDays = diffWorkingDaysJalali(
          plannedEnd,
          today,
          workWeekdays,
          holidays
        );
        effectiveEnd = today;
        isOverdueEstimate = true;
      } else if (forecastEnd) {
        varianceDays = diffWorkingDaysJalali(
          plannedEnd,
          forecastEnd,
          workWeekdays,
          holidays
        );
      } else {
        varianceDays = 0;
      }
    }

    const row: StepTimingRow = {
      key: act.key,
      title: act.title,
      phaseLabel: act.phaseLabel || '',
      status: act.status,
      ownerName: act.ownerName || '',
      estimatedDays,
      actualOrElapsedDays,
      isElapsedOnly,
      durationDeltaDays,
      plannedStartDateJalali: plannedStart,
      plannedEndDateJalali: plannedEnd,
      actualStartDateJalali: actualStart,
      actualEndDateJalali: actualEnd,
      effectiveEndDateJalali: effectiveEnd,
      varianceDays,
      isOverdueEstimate,
      health: healthFromVariance(varianceDays),
      causeKind: 'none',
      causeSummary: '',
      primaryBlockerKey: null,
      primaryBlockerTitle: '',
      inheritedDelayDays: 0,
      selfDelayDays: 0,
      dependencies: [...act.dependencies],
      estimatedCost:
        typeof act.estimatedCost === 'number' && Number.isFinite(act.estimatedCost)
          ? act.estimatedCost
          : null,
    };
    rawByKey.set(row.key, row);
    return row;
  });

  // Second pass: attribute delay causes (own duration vs inherited from dependency vs late start/overdue)
  for (const row of rows) {
    const variance = row.varianceDays;
    if (variance === null) {
      row.causeSummary = 'تاریخ برنامه‌ای ثبت نشده است';
      continue;
    }
    if (variance < 0) {
      row.causeSummary = `${Math.abs(variance)} روز کاری جلوتر از برنامه`;
      continue;
    }
    if (variance === 0) {
      row.causeSummary = 'مطابق برنامه زمانی';
      continue;
    }

    // Find worst delayed parent dependency
    let worstParent: StepTimingRow | null = null;
    for (const depKey of row.dependencies) {
      const parent = rawByKey.get(depKey);
      if (parent && (parent.varianceDays ?? 0) > (worstParent?.varianceDays ?? 0)) {
        worstParent = parent;
      }
    }

    const parentDelay = Math.max(0, worstParent?.varianceDays ?? 0);
    const ownDurationOverrun = Math.max(0, row.durationDeltaDays ?? 0);

    if (ownDurationOverrun > 0 && parentDelay > 0 && worstParent) {
      row.causeKind = 'self_and_dependency';
      row.selfDelayDays = ownDurationOverrun;
      row.inheritedDelayDays = parentDelay;
      row.primaryBlockerKey = worstParent.key;
      row.primaryBlockerTitle = worstParent.title;
      row.causeSummary = `تأخیر خود مرحله (+${ownDurationOverrun} روز) و اثر پیش‌نیاز «${worstParent.title}» (+${parentDelay} روز)`;
    } else if (ownDurationOverrun > 0) {
      row.causeKind = 'self_duration';
      row.selfDelayDays = ownDurationOverrun;
      row.causeSummary = `طولانی‌تر شدن اجرای خود مرحله (+${ownDurationOverrun} روز بیشتر از تخمین)`;
    } else if (parentDelay > 0 && worstParent) {
      row.causeKind = 'dependency';
      row.inheritedDelayDays = parentDelay;
      row.selfDelayDays = Math.max(0, variance - parentDelay);
      row.primaryBlockerKey = worstParent.key;
      row.primaryBlockerTitle = worstParent.title;
      row.causeSummary =
        row.selfDelayDays > 0
          ? `منتقل‌شده از «${worstParent.title}» (+${parentDelay} روز) و تأخیر داخلی (+${row.selfDelayDays} روز)`
          : `منتقل‌شده از تأخیر پیش‌نیاز «${worstParent.title}» (+${parentDelay} روز)`;
    } else if (row.isOverdueEstimate) {
      row.causeKind = 'overdue';
      row.selfDelayDays = variance;
      row.causeSummary = `عبور از پایان برنامه‌ای بدون ثبت اتمام (${variance} روز تأخیر تا امروز)`;
    } else {
      row.causeKind = 'late_start';
      row.selfDelayDays = variance;
      row.causeSummary =
        row.actualStartDateJalali &&
        row.plannedStartDateJalali &&
        row.actualStartDateJalali > row.plannedStartDateJalali
          ? `شروع دیرتر از برنامه (${variance} روز عقب‌تر)`
          : `جابه‌جایی پیش‌بینی پایان (+${variance} روز عقب‌تر از برنامه)`;
    }
  }

  // Whole-project aggregations
  const plannedStarts = rows.map((r) => r.plannedStartDateJalali).filter(Boolean).sort();
  const actualStarts = rows.map((r) => r.actualStartDateJalali).filter(Boolean).sort();
  const plannedEnds = rows.map((r) => r.plannedEndDateJalali).filter(Boolean).sort();
  const projectedEnds = rows.map((r) => r.effectiveEndDateJalali).filter(Boolean).sort();

  const plannedStartDateJalali = plannedStarts[0] ?? '';
  const actualStartDateJalali = actualStarts[0] ?? '';
  const plannedEndDateJalali = plannedEnds[plannedEnds.length - 1] ?? '';
  const projectedEndDateJalali = projectedEnds[projectedEnds.length - 1] ?? '';

  const totalPlannedWorkingDays =
    plannedStartDateJalali && plannedEndDateJalali
      ? workingDaysSpanInclusive(
          plannedStartDateJalali,
          plannedEndDateJalali,
          workWeekdays,
          holidays
        )
      : null;

  const effectiveStartForProj = actualStartDateJalali || plannedStartDateJalali;
  const totalProjectedWorkingDays =
    effectiveStartForProj && projectedEndDateJalali
      ? workingDaysSpanInclusive(
          effectiveStartForProj,
          projectedEndDateJalali,
          workWeekdays,
          holidays
        )
      : null;

  const totalPlannedCalendarDays =
    plannedStartDateJalali && plannedEndDateJalali
      ? Math.max(1, (diffJalaliDays(plannedStartDateJalali, plannedEndDateJalali) ?? 0) + 1)
      : null;

  const projectVarianceDays =
    plannedEndDateJalali && projectedEndDateJalali
      ? diffWorkingDaysJalali(
          plannedEndDateJalali,
          projectedEndDateJalali,
          workWeekdays,
          holidays
        )
      : null;

  let aheadCount = 0;
  let behindCount = 0;
  let onTrackCount = 0;
  let unknownCount = 0;
  let missingDataCount = 0;
  let completedSteps = 0;
  let inProgressSteps = 0;
  let sumEstimatedStepDays = 0;
  let sumActualStepDays = 0;
  let stepsWithActualDurationCount = 0;

  for (const r of rows) {
    if (r.status === 'completed') completedSteps += 1;
    if (r.status === 'in_progress') inProgressSteps += 1;
    if (r.health === 'ahead') aheadCount += 1;
    else if (r.health === 'behind') behindCount += 1;
    else if (r.health === 'on_track') onTrackCount += 1;
    else unknownCount += 1;

    if (!r.plannedEndDateJalali || r.estimatedDays === null) {
      missingDataCount += 1;
    }
    if (r.estimatedDays !== null) {
      sumEstimatedStepDays += r.estimatedDays;
    }
    if (r.actualOrElapsedDays !== null) {
      sumActualStepDays += r.actualOrElapsedDays;
      stepsWithActualDurationCount += 1;
    }
  }

  // Root-cause leaderboard: prioritize steps causing their OWN delay first
  const topDelayContributors = rows
    .filter((r) => (r.varianceDays ?? 0) > 0 && r.selfDelayDays > 0)
    .sort((a, b) => b.selfDelayDays - a.selfDelayDays || (b.varianceDays ?? 0) - (a.varianceDays ?? 0))
    .slice(0, 5);

  const topAheadContributors = rows
    .filter((r) => (r.varianceDays ?? 0) < 0)
    .sort((a, b) => (a.varianceDays ?? 0) - (b.varianceDays ?? 0))
    .slice(0, 5);

  const completionPct =
    rows.length > 0 ? Math.round((completedSteps / rows.length) * 100) : 0;

  return {
    totalSteps: rows.length,
    completedSteps,
    inProgressSteps,
    aheadCount,
    behindCount,
    onTrackCount,
    unknownCount,
    missingDataCount,
    completionPct,
    plannedStartDateJalali,
    actualStartDateJalali,
    plannedEndDateJalali,
    projectedEndDateJalali,
    totalPlannedWorkingDays,
    totalProjectedWorkingDays,
    totalPlannedCalendarDays,
    sumEstimatedStepDays,
    sumActualStepDays,
    stepsWithActualDurationCount,
    projectVarianceDays,
    projectStatus: healthFromVariance(projectVarianceDays),
    topDelayContributors,
    topAheadContributors,
    rows,
  };
}
