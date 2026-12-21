import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeReportForBuildProgress } from './reportProgressAssistant';
import type { WorkflowActivity } from './executiveAssistant';

function makeAct(
  key: string,
  title: string,
  status: WorkflowActivity['status'] = 'pending',
  dependencies: string[] = []
): WorkflowActivity {
  return {
    key,
    title,
    phaseLabel: 'فاز تست',
    status,
    ownerName: '',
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
    forecastEndDateJalali: '1405/01/15',
    dependencies,
    conditionRule: '',
    isSafetyMandatory: false,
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
    suggestedFromExperienceOnly: false,
    conditionTag: 'always',
    reverted: false,
  };
}

const projects = [
  { id: 1, name: 'برج شمال' },
  { id: 2, name: 'ویلای لواسان' },
];

test('flags missing project and suggests mentioned project from text', () => {
  const res = analyzeReportForBuildProgress({
    reportTitle: 'گزارش روزانه',
    reportText: 'در پروژه برج شمال اجرای فونداسیون تمام شد.',
    selectedProjectId: null,
    workspaceProjects: projects,
    activities: [],
  });
  assert.equal(res.outcome, 'missing_project');
  assert.equal(res.suggestedProjectId, 1);
  assert.match(res.questionMessage || '', /برج شمال/);
});

test('detects conflicting project name inside report text', () => {
  const res = analyzeReportForBuildProgress({
    reportTitle: 'پیشرفت سفت‌کاری',
    reportText: 'امروز در ویلای لواسان تیغه‌چینی شروع شد.',
    selectedProjectId: 1,
    selectedProjectName: 'برج شمال',
    workspaceProjects: projects,
    activities: [makeAct('masonry', 'تیغه‌چینی و دیوارچینی', 'pending')],
  });
  assert.equal(res.outcome, 'inconsistency');
  assert.equal(res.conflictingProjectId, 2);
});

test('detects prerequisite dependency inconsistency before marking completed', () => {
  const activities = [
    makeAct('excavation', 'گودبرداری و سازه نگهبان', 'pending'),
    makeAct('foundation', 'اجرای فونداسیون و بتن‌ریزی', 'pending', ['excavation']),
  ];
  const res = analyzeReportForBuildProgress({
    reportTitle: 'گزارش بتن‌ریزی',
    reportText: 'فونداسیون امروز کامل تمام شد.',
    selectedProjectId: 1,
    selectedProjectName: 'برج شمال',
    workspaceProjects: projects,
    activities,
  });
  assert.equal(res.outcome, 'inconsistency');
  assert.deepEqual(res.unmetDependencyTitles, ['گودبرداری و سازه نگهبان']);
});

test('detects regression inconsistency when completed step is reported in progress', () => {
  const activities = [makeAct('excavation', 'گودبرداری', 'completed')];
  const res = analyzeReportForBuildProgress({
    reportTitle: 'گزارش کارگاه',
    reportText: 'گودبرداری در حال انجام است.',
    selectedProjectId: 1,
    selectedProjectName: 'برج شمال',
    workspaceProjects: projects,
    activities,
  });
  assert.equal(res.outcome, 'inconsistency');
  assert.equal(res.nextStatus, 'in_progress');
});

test('updates progress cleanly when step matches and dependencies are satisfied', () => {
  const activities = [
    makeAct('excavation', 'گودبرداری', 'completed'),
    makeAct('foundation', 'اجرای فونداسیون', 'in_progress', ['excavation']),
  ];
  const res = analyzeReportForBuildProgress({
    reportTitle: 'اتمام فونداسیون',
    reportText: 'اجرای فونداسیون امروز تکمیل شد.',
    selectedProjectId: 1,
    selectedProjectName: 'برج شمال',
    workspaceProjects: projects,
    activities,
  });
  assert.equal(res.outcome, 'update_progress');
  assert.equal(res.matchedActivityKey, 'foundation');
  assert.equal(res.nextStatus, 'completed');
});

test('asks user when status intent is negative pending instead of misclassifying as started', () => {
  const activities = [makeAct('foundation', 'اجرای فونداسیون', 'completed')];
  const res = analyzeReportForBuildProgress({
    reportTitle: 'بررسی فونداسیون',
    reportText: 'اجرای فونداسیون هنوز شروع نشده است.',
    selectedProjectId: 1,
    selectedProjectName: 'برج شمال',
    workspaceProjects: projects,
    activities,
  });
  assert.equal(res.outcome, 'inconsistency');
  assert.equal(res.nextStatus, 'pending');
});

test('asks for missing step when report text does not match any tree node', () => {
  const activities = [makeAct('foundation', 'اجرای فونداسیون', 'pending')];
  const res = analyzeReportForBuildProgress({
    reportTitle: 'بازدید روزانه',
    reportText: 'جلسه هماهنگی عمومی برگزار شد و همه چیز خوب بود.',
    selectedProjectId: 1,
    selectedProjectName: 'برج شمال',
    workspaceProjects: projects,
    activities,
  });
  assert.equal(res.outcome, 'missing_step');
});
