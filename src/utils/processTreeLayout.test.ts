import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBaseFullConstructionTemplate,
  computeWorkflowSchedule,
  instantiateActivitiesFromTemplate,
  type ProjectWorkflowContext,
} from './executiveAssistant';
import {
  collectConnectedKeys,
  computeRootTreeLayout,
  diffReminderShifts,
  wouldCreateCycle,
} from './processTreeLayout';

const SAMPLE_CONTEXT: ProjectWorkflowContext = {
  demolitionRequired: true,
  plannedStartDateJalali: '1405/01/20',
  durationEstimateReliable: true,
  accessConstraintNotes: '',
  excavationContractorReservedDateJalali: '',
  excavationContractorName: '',
};

test('default 0-to-100 residential template forms a valid branching DAG from land to handover', () => {
  const tpl = buildBaseFullConstructionTemplate();
  assert.ok(tpl.activities.length >= 20, 'should have full residential phases');
  const keys = new Set(tpl.activities.map((a) => a.key));
  assert.equal(keys.size, tpl.activities.length, 'activity keys must be unique');

  for (const act of tpl.activities) {
    for (const dep of act.dependencyKeys) {
      assert.ok(keys.has(dep), `dependency ${dep} missing for ${act.key}`);
    }
  }

  const roots = tpl.activities.filter((a) => a.dependencyKeys.length === 0);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].key, 'land_feasibility');
  assert.ok(keys.has('final_handover'));
});

test('computeRootTreeLayout lays out parallel branches without overlaps and creates SVG paths', () => {
  const tpl = buildBaseFullConstructionTemplate();
  const acts = instantiateActivitiesFromTemplate({
    templateActivities: tpl.activities,
    context: SAMPLE_CONTEXT,
    origin: 'base_template',
  });
  const layout = computeRootTreeLayout(acts);

  assert.equal(layout.nodes.length, acts.length);
  assert.ok(layout.edges.length >= acts.length - 1);
  assert.ok(layout.levels.length >= 6, 'should branch downward across multiple levels');

  // Verify no overlapping nodes in any row
  for (let lvl = 0; lvl < layout.levels.length; lvl++) {
    const rowNodes = layout.nodes
      .filter((n) => n.level === lvl)
      .sort((a, b) => a.x - b.x);
    for (let i = 1; i < rowNodes.length; i++) {
      assert.ok(
        rowNodes[i].x >= rowNodes[i - 1].x + rowNodes[i - 1].width,
        `overlap detected at level ${lvl}`
      );
    }
  }

  for (const edge of layout.edges) {
    assert.ok(edge.d.startsWith('M '), 'edge path must be valid SVG cubic Bezier');
    assert.ok(edge.d.includes(' C '), 'edge path must use smooth cubic curve');
  }
});

test('wouldCreateCycle catches self, direct, and deep transitive cycles accurately', () => {
  const tpl = buildBaseFullConstructionTemplate();
  const acts = instantiateActivitiesFromTemplate({
    templateActivities: tpl.activities,
    context: SAMPLE_CONTEXT,
    origin: 'base_template',
  });

  assert.equal(wouldCreateCycle(acts, 'land_feasibility', 'land_feasibility'), true);
  assert.equal(wouldCreateCycle(acts, 'land_feasibility', 'architectural_design'), true);
  assert.equal(wouldCreateCycle(acts, 'land_feasibility', 'final_handover'), true);
  assert.equal(wouldCreateCycle(acts, 'final_handover', 'land_feasibility'), false);

  const connected = collectConnectedKeys(acts, 'structure_and_roofs');
  assert.ok(connected.has('foundation'));
  assert.ok(connected.has('masonry_walls'));
  assert.ok(connected.has('facade_insulation'));
  assert.ok(connected.has('elevator_shaft'));
});

test('diffReminderShifts accurately detects changed reminder dates before confirming schedule shifts', () => {
  const tpl = buildBaseFullConstructionTemplate();
  const acts = instantiateActivitiesFromTemplate({
    templateActivities: tpl.activities,
    context: SAMPLE_CONTEXT,
    origin: 'base_template',
  });
  const initial = computeWorkflowSchedule({
    activities: acts,
    context: SAMPLE_CONTEXT,
  });

  assert.equal(diffReminderShifts(initial.activities, initial.activities).length, 0);

  // Push demolition forecast end forward and clear downstream planned dates
  const modified = initial.activities.map((a) =>
    a.key === 'demolition'
      ? { ...a, forecastEndDateJalali: '1405/06/25' }
      : a.key === 'excavation_coordination'
        ? { ...a, plannedStartDateJalali: '', plannedEndDateJalali: '', forecastEndDateJalali: '' }
        : a
  );
  const recomputed = computeWorkflowSchedule({
    activities: modified,
    context: SAMPLE_CONTEXT,
  });

  const shifts = diffReminderShifts(initial.activities, recomputed.activities);
  assert.ok(shifts.length >= 1, 'should detect shifted reminder dates');
  assert.ok(shifts.some((s) => s.activityKey === 'demolition'));
});
