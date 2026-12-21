import type { WorkflowActivity } from './executiveAssistant';

export const TREE_NODE_WIDTH = 248;
export const TREE_NODE_HEIGHT = 126;
export const TREE_H_GAP = 36;
export const TREE_V_GAP = 72;
export const TREE_PADDING_X = 56;
export const TREE_PADDING_Y = 48;

export interface PositionedTreeNode {
  activity: WorkflowActivity;
  level: number;
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
  childrenKeys: string[];
  parentKeys: string[];
}

export interface TreeEdge {
  id: string;
  fromKey: string;
  toKey: string;
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isActive: boolean;
  isCompleted: boolean;
}

export interface RootTreeLayoutResult {
  nodes: PositionedTreeNode[];
  edges: TreeEdge[];
  width: number;
  height: number;
  levels: Array<{ level: number; y: number; count: number; phaseLabel: string }>;
}

export interface ReminderShiftPreview {
  activityKey: string;
  title: string;
  oldDateJalali: string;
  newDateJalali: string;
}

export function wouldCreateCycle(
  activities: WorkflowActivity[],
  targetKey: string,
  candidateDependencyKey: string
): boolean {
  if (!targetKey || !candidateDependencyKey) return false;
  if (targetKey === candidateDependencyKey) return true;

  const byKey = new Map<string, WorkflowActivity>();
  for (const act of activities) {
    if (!act.reverted) byKey.set(act.key, act);
  }

  // Traverse upwards from candidateDependencyKey; if we reach targetKey, adding edge creates a cycle
  const visited = new Set<string>();
  const stack = [candidateDependencyKey];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === targetKey) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const node = byKey.get(current);
    if (!node) continue;
    for (const dep of node.dependencies) {
      if (!visited.has(dep)) stack.push(dep);
    }
  }
  return false;
}

