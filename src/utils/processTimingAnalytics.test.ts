import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProjectTimingReport,
  diffWorkingDaysJalali,
  workingDaysSpanInclusive,
} from './processTimingAnalytics';
import type { WorkflowActivity } from './executiveAssistant';

function makeAct(overrides: Partial<WorkflowActivity> & { key: string; title: string }): WorkflowActivity {
  return {
    phaseLabel: 'فاز تست',
    status: 'pending',
    ownerName: '',
    defaultDurationDays: 5,
    estimatedDurationDays: 5,
    durationBasis: '',
    durationConfidence: 'medium',
    estimatedCost: null,
    costBasis: '',
    plannedStartDateJalali: '',
    plannedEndDateJalali: '',
    actualStartDateJalali: '',
    actualEndDateJalali: '',
    forecastEndDateJalali: '',
    dependencies: [],
    conditionTag: 'always',
    conditionRule: '',
    isSafetyMandatory: false,
    suggestedFromExperienceOnly: false,
    sensitiveGate: {
      required: false,
      type: null,
      approved: false,
      approvedAt: '',
      approvedByName: '',
      evidenceNote: '',
    },
    reminderRule: {
      enabled: false,
      leadDaysBeforeEnd: 2,
      label: '',
      reminderDateJalali: '',
      status: 'open',
      supersededReason: '',
      previousReminderDates: [],
    },
    origin: 'base_template',
    addedReason: '',
    sourceReportId: null,
    reverted: false,
    ...overrides,
  };
}

test('workingDaysSpanInclusive and diffWorkingDaysJalali skip Fridays', () => {
  // 1405/01/14 is Friday (day index 6) — let's verify via consecutive check
  const d1 = '1405/01/15'; // Saturday
  const d2 = '1405/01/20'; // Thursday (6 inclusive working days)
  const span = workingDaysSpanInclusive(d1, d2);
  assert.equal(span, 6);
  const diff = diffWorkingDaysJalali(d1, '1405/01/22'); // Sat..Sat skips Friday 1405/01/21
  assert.equal(diff, 6);
});

test('attributes downstream delay to the parent step that caused it', () => {
  const activities = [
    makeAct({
      key: 'excavation',
      title: 'گودبرداری',
      status: 'completed',
      estimatedDurationDays: 5,
      plannedStartDateJalali: '1405/01/15',
      plannedEndDateJalali: '1405/01/19',
      actualStartDateJalali: '1405/01/15',
      actualEndDateJalali: '1405/01/23', // +3 working days late (skips Fri 1405/01/21)
    }),
    makeAct({
      key: 'foundation',
      title: 'فونداسیون',
      status: 'completed',
      dependencies: ['excavation'],
      estimatedDurationDays: 5,
      plannedStartDateJalali: '1405/01/20',
      plannedEndDateJalali: '1405/01/25',
      actualStartDateJalali: '1405/01/24',
      actualEndDateJalali: '1405/01/29', // took 5 working days (on estimate!), shifted purely by parent
    }),
  ];

  const report = computeProjectTimingReport({
    activities,
    todayJalali: '1405/02/01',
  });

  assert.equal(report.projectStatus, 'behind');
  assert.ok((report.projectVarianceDays ?? 0) > 0);

  const exc = report.rows.find((r) => r.key === 'excavation')!;
  const fnd = report.rows.find((r) => r.key === 'foundation')!;

  assert.equal(exc.health, 'behind');
  assert.equal(exc.causeKind, 'self_duration');
  assert.ok(exc.selfDelayDays > 0);

  assert.equal(fnd.health, 'behind');
  assert.equal(fnd.causeKind, 'dependency');
  assert.equal(fnd.primaryBlockerKey, 'excavation');
  assert.equal(report.topDelayContributors[0]?.key, 'excavation');
});

test('detects ahead-of-schedule steps and project completion early', () => {
  const activities = [
    makeAct({
      key: 'permits',
      title: 'اخذ پروانه',
      status: 'completed',
      estimatedDurationDays: 10,
      plannedStartDateJalali: '1405/01/15',
      plannedEndDateJalali: '1405/01/26',
      actualStartDateJalali: '1405/01/15',
      actualEndDateJalali: '1405/01/22',
    }),
  ];

  const report = computeProjectTimingReport({
    activities,
    todayJalali: '1405/01/25',
  });

  assert.equal(report.projectStatus, 'ahead');
  assert.ok((report.projectVarianceDays ?? 0) < 0);
  assert.equal(report.aheadCount, 1);
  assert.equal(report.topAheadContributors[0]?.key, 'permits');
});

test('flags uncompleted overdue steps when today passes plannedEndDateJalali', () => {
  const activities = [
    makeAct({
      key: 'masonry',
      title: 'تیغه‌چینی',
      status: 'in_progress',
      estimatedDurationDays: 5,
      plannedStartDateJalali: '1405/01/15',
      plannedEndDateJalali: '1405/01/19',
      actualStartDateJalali: '1405/01/15',
      forecastEndDateJalali: '1405/01/19',
    }),
  ];

  const report = computeProjectTimingReport({
    activities,
    todayJalali: '1405/01/25',
  });

  const row = report.rows[0]!;
  assert.equal(row.health, 'behind');
  assert.equal(row.isOverdueEstimate, true);
  assert.equal(row.causeKind, 'overdue');
  assert.ok((row.varianceDays ?? 0) > 0);
});
