import type {
  CategoryItem,
  CategoryNode,
  CategoryTreeSummaryNode,
  ExpenseItem,
  VersionItemSnapshot,
} from '../types/app';

export const CATEGORY_RATE_PATH_SEP = ' > ';
export const SUBCATEGORY_DISPLAY_SEP = ' / ';

export function createCategoryNodeId(seedPrefix = 'node'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36).slice(-5);
  return `${seedPrefix}-${ts}-${rand}`;
}

export function cleanCategorySegment(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name.replace(/\s+/g, ' ').trim();
}

export function normalizeCategoryPath(
  path: Array<string | null | undefined>
): string[] {
  const result: string[] = [];
  for (const raw of path) {
    const seg = cleanCategorySegment(raw);
    if (seg) result.push(seg);
  }
  return result;
}

export function buildCategoryRateKey(path: string[]): string {
  return normalizeCategoryPath(path).join(CATEGORY_RATE_PATH_SEP);
}

export function parseCategoryRateKey(key: string): string[] {
  if (typeof key !== 'string') return [];
  return key
    .split(CATEGORY_RATE_PATH_SEP)
    .map((s) => cleanCategorySegment(s))
    .filter(Boolean);
}

export function formatCategoryPathDisplay(path: string[]): string {
  return normalizeCategoryPath(path).join(' › ');
}

export function formatSubcategoryPathString(subPath: string[]): string {
  return normalizeCategoryPath(subPath).join(SUBCATEGORY_DISPLAY_SEP);
}

/**
 * Splits legacy subcategory text safely without breaking fractions like "زانو 16*1/2".
 * Only splits on spaced separators (" > " or " / ").
 */
export function splitLegacySubcategoryPath(subcategory: string): string[] {
  const trimmed = cleanCategorySegment(subcategory);
  if (!trimmed) return [];
  if (trimmed.includes(CATEGORY_RATE_PATH_SEP)) {
    return trimmed
      .split(CATEGORY_RATE_PATH_SEP)
      .map((s) => cleanCategorySegment(s))
      .filter(Boolean);
  }
  if (trimmed.includes(SUBCATEGORY_DISPLAY_SEP)) {
    return trimmed
      .split(SUBCATEGORY_DISPLAY_SEP)
      .map((s) => cleanCategorySegment(s))
      .filter(Boolean);
  }
  return [trimmed];
}

export function getExpenseCategoryPath(
  expense: Pick<ExpenseItem, 'categoryName' | 'subcategory' | 'categoryPath'>
): string[] {
  const root = cleanCategorySegment(expense.categoryName);
  const subParts = splitLegacySubcategoryPath(expense.subcategory ?? '');
  if (Array.isArray(expense.categoryPath) && expense.categoryPath.length > 0) {
    const cleaned = normalizeCategoryPath(expense.categoryPath);
    if (cleaned.length > 1) {
      if (root && cleaned[0] !== root) {
        return [root, ...cleaned.slice(1)];
      }
      return cleaned;
    }
    if (cleaned.length === 1) {
      const resolvedRoot = root || cleaned[0];
      return subParts.length > 0 ? [resolvedRoot, ...subParts] : [resolvedRoot];
    }
  }
  if (!root) return subParts;
  return [root, ...subParts];
}

export function formatExpenseCategoryWithSubcategories(
  expense: Pick<ExpenseItem, 'categoryName' | 'subcategory' | 'categoryPath'>
): string {
  const path = getExpenseCategoryPath(expense);
  const root = path[0] || cleanCategorySegment(expense.categoryName);
  if (!root) return '';
  if (path.length <= 1) return root;
  return `${root} (${formatCategoryPathDisplay(path.slice(1))})`;
}