export function computeRootTreeLayout(
  rawActivities: WorkflowActivity[]
): RootTreeLayoutResult {
  const active = rawActivities.filter((a) => !a.reverted);
  if (active.length === 0) {
    return { nodes: [], edges: [], width: 640, height: 320, levels: [] };
  }

  const byKey = new Map<string, WorkflowActivity>();
  const childrenMap = new Map<string, string[]>();
  const parentsMap = new Map<string, string[]>();

  for (const act of active) {
    byKey.set(act.key, act);
    childrenMap.set(act.key, []);
    parentsMap.set(act.key, []);
  }

  for (const act of active) {
    for (const depKey of act.dependencies) {
      if (!byKey.has(depKey) || depKey === act.key) continue;
      parentsMap.get(act.key)!.push(depKey);
      childrenMap.get(depKey)!.push(act.key);
    }
  }

  // Compute topological depth (roots at level 0, branching downward)
  const depthMap = new Map<string, number>();
  const visiting = new Set<string>();

  const computeDepth = (key: string): number => {
    if (depthMap.has(key)) return depthMap.get(key)!;
    if (visiting.has(key)) return 0; // Defensive cycle guard
    visiting.add(key);
    const parents = parentsMap.get(key) ?? [];
    let maxParentDepth = -1;
    for (const pKey of parents) {
      maxParentDepth = Math.max(maxParentDepth, computeDepth(pKey));
    }
    visiting.delete(key);
    const depth = maxParentDepth + 1;
    depthMap.set(key, depth);
    return depth;
  };

  for (const act of active) computeDepth(act.key);

  const maxDepth = Math.max(0, ...Array.from(depthMap.values()));
  const rows: string[][] = Array.from({ length: maxDepth + 1 }, () => []);
  for (const act of active) {
    rows[depthMap.get(act.key) ?? 0].push(act.key);
  }

  // Barycenter heuristic pass to minimize edge crossings and spread roots symmetrically
  const orderInRow = new Map<string, number>();
  const refreshRowOrder = () => {
    rows.forEach((row) => {
      row.forEach((key, idx) => orderInRow.set(key, idx));
    });
  };
  refreshRowOrder();

  for (let pass = 0; pass < 2; pass++) {
    for (let lvl = 1; lvl <= maxDepth; lvl++) {
      rows[lvl].sort((a, b) => {
        const pa = parentsMap.get(a) ?? [];
        const pb = parentsMap.get(b) ?? [];
        const ba =
          pa.length > 0
            ? pa.reduce((s, p) => s + (orderInRow.get(p) ?? 0), 0) / pa.length
            : orderInRow.get(a) ?? 0;
        const bb =
          pb.length > 0
            ? pb.reduce((s, p) => s + (orderInRow.get(p) ?? 0), 0) / pb.length
            : orderInRow.get(b) ?? 0;
        if (Math.abs(ba - bb) > 0.001) return ba - bb;
        return (orderInRow.get(a) ?? 0) - (orderInRow.get(b) ?? 0);
      });
      refreshRowOrder();
    }
  }

  const maxCols = Math.max(1, ...rows.map((r) => r.length));
  const canvasContentWidth =
    maxCols * TREE_NODE_WIDTH + Math.max(0, maxCols - 1) * TREE_H_GAP;
  const totalWidth = Math.max(820, canvasContentWidth + TREE_PADDING_X * 2);
  const totalHeight =
    (maxDepth + 1) * TREE_NODE_HEIGHT +
    maxDepth * TREE_V_GAP +
    TREE_PADDING_Y * 2;

  const nodeMap = new Map<string, PositionedTreeNode>();
  const nodes: PositionedTreeNode[] = [];
  const levels: RootTreeLayoutResult['levels'] = [];

  for (let lvl = 0; lvl <= maxDepth; lvl++) {
    const row = rows[lvl];
    const rowWidth =
      row.length * TREE_NODE_WIDTH + Math.max(0, row.length - 1) * TREE_H_GAP;
    const startX = (totalWidth - rowWidth) / 2;
    const y = TREE_PADDING_Y + lvl * (TREE_NODE_HEIGHT + TREE_V_GAP);

    const firstPhase = row
      .map((k) => byKey.get(k)?.phaseLabel?.trim() || '')
      .find(Boolean) || '';
    levels.push({ level: lvl, y, count: row.length, phaseLabel: firstPhase });

    row.forEach((key, colIdx) => {
      const activity = byKey.get(key)!;
      const x = startX + colIdx * (TREE_NODE_WIDTH + TREE_H_GAP);
      const pos: PositionedTreeNode = {
        activity,
        level: lvl,
        column: colIdx,
        x,
        y,
        width: TREE_NODE_WIDTH,
        height: TREE_NODE_HEIGHT,
        childrenKeys: childrenMap.get(key) ?? [],
        parentKeys: parentsMap.get(key) ?? [],
      };
      nodeMap.set(key, pos);
      nodes.push(pos);
    });
  }

  const edges: TreeEdge[] = [];
  for (const child of nodes) {
    for (const parentKey of child.parentKeys) {
      const parent = nodeMap.get(parentKey);
      if (!parent) continue;
      const x1 = parent.x + parent.width / 2;
      const y1 = parent.y + parent.height;
      const x2 = child.x + child.width / 2;
      const y2 = child.y;
      const deltaY = Math.max(36, (y2 - y1) * 0.55);
      // Smooth organic downward cubic Bézier root connector
      const d = `M ${x1} ${y1} C ${x1} ${y1 + deltaY}, ${x2} ${y2 - deltaY}, ${x2} ${y2}`;
      edges.push({
        id: `${parentKey}->${child.activity.key}`,
        fromKey: parentKey,
        toKey: child.activity.key,
        d,
        x1,
        y1,
        x2,
        y2,
        isActive:
          child.activity.status === 'in_progress' ||
          parent.activity.status === 'in_progress',
        isCompleted:
          parent.activity.status === 'completed' &&
          child.activity.status === 'completed',
      });
    }
  }

  return { nodes, edges, width: totalWidth, height: totalHeight, levels };
}

export function diffReminderShifts(
  beforeActivities: WorkflowActivity[],
  afterActivities: WorkflowActivity[]
): ReminderShiftPreview[] {
  const beforeMap = new Map<string, WorkflowActivity>();
  for (const act of beforeActivities) {
    if (!act.reverted) beforeMap.set(act.key, act);
  }
  const shifts: ReminderShiftPreview[] = [];
  for (const act of afterActivities) {
    if (act.reverted) continue;
    const prev = beforeMap.get(act.key);
    if (!prev) continue;
    const oldDate = prev.reminderRule?.reminderDateJalali ?? '';
    const newDate = act.reminderRule?.reminderDateJalali ?? '';
    if (oldDate && newDate && oldDate !== newDate) {
      shifts.push({
        activityKey: act.key,
        title: act.title,
        oldDateJalali: oldDate,
        newDateJalali: newDate,
      });
    }
  }
  return shifts;
}

export function collectConnectedKeys(
  activities: WorkflowActivity[],
  selectedKey: string | null
): Set<string> {
  const result = new Set<string>();
  if (!selectedKey) return result;
  result.add(selectedKey);
  const active = activities.filter((a) => !a.reverted);
  const selected = active.find((a) => a.key === selectedKey);
  if (selected) {
    for (const d of selected.dependencies) result.add(d);
  }
  for (const act of active) {
    if (act.dependencies.includes(selectedKey)) result.add(act.key);
  }
  return result;
}
