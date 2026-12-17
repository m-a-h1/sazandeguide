import type { CategoryItem } from '../types/app';
import {
  buildCategoryRateKey,
  cleanCategorySegment,
  flattenCategoryTreePaths,
  getExpenseCategoryPath,
} from './categoryTree';
import { compareJalaliDates } from './jalali';

export type ExpenseSortMode = 'category' | 'date';

export interface SortableExpenseLike {
  id?: number;
  expenseId?: number;
  categoryName: string;
  subcategory: string;
  categoryPath?: string[];
  dateJalali: string;
  title?: string;
}

export interface CategoryOrderMaps {
  rootOrder: Map<string, number>;
  pathOrder: Map<string, number>;
}

function getNumericExpenseId(item: SortableExpenseLike): number {
  if (typeof item.id === 'number' && Number.isFinite(item.id)) return item.id;
  if (typeof item.expenseId === 'number' && Number.isFinite(item.expenseId)) {
    return item.expenseId;
  }
  return 0;
}

/**
 * Builds deterministic rank maps from projectCategories ordered by sortOrder/id.
 * Ensures main categories appear in the exact project category order (1st, 2nd, ...),
 * and subcategories follow their tree order under each main category.
 */
export function buildCategoryOrderMaps(
  categories: CategoryItem[]
): CategoryOrderMaps {
  const rootOrder = new Map<string, number>();
  const pathOrder = new Map<string, number>();

  const sortedCategories = [...categories].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id - b.id
  );

  let pathCounter = 0;
  sortedCategories.forEach((cat, rootIdx) => {
    const rootName = cleanCategorySegment(cat.name);
    if (!rootName) return;
    if (!rootOrder.has(rootName)) {
      rootOrder.set(rootName, rootIdx);
    }
    const paths = flattenCategoryTreePaths([cat]);
    for (const p of paths) {
      const key = buildCategoryRateKey(p);
      if (key && !pathOrder.has(key)) {
        pathOrder.set(key, pathCounter++);
      }
    }
  });

  return { rootOrder, pathOrder };
}

export function compareExpensesByDate(
  a: SortableExpenseLike,
  b: SortableExpenseLike
): number {
  const dateCmp = compareJalaliDates(b.dateJalali ?? '', a.dateJalali ?? '');
  if (dateCmp !== 0) return dateCmp;
  return getNumericExpenseId(b) - getNumericExpenseId(a);
}

export function compareExpensesByCategory(
  a: SortableExpenseLike,
  b: SortableExpenseLike,
  orderMaps: CategoryOrderMaps
): number {
  const pathA = getExpenseCategoryPath(a);
  const pathB = getExpenseCategoryPath(b);

  const rootA = cleanCategorySegment(pathA[0] || a.categoryName);
  const rootB = cleanCategorySegment(pathB[0] || b.categoryName);

  const rankA = orderMaps.rootOrder.get(rootA) ?? Number.MAX_SAFE_INTEGER;
  const rankB = orderMaps.rootOrder.get(rootB) ?? Number.MAX_SAFE_INTEGER;

  if (rankA !== rankB) {
    return rankA - rankB;
  }

  if (rankA === Number.MAX_SAFE_INTEGER) {
    const rootCmp = rootA.localeCompare(rootB, 'fa');
    if (rootCmp !== 0) return rootCmp;
  }

  const keyA = buildCategoryRateKey(pathA);
  const keyB = buildCategoryRateKey(pathB);
  const pathRankA = orderMaps.pathOrder.get(keyA) ?? Number.MAX_SAFE_INTEGER;
  const pathRankB = orderMaps.pathOrder.get(keyB) ?? Number.MAX_SAFE_INTEGER;

  if (pathRankA !== pathRankB) {
    return pathRankA - pathRankB;
  }

  const subA = cleanCategorySegment(a.subcategory);
  const subB = cleanCategorySegment(b.subcategory);
  const subCmp = subA.localeCompare(subB, 'fa');
  if (subCmp !== 0) return subCmp;

  return compareExpensesByDate(a, b);
}

export function sortExpensesByMode<T extends SortableExpenseLike>(
  items: T[],
  sortBy: ExpenseSortMode,
  categories: CategoryItem[]
): T[] {
  const copy = [...items];
  if (sortBy === 'date') {
    return copy.sort(compareExpensesByDate);
  }
  const orderMaps = buildCategoryOrderMaps(categories);
  return copy.sort((a, b) => compareExpensesByCategory(a, b, orderMaps));
}

/**
 * Returns true only when the expense has an explicit, user-entered name
 * that is not blank and not a legacy fallback copy of the main category name.
 */
export function hasDistinctExpenseTitle(
  title: string | null | undefined,
  categoryName: string | null | undefined,
  pathRoot?: string | null
): boolean {
  const trimmedTitle = typeof title === 'string' ? title.trim() : '';
  if (!trimmedTitle) return false;
  const trimmedCat = typeof categoryName === 'string' ? categoryName.trim() : '';
  const trimmedRoot = typeof pathRoot === 'string' ? pathRoot.trim() : '';
  if (trimmedTitle === trimmedCat || (trimmedRoot && trimmedTitle === trimmedRoot)) {
    return false;
  }
  return true;
}
