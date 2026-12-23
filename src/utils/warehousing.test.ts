import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDeterministicMaterialSuggestions,
  computeAlarmDateJalali,
  computeMaterialAvailability,
  deriveRequirementStatus,
  evaluateRequirementAlarm,
  sanitizeAiMaterialSuggestions,
  validateAllocationAmount,
  type ProjectMaterialRequirementLike,
} from './warehousing';
import type { WorkflowActivity } from './executiveAssistant';

function makeReq(
  overrides: Partial<ProjectMaterialRequirementLike>
): ProjectMaterialRequirementLike {
  return {
    id: 1,
    projectId: 10,
    projectName: 'پروژه آفتاب',
    materialId: 100,
    materialName: 'سیمان تیپ ۲',
    category: 'مصالح پایه (سیمان، شن، ماسه)',
    unit: 'کیسه',
    requiredQuantity: 100,
    allocatedQuantity: 0,
    processStepKey: 'foundation',
    processStepTitle: 'فونداسیون',
    neededByDateJalali: '1405/03/20',
    alarmLeadDays: 5,
    alarmDateJalali: '1405/03/15',
    status: 'needed',
    source: 'manual',
    aiSuggestionNote: '',
    lastAlarmSentDateJalali: '',
    notes: '',
    ...overrides,
  };
}

test('computeMaterialAvailability tracks reserved quantities across projects and ignores cancelled/consumed', () => {
  const reqs = [
    makeReq({ id: 1, projectId: 10, projectName: 'پروژه A', allocatedQuantity: 60, status: 'partially_allocated' }),
    makeReq({ id: 2, projectId: 20, projectName: 'پروژه B', allocatedQuantity: 25, status: 'partially_allocated' }),
    makeReq({ id: 3, projectId: 30, projectName: 'پروژه C', allocatedQuantity: 50, status: 'cancelled' }),
    makeReq({ id: 4, projectId: 40, projectName: 'پروژه D', allocatedQuantity: 40, status: 'consumed' }),
  ];

  const avail = computeMaterialAvailability({ id: 100, totalQuantity: 100 }, reqs);
  assert.equal(avail.totalQuantity, 100);
  assert.equal(avail.reservedQuantity, 85);
  assert.equal(avail.availableQuantity, 15);
  assert.equal(avail.allocations.length, 2);
});

test('validateAllocationAmount prevents double-counting stock reserved for another project', () => {
  const reqs = [
    makeReq({ id: 1, projectId: 10, allocatedQuantity: 70, status: 'partially_allocated' }),
    makeReq({ id: 2, projectId: 20, allocatedQuantity: 0, requiredQuantity: 50, status: 'needed' }),
  ];

  const blocked = validateAllocationAmount({
    materialTotalQuantity: 100,
    materialId: 100,
    allRequirements: reqs,
    excludeRequirementId: 2,
    requiredQuantity: 50,
    nextAllocatedQuantity: 40,
  });
  assert.equal(blocked.valid, false);
  assert.equal(blocked.availableBeforeThis, 30);

  const allowed = validateAllocationAmount({
    materialTotalQuantity: 100,
    materialId: 100,
    allRequirements: reqs,
    excludeRequirementId: 2,
    requiredQuantity: 50,
    nextAllocatedQuantity: 30,
  });
  assert.equal(allowed.valid, true);
  assert.equal(allowed.clampedAllocation, 30);
});

test('evaluateRequirementAlarm flags overdue, urgent, and soon shortages accurately', () => {
  assert.equal(computeAlarmDateJalali('1405/03/20', 5), '1405/03/15');

  const overdue = evaluateRequirementAlarm(
    makeReq({ neededByDateJalali: '1405/03/10', alarmLeadDays: 5, alarmDateJalali: '1405/03/05', requiredQuantity: 50, allocatedQuantity: 10 }),
    '1405/03/12'
  );
  assert.equal(overdue.severity, 'overdue');
  assert.equal(overdue.isAlarmDue, true);
  assert.equal(overdue.shortageQuantity, 40);

  const urgent = evaluateRequirementAlarm(
    makeReq({ neededByDateJalali: '1405/03/14', alarmLeadDays: 5, alarmDateJalali: '1405/03/09', requiredQuantity: 50, allocatedQuantity: 0 }),
    '1405/03/12'
  );
  assert.equal(urgent.severity, 'urgent');
  assert.equal(urgent.isAlarmDue, true);

  const soon = evaluateRequirementAlarm(
    makeReq({ neededByDateJalali: '1405/03/16', alarmLeadDays: 5, alarmDateJalali: '1405/03/11', requiredQuantity: 50, allocatedQuantity: 0 }),
    '1405/03/12'
  );
  assert.equal(soon.severity, 'soon');
  assert.equal(soon.isAlarmDue, true);

  const allocated = evaluateRequirementAlarm(
    makeReq({ neededByDateJalali: '1405/03/10', requiredQuantity: 50, allocatedQuantity: 50, status: 'allocated' }),
    '1405/03/12'
  );
  assert.equal(allocated.isAlarmDue, false);
  assert.equal(allocated.severity, 'ok');
});