export function normalizeCategoryNodes(
  rawNodes: unknown,
  fallbackSubcategories: string[] = [],
  idPrefix = 'n'
): CategoryNode[] {
  const usedIds = new Set<string>();

  const normalizeList = (list: unknown, prefix: string): CategoryNode[] => {
    if (!Array.isArray(list)) return [];
    const seenNames = new Set<string>();
    const out: CategoryNode[] = [];

    list.forEach((raw, idx) => {
      if (!raw || typeof raw !== 'object') return;
      const obj = raw as Record<string, unknown>;
      const name = cleanCategorySegment(obj.name);
      if (!name || seenNames.has(name)) return;
      seenNames.add(name);

      let id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `${prefix}-${idx + 1}`;
      if (usedIds.has(id)) {
        id = `${prefix}-${idx + 1}-${usedIds.size + 1}`;
      }
      usedIds.add(id);

      const children = normalizeList(obj.children, id);
      out.push({ id, name, children });
    });

    return out;
  };

  const normalized = normalizeList(rawNodes, idPrefix);
  if (normalized.length > 0) {
    return normalized;
  }

  // Legacy fallback: convert flat subcategories[] into depth-1 CategoryNode[]
  const rootNodes: CategoryNode[] = [];
  for (const sub of fallbackSubcategories) {
    const parts = splitLegacySubcategoryPath(sub);
    if (parts.length === 0) continue;
    let currentList = rootNodes;
    parts.forEach((part, depthIdx) => {
      let existing = currentList.find((n) => n.name === part);
      if (!existing) {
        existing = {
          id: `${idPrefix}-leg-${rootNodes.length + 1}-${depthIdx + 1}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          name: part,
          children: [],
        };
        currentList.push(existing);
      }
      currentList = existing.children;
    });
  }
  return rootNodes;
}

export function deriveDirectSubcategories(nodes: CategoryNode[]): string[] {
  return nodes.map((n) => n.name);
}

export function countCategoryTreeNodes(nodes: CategoryNode[]): number {
  let count = 0;
  for (const node of nodes) {
    count += 1 + countCategoryTreeNodes(node.children);
  }
  return count;
}

export function findCategoryNodeAtRelativePath(
  nodes: CategoryNode[],
  relativePath: string[]
): CategoryNode | null {
  if (relativePath.length === 0) return null;
  let currentList = nodes;
  let current: CategoryNode | null = null;
  for (const segment of relativePath) {
    const found = currentList.find((n) => n.name === segment);
    if (!found) return null;
    current = found;
    currentList = found.children;
  }
  return current;
}

export function findCategoryBranchByPath(
  categories: CategoryItem[],
  fullPath: string[]
): {
  root: CategoryItem | null;
  node: CategoryNode | null;
  children: CategoryNode[];
} {
  const cleaned = normalizeCategoryPath(fullPath);
  if (cleaned.length === 0) {
    return { root: null, node: null, children: [] };
  }
  const root = categories.find((c) => c.name === cleaned[0]) ?? null;
  if (!root) {
    return { root: null, node: null, children: [] };
  }
  const rootChildren = normalizeCategoryNodes(root.children, root.subcategories, `c${root.id}`);
  if (cleaned.length === 1) {
    return { root, node: null, children: rootChildren };
  }
  const node = findCategoryNodeAtRelativePath(rootChildren, cleaned.slice(1));
  return {
    root,
    node,
    children: node ? node.children : [],
  };
}

export function ensureRelativePathInNodes(
  nodes: CategoryNode[],
  relativePath: string[],
  idPrefix = 'n'
): { nodes: CategoryNode[]; changed: boolean } {
  if (relativePath.length === 0) {
    return { nodes, changed: false };
  }
  const [head, ...rest] = relativePath;
  const cleanedHead = cleanCategorySegment(head);
  if (!cleanedHead) return { nodes, changed: false };

  const idx = nodes.findIndex((n) => n.name === cleanedHead);
  if (idx === -1) {
    const newNode: CategoryNode = {
      id: createCategoryNodeId(idPrefix),
      name: cleanedHead,
      children: [],
    };
    const subRes = ensureRelativePathInNodes([], rest, newNode.id);
    newNode.children = subRes.nodes;
    return { nodes: [...nodes, newNode], changed: true };
  }

  if (rest.length === 0) {
    return { nodes, changed: false };
  }

  const target = nodes[idx];
  const subRes = ensureRelativePathInNodes(target.children, rest, target.id);
  if (!subRes.changed) {
    return { nodes, changed: false };
  }
  const next = [...nodes];
  next[idx] = { ...target, children: subRes.nodes };
  return { nodes: next, changed: true };
}

export function addChildNodeAtPath(
  nodes: CategoryNode[],
  parentRelativePath: string[],
  newNameRaw: string,
  idPrefix = 'node'
): CategoryNode[] {
  const newName = cleanCategorySegment(newNameRaw);
  if (!newName) return nodes;

  if (parentRelativePath.length === 0) {
    if (nodes.some((n) => n.name === newName)) return nodes;
    return [
      ...nodes,
      { id: createCategoryNodeId(idPrefix), name: newName, children: [] },
    ];
  }

  const [head, ...rest] = parentRelativePath;
  return nodes.map((node) => {
    if (node.name !== head) return node;
    return {
      ...node,
      children: addChildNodeAtPath(node.children, rest, newName, node.id),
    };
  });
}

export function renameNodeAtPath(
  nodes: CategoryNode[],
  relativePath: string[],
  newNameRaw: string
): CategoryNode[] {
  const newName = cleanCategorySegment(newNameRaw);
  if (!newName || relativePath.length === 0) return nodes;

  if (relativePath.length === 1) {
    const targetName = relativePath[0];
    if (
      targetName !== newName &&
      nodes.some((n) => n.name === newName)
    ) {
      return nodes;
    }
    return nodes.map((node) =>
      node.name === targetName ? { ...node, name: newName } : node
    );
  }

  const [head, ...rest] = relativePath;
  return nodes.map((node) =>
    node.name === head
      ? { ...node, children: renameNodeAtPath(node.children, rest, newName) }
      : node
  );
}

export function deleteNodeAtPath(
  nodes: CategoryNode[],
  relativePath: string[]
): CategoryNode[] {
  if (relativePath.length === 0) return nodes;
  if (relativePath.length === 1) {
    return nodes.filter((n) => n.name !== relativePath[0]);
  }
  const [head, ...rest] = relativePath;
  return nodes.map((node) =>
    node.name === head
      ? { ...node, children: deleteNodeAtPath(node.children, rest) }
      : node
  );
}

export function moveChildNodeAtPath(
  nodes: CategoryNode[],
  relativePath: string[],
  direction: 'up' | 'down'
): CategoryNode[] {
  if (relativePath.length === 0) return nodes;
  if (relativePath.length === 1) {
    const idx = nodes.findIndex((n) => n.name === relativePath[0]);
    if (idx === -1) return nodes;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= nodes.length) return nodes;
    const copy = [...nodes];
    const [item] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, item);
    return copy;
  }
  const [head, ...rest] = relativePath;
  return nodes.map((node) =>
    node.name === head
      ? {
          ...node,
          children: moveChildNodeAtPath(node.children, rest, direction),
        }
      : node
  );
}

/**
 * Resolves the category rate for a given category path by walking from the deepest node
 * upward to the root category, returning the first explicitly configured finite rate.
 */
export function resolveHierarchicalCategoryRate(
  path: string[],
  categoryRates: Record<string, number>
): {
  rate: number;
  matchedPath: string[];
  matchedKey: string;
  isExplicitAtTarget: boolean;
  inheritedFromPath: string[] | null;
} {
  const cleaned = normalizeCategoryPath(path);
  for (let len = cleaned.length; len >= 1; len -= 1) {
    const prefix = cleaned.slice(0, len);
    const key = buildCategoryRateKey(prefix);
    if (
      key &&
      Object.prototype.hasOwnProperty.call(categoryRates, key) &&
      typeof categoryRates[key] === 'number' &&
      Number.isFinite(categoryRates[key])
    ) {
      return {
        rate: categoryRates[key],
        matchedPath: prefix,
        matchedKey: key,
        isExplicitAtTarget: len === cleaned.length,
        inheritedFromPath: len < cleaned.length ? prefix : null,
      };
    }
  }
  return {
    rate: 0,
    matchedPath: [],
    matchedKey: '',
    isExplicitAtTarget: false,
    inheritedFromPath: null,
  };
}

export function remapCategoryRateKeysForRename(
  rates: Record<string, number>,
  oldPath: string[],
  newName: string
): Record<string, number> {
  const cleanedOld = normalizeCategoryPath(oldPath);
  const cleanedNewName = cleanCategorySegment(newName);
  if (cleanedOld.length === 0 || !cleanedNewName) return { ...rates };

  const oldKey = buildCategoryRateKey(cleanedOld);
  const newPath = [...cleanedOld.slice(0, -1), cleanedNewName];
  const newKey = buildCategoryRateKey(newPath);
  if (oldKey === newKey) return { ...rates };

  const next: Record<string, number> = {};
  for (const [k, v] of Object.entries(rates)) {
    if (k === oldKey) {
      next[newKey] = v;
    } else if (k.startsWith(oldKey + CATEGORY_RATE_PATH_SEP)) {
      const suffix = k.slice(oldKey.length);
      next[newKey + suffix] = v;
    } else {
      next[k] = v;
    }
  }
  return next;
}

export function removeCategoryRateKeysUnderPath(
  rates: Record<string, number>,
  targetPath: string[]
): Record<string, number> {
  const targetKey = buildCategoryRateKey(targetPath);
  if (!targetKey) return { ...rates };
  const next: Record<string, number> = {};
  for (const [k, v] of Object.entries(rates)) {
    if (k === targetKey || k.startsWith(targetKey + CATEGORY_RATE_PATH_SEP)) {
      continue;
    }
    next[k] = v;
  }
  return next;
}

export function flattenCategoryTreePaths(categories: CategoryItem[]): string[][] {
  const paths: string[][] = [];
  const walk = (nodes: CategoryNode[], prefix: string[]) => {
    for (const node of nodes) {
      const next = [...prefix, node.name];
      paths.push(next);
      if (node.children.length > 0) {
        walk(node.children, next);
      }
    }
  };
  for (const cat of [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)) {
    paths.push([cat.name]);
    const nodes = normalizeCategoryNodes(cat.children, cat.subcategories, `c${cat.id}`);
    walk(nodes, [cat.name]);
  }
  return paths;
}

export interface ItemParentShareMetrics {
  shareOfDirectParentBasePercent: number;
  shareOfDirectParentEstimatedPercent: number;
  shareOfProjectBasePercent: number;
  shareOfProjectEstimatedPercent: number;
  directParentPath: string[];
  directParentTotalBase: number;
  directParentTotalEstimated: number;
}

interface MutableSummaryNode {
  nodeId: string;
  name: string;
  path: string[];
  rateKey: string;
  directBaseAmount: number;
  directEstimatedAmount: number;
  directItemCount: number;
  totalBaseAmount: number;
  totalEstimatedAmount: number;
  totalItemCount: number;
  children: MutableSummaryNode[];
  childMap: Map<string, MutableSummaryNode>;
}

/**
 * Builds a complete recursive rollup tree combining configured project categories and all valued items.
 * Calculates parent-share percentages on every node AND every item against its direct parent's total.
 */
export function computeCategoryTreeRollup(
  categories: CategoryItem[],
  items: Array<
    Pick<
      VersionItemSnapshot,
      'expenseId' | 'categoryName' | 'subcategory' | 'categoryPath' | 'baseAmount' | 'estimatedAmount'
    >
  >
): {
  tree: CategoryTreeSummaryNode[];
  itemSharesByExpenseId: Map<number, ItemParentShareMetrics>;
  totalBaseAmount: number;
  totalEstimatedAmount: number;
} {
  const roots: MutableSummaryNode[] = [];
  const rootMap = new Map<string, MutableSummaryNode>();

  const scaffoldChildren = (
    nodes: CategoryNode[],
    parentPath: string[]
  ): { list: MutableSummaryNode[]; map: Map<string, MutableSummaryNode> } => {
    const list: MutableSummaryNode[] = [];
    const map = new Map<string, MutableSummaryNode>();
    for (const n of nodes) {
      const path = [...parentPath, n.name];
      const sub = scaffoldChildren(n.children, path);
      const mNode: MutableSummaryNode = {
        nodeId: n.id,
        name: n.name,
        path,
        rateKey: buildCategoryRateKey(path),
        directBaseAmount: 0,
        directEstimatedAmount: 0,
        directItemCount: 0,
        totalBaseAmount: 0,
        totalEstimatedAmount: 0,
        totalItemCount: 0,
        children: sub.list,
        childMap: sub.map,
      };
      list.push(mNode);
      map.set(n.name, mNode);
    }
    return { list, map };
  };

  const sortedCategories = [...categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id - b.id
  );
  for (const cat of sortedCategories) {
    const normalizedChildren = normalizeCategoryNodes(
      cat.children,
      cat.subcategories,
      `c${cat.id}`
    );
    const sub = scaffoldChildren(normalizedChildren, [cat.name]);
    const rootNode: MutableSummaryNode = {
      nodeId: `root-${cat.id}`,
      name: cat.name,
      path: [cat.name],
      rateKey: buildCategoryRateKey([cat.name]),
      directBaseAmount: 0,
      directEstimatedAmount: 0,
      directItemCount: 0,
      totalBaseAmount: 0,
      totalEstimatedAmount: 0,
      totalItemCount: 0,
      children: sub.list,
      childMap: sub.map,
    };
    roots.push(rootNode);
    rootMap.set(cat.name, rootNode);
  }

  const getOrCreateTargetNode = (path: string[]): MutableSummaryNode | null => {
    const cleaned = normalizeCategoryPath(path);
    const safePath = cleaned.length > 0 ? cleaned : ['بدون دسته‌بندی'];

    let root = rootMap.get(safePath[0]);
    if (!root) {
      root = {
        nodeId: `virtual-${safePath[0]}`,
        name: safePath[0],
        path: [safePath[0]],
        rateKey: buildCategoryRateKey([safePath[0]]),
        directBaseAmount: 0,
        directEstimatedAmount: 0,
        directItemCount: 0,
        totalBaseAmount: 0,
        totalEstimatedAmount: 0,
        totalItemCount: 0,
        children: [],
        childMap: new Map(),
      };
      roots.push(root);
      rootMap.set(safePath[0], root);
    }

    let current = root;
    for (let i = 1; i < safePath.length; i += 1) {
      const seg = safePath[i];
      let child = current.childMap.get(seg);
      if (!child) {
        const nextPath = [...current.path, seg];
        child = {
          nodeId: `virtual-${buildCategoryRateKey(nextPath)}`,
          name: seg,
          path: nextPath,
          rateKey: buildCategoryRateKey(nextPath),
          directBaseAmount: 0,
          directEstimatedAmount: 0,
          directItemCount: 0,
          totalBaseAmount: 0,
          totalEstimatedAmount: 0,
          totalItemCount: 0,
          children: [],
          childMap: new Map(),
        };
        current.children.push(child);
        current.childMap.set(seg, child);
      }
      current = child;
    }

    return current;
  };

  let projectTotalBase = 0;
  let projectTotalEstimated = 0;
  const itemAssignments: Array<{
    item: (typeof items)[number];
    targetNode: MutableSummaryNode;
  }> = [];

  for (const item of items) {
    projectTotalBase += item.baseAmount;
    projectTotalEstimated += item.estimatedAmount;
    const path = getExpenseCategoryPath(item);
    const targetNode = getOrCreateTargetNode(path);
    if (targetNode) {
      targetNode.directBaseAmount += item.baseAmount;
      targetNode.directEstimatedAmount += item.estimatedAmount;
      targetNode.directItemCount += 1;
      itemAssignments.push({ item, targetNode });
    }
  }

  // Bottom-up rollups
  const accumulateTotals = (node: MutableSummaryNode) => {
    let totalBase = node.directBaseAmount;
    let totalEst = node.directEstimatedAmount;
    let totalCount = node.directItemCount;
    for (const child of node.children) {
      accumulateTotals(child);
      totalBase += child.totalBaseAmount;
      totalEst += child.totalEstimatedAmount;
      totalCount += child.totalItemCount;
    }
    node.totalBaseAmount = totalBase;
    node.totalEstimatedAmount = totalEst;
    node.totalItemCount = totalCount;
  };
  roots.forEach(accumulateTotals);

  // Top-down share calculation
  const finalizeNode = (
    node: MutableSummaryNode,
    parentTotalBase: number,
    parentTotalEst: number
  ): CategoryTreeSummaryNode => ({
    nodeId: node.nodeId,
    name: node.name,
    path: node.path,
    rateKey: node.rateKey,
    directBaseAmount: node.directBaseAmount,
    directEstimatedAmount: node.directEstimatedAmount,
    directItemCount: node.directItemCount,
    totalBaseAmount: node.totalBaseAmount,
    totalEstimatedAmount: node.totalEstimatedAmount,
    totalItemCount: node.totalItemCount,
    shareOfParentBasePercent:
      parentTotalBase > 0 ? (node.totalBaseAmount / parentTotalBase) * 100 : 0,
    shareOfParentEstimatedPercent:
      parentTotalEst > 0 ? (node.totalEstimatedAmount / parentTotalEst) * 100 : 0,
    shareOfProjectBasePercent:
      projectTotalBase > 0 ? (node.totalBaseAmount / projectTotalBase) * 100 : 0,
    shareOfProjectEstimatedPercent:
      projectTotalEstimated > 0
        ? (node.totalEstimatedAmount / projectTotalEstimated) * 100
        : 0,
    children: node.children.map((c) =>
      finalizeNode(c, node.totalBaseAmount, node.totalEstimatedAmount)
    ),
  });

  const tree = roots.map((r) =>
    finalizeNode(r, projectTotalBase, projectTotalEstimated)
  );

  const itemSharesByExpenseId = new Map<number, ItemParentShareMetrics>();
  for (const { item, targetNode } of itemAssignments) {
    itemSharesByExpenseId.set(item.expenseId, {
      shareOfDirectParentBasePercent:
        targetNode.totalBaseAmount > 0
          ? (item.baseAmount / targetNode.totalBaseAmount) * 100
          : 0,
      shareOfDirectParentEstimatedPercent:
        targetNode.totalEstimatedAmount > 0
          ? (item.estimatedAmount / targetNode.totalEstimatedAmount) * 100
          : 0,
      shareOfProjectBasePercent:
        projectTotalBase > 0 ? (item.baseAmount / projectTotalBase) * 100 : 0,
      shareOfProjectEstimatedPercent:
        projectTotalEstimated > 0
          ? (item.estimatedAmount / projectTotalEstimated) * 100
          : 0,
      directParentPath: targetNode.path,
      directParentTotalBase: targetNode.totalBaseAmount,
      directParentTotalEstimated: targetNode.totalEstimatedAmount,
    });
  }

  return {
    tree,
    itemSharesByExpenseId,
    totalBaseAmount: projectTotalBase,
    totalEstimatedAmount: projectTotalEstimated,
  };
}