test('deriveRequirementStatus computes status transitions cleanly', () => {
  assert.equal(deriveRequirementStatus({ requiredQuantity: 10, allocatedQuantity: 0 }), 'needed');
  assert.equal(deriveRequirementStatus({ requiredQuantity: 10, allocatedQuantity: 4 }), 'partially_allocated');
  assert.equal(deriveRequirementStatus({ requiredQuantity: 10, allocatedQuantity: 10 }), 'allocated');
  assert.equal(deriveRequirementStatus({ requiredQuantity: 10, allocatedQuantity: 10, currentStatus: 'consumed' }), 'consumed');
  assert.equal(deriveRequirementStatus({ requiredQuantity: 10, allocatedQuantity: 0, currentStatus: 'ordered' }), 'ordered');
});

test('buildDeterministicMaterialSuggestions links upcoming steps and skips duplicates', () => {
  const activities = [
    {
      key: 'step_foundation',
      title: 'اجرای فونداسیون و آرماتوربندی',
      phaseLabel: 'فاز ۲: سازه',
      status: 'in_progress',
      plannedStartDateJalali: '1405/04/10',
      reverted: false,
    },
    {
      key: 'step_done',
      title: 'گودبرداری',
      phaseLabel: 'فاز ۱',
      status: 'completed',
      plannedStartDateJalali: '1405/03/01',
      reverted: false,
    },
  ] as unknown as WorkflowActivity[];

  const plans = buildDeterministicMaterialSuggestions({
    areaSqm: 200,
    activities,
    existingRequirements: [
      {
        materialName: 'سیمان تیپ ۲',
        processStepKey: 'step_foundation',
        status: 'needed',
      },
    ],
    stockMaterials: [{ id: 7, name: 'میلگرد آجدار ۱۶' }],
    todayJalali: '1405/04/01',
  });

  assert.ok(plans.length >= 1);
  assert.ok(plans.every((p) => p.processStepKey === 'step_foundation'));
  assert.ok(!plans.some((p) => p.materialName === 'سیمان تیپ ۲'));
  const rebar = plans.find((p) => p.materialName.includes('میلگرد'));
  assert.ok(rebar);
  assert.equal(rebar.matchedMaterialId, 7);
  assert.equal(rebar.neededByDateJalali, '1405/04/10');
  assert.equal(rebar.alarmDateJalali, '1405/04/03');
});

test('sanitizeAiMaterialSuggestions rejects invalid steps and duplicate entries', () => {
  const activities = [
    {
      key: 'step_bricks',
      title: 'دیوارچینی طبقات',
      phaseLabel: 'سفت‌کاری',
      status: 'pending',
      plannedStartDateJalali: '1405/05/01',
      reverted: false,
    },
  ] as unknown as WorkflowActivity[];

  const result = sanitizeAiMaterialSuggestions({
    rawItems: [
      { materialName: 'بلوک سبک', processStepKey: 'invalid_step', requiredQuantity: 100 },
      { materialName: 'بلوک سبک', processStepKey: 'step_bricks', requiredQuantity: 500, neededByDateJalali: '1405/05/01', alarmLeadDays: 6, unit: 'عدد', category: 'بلوک و دیوارچینی' },
      { materialName: 'بلوک سبک', processStepKey: 'step_bricks', requiredQuantity: 500 },
      { materialName: 'ماسه', processStepKey: 'step_bricks', requiredQuantity: -10 },
    ],
    activities,
    existingRequirements: [],
    stockMaterials: [],
    todayJalali: '1405/04/10',
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].materialName, 'بلوک سبک');
  assert.equal(result[0].alarmDateJalali, '1405/04/26');
});
