import test from 'node:test';
import assert from 'node:assert/strict';
import type { CategoryItem, ExpenseItem, ExpenseTag } from '../types/app';
import { PDF_SAMPLE_EXPENSES } from '../data/pdfSeed';
import { formatExpenseCategoryWithSubcategories } from './categoryTree';
import { groupDetailedExpensesByTag } from './detailedExpense';
import { hasDistinctExpenseTitle, sortExpensesByMode } from './expenseSorting';

const CATEGORIES: CategoryItem[] = [
  {
    id: 10,
    projectId: 1,
    name: 'نازک‌کاری و اجزای معماری',
    sortOrder: 1,
    subcategories: ['درب', 'پنجره'],
    children: [
      {
        id: 'n1',
        name: 'درب',
        children: [
          {
            id: 'n1-1',
            name: 'درب اتاقی',
            children: [{ id: 'n1-1-1', name: 'چارچوب', children: [] }],
          },
        ],
      },
      { id: 'n2', name: 'پنجره', children: [] },
    ],
  },
  {
    id: 20,
    projectId: 1,
    name: 'الف - خدمات مهندسی',
    sortOrder: 2,
    subcategories: ['طراحی', 'نظارت'],
    children: [
      { id: 'n3', name: 'طراحی', children: [] },
      { id: 'n4', name: 'نظارت', children: [] },
    ],
  },
  {
    id: 30,
    projectId: 1,
    name: 'اسکلت و سفت‌کاری',
    sortOrder: 3,
    subcategories: ['بتن', 'آرماتور'],
    children: [
      { id: 'n5', name: 'بتن', children: [] },
      { id: 'n6', name: 'آرماتور', children: [] },
    ],
  },
];

function makeExpense(overrides: Partial<ExpenseItem>): ExpenseItem {
  return {
    id: 1,
    projectId: 1,
    categoryId: 10,
    categoryName: 'نازک‌کاری و اجزای معماری',
    subcategory: '',
    dateJalali: '1405/09/01',
    title: '',
    baseAmount: 1000000,
    overridePercent: null,
    source: 'جزئیات',
    entryMode: 'detailed',
    unitType: 'service',
    quantity: null,
    weightUnit: null,
    unitPrice: 1000000,
    description: '',
    images: [],
    tagId: null,
    tagName: '',
    ...overrides,
  };
}

test('sortExpensesByMode orders strictly by project category sortOrder (not alphabetically) and tree subcategories', () => {
  // Alphabetically 'الف - خدمات مهندسی' would precede 'نازک‌کاری و اجزای معماری',
  // but project category sortOrder puts 'نازک‌کاری' (1) before 'الف - خدمات مهندسی' (2) before 'اسکلت' (3).
  const items: ExpenseItem[] = [
    makeExpense({
      id: 1,
      categoryName: 'اسکلت و سفت‌کاری',
      subcategory: 'بتن',
      categoryPath: ['اسکلت و سفت‌کاری', 'بتن'],
      dateJalali: '1405/09/25',
    }),
    makeExpense({
      id: 2,
      categoryName: 'الف - خدمات مهندسی',
      subcategory: 'نظارت',
      categoryPath: ['الف - خدمات مهندسی', 'نظارت'],
      dateJalali: '1405/09/28',
    }),
    makeExpense({
      id: 3,
      categoryName: 'نازک‌کاری و اجزای معماری',
      subcategory: 'پنجره',
      categoryPath: ['نازک‌کاری و اجزای معماری', 'پنجره'],
      dateJalali: '1405/09/10',
    }),
    makeExpense({
      id: 4,
      categoryName: 'نازک‌کاری و اجزای معماری',
      subcategory: 'درب › درب اتاقی › چارچوب',
      categoryPath: ['نازک‌کاری و اجزای معماری', 'درب', 'درب اتاقی', 'چارچوب'],
      dateJalali: '1405/09/05',
    }),
    makeExpense({
      id: 5,
      categoryName: 'الف - خدمات مهندسی',
      subcategory: 'طراحی',
      categoryPath: ['الف - خدمات مهندسی', 'طراحی'],
      dateJalali: '1405/09/15',
    }),
  ];

  const byCategory = sortExpensesByMode(items, 'category', CATEGORIES);
  assert.deepEqual(
    byCategory.map((i) => i.id),
    [4, 3, 5, 2, 1]
  );

  const byDate = sortExpensesByMode(items, 'date', CATEGORIES);
  assert.deepEqual(
    byDate.map((i) => i.id),
    [2, 1, 5, 3, 4]
  );
});

test('hasDistinctExpenseTitle ignores empty titles and category-name fallbacks', () => {
  assert.equal(hasDistinctExpenseTitle('', 'اسکلت و سفت‌کاری'), false);
  assert.equal(hasDistinctExpenseTitle('   ', 'اسکلت و سفت‌کاری'), false);
  assert.equal(
    hasDistinctExpenseTitle(
      'نازک‌کاری و اجزای معماری',
      'نازک‌کاری و اجزای معماری'
    ),
    false
  );
  assert.equal(
    hasDistinctExpenseTitle(
      'خرید درب چوبی',
      'نازک‌کاری و اجزای معماری',
      'نازک‌کاری و اجزای معماری'
    ),
    true
  );
});

test('groupDetailedExpensesByTag respects category and date sort options across tagGroups, nested items, and untagged items', () => {
  const tags: ExpenseTag[] = [
    { id: 100, projectId: 1, name: 'گروه اسکلت', percentAdjustment: 0 },
    { id: 200, projectId: 1, name: 'گروه نازک‌کاری', percentAdjustment: 0 },
  ];

  const items: ExpenseItem[] = [
    makeExpense({
      id: 1,
      categoryName: 'اسکلت و سفت‌کاری',
      subcategory: 'بتن',
      categoryPath: ['اسکلت و سفت‌کاری', 'بتن'],
      dateJalali: '1405/09/26',
      baseAmount: 900000000,
      tagId: 100,
      tagName: 'گروه اسکلت',
    }),
    makeExpense({
      id: 2,
      categoryName: 'نازک‌کاری و اجزای معماری',
      subcategory: 'پنجره',
      categoryPath: ['نازک‌کاری و اجزای معماری', 'پنجره'],
      dateJalali: '1405/09/10',
      baseAmount: 50000000,
      tagId: 200,
      tagName: 'گروه نازک‌کاری',
    }),
    makeExpense({
      id: 3,
      categoryName: 'نازک‌کاری و اجزای معماری',
      subcategory: 'درب',
      categoryPath: ['نازک‌کاری و اجزای معماری', 'درب'],
      dateJalali: '1405/09/18',
      baseAmount: 70000000,
      tagId: 200,
      tagName: 'گروه نازک‌کاری',
    }),
    makeExpense({
      id: 4,
      categoryName: 'اسکلت و سفت‌کاری',
      subcategory: 'آرماتور',
      categoryPath: ['اسکلت و سفت‌کاری', 'آرماتور'],
      dateJalali: '1405/09/29',
      tagId: null,
      tagName: '',
    }),
    makeExpense({
      id: 5,
      categoryName: 'نازک‌کاری و اجزای معماری',
      subcategory: 'پنجره',
      categoryPath: ['نازک‌کاری و اجزای معماری', 'پنجره'],
      dateJalali: '1405/09/01',
      tagId: null,
      tagName: '',
    }),
  ];

  const groupedByCategory = groupDetailedExpensesByTag(items, tags, 'تومان', {
    sortBy: 'category',
    categories: CATEGORIES,
  });
  // Category sort: نازک‌کاری (sortOrder 1) comes BEFORE اسکلت (sortOrder 3) even though اسکلت costs more!
  assert.deepEqual(
    groupedByCategory.tagGroups.map((g) => g.tagId),
    [200, 100]
  );
  // Inside tag 200: 'درب' comes before 'پنجره'
  assert.deepEqual(
    groupedByCategory.tagGroups[0].items.map((i) => i.id),
    [3, 2]
  );
  // Untagged: نازک‌کاری (5) before اسکلت (4)
  assert.deepEqual(
    groupedByCategory.untaggedItems.map((i) => i.id),
    [5, 4]
  );

  const groupedByDate = groupDetailedExpensesByTag(items, tags, 'تومان', {
    sortBy: 'date',
    categories: CATEGORIES,
  });
  // Date sort: اسکلت tag (latest 1405/09/26) before نازک‌کاری tag (latest 1405/09/18)
  assert.deepEqual(
    groupedByDate.tagGroups.map((g) => g.tagId),
    [100, 200]
  );
  // Inside tag 200: 1405/09/18 (3) before 1405/09/10 (2)
  assert.deepEqual(
    groupedByDate.tagGroups[1].items.map((i) => i.id),
    [3, 2]
  );
  // Untagged: 1405/09/29 (4) before 1405/09/01 (5)
  assert.deepEqual(
    groupedByDate.untaggedItems.map((i) => i.id),
    [4, 5]
  );
});

test('formatExpenseCategoryWithSubcategories and tag group categoriesLabel display complete nested subcategories without ellipsis', () => {
  const deepExpense = makeExpense({
    id: 11,
    categoryName: 'نازک‌کاری و اجزای معماری',
    subcategory: 'درب / درب اتاقی / چارچوب',
    categoryPath: ['نازک‌کاری و اجزای معماری', 'درب', 'درب اتاقی', 'چارچوب'],
    tagId: 300,
    tagName: 'برچسب تست',
  });
  const legacyOnlySub = makeExpense({
    id: 12,
    categoryName: 'نازک‌کاری و اجزای معماری',
    subcategory: 'درب / درب ضد سرقت / دستگیره هوشمند',
    categoryPath: ['نازک‌کاری و اجزای معماری'],
    tagId: 300,
    tagName: 'برچسب تست',
  });

  assert.equal(
    formatExpenseCategoryWithSubcategories(deepExpense),
    'نازک‌کاری و اجزای معماری (درب › درب اتاقی › چارچوب)'
  );
  assert.equal(
    formatExpenseCategoryWithSubcategories(legacyOnlySub),
    'نازک‌کاری و اجزای معماری (درب › درب ضد سرقت › دستگیره هوشمند)'
  );

  const grouped = groupDetailedExpensesByTag(
    [deepExpense, legacyOnlySub],
    [{ id: 300, projectId: 1, name: 'برچسب تست', percentAdjustment: 0 }],
    'تومان',
    { sortBy: 'category', categories: CATEGORIES }
  );

  assert.equal(grouped.tagGroups.length, 1);
  assert.equal(
    grouped.tagGroups[0].categoriesLabel,
    'نازک‌کاری و اجزای معماری (درب › درب اتاقی › چارچوب)، نازک‌کاری و اجزای معماری (درب › درب ضد سرقت › دستگیره هوشمند)'
  );
  assert.equal(grouped.tagGroups[0].categoriesLabel.includes('...'), false);

  for (const seed of PDF_SAMPLE_EXPENSES) {
    assert.equal(
      seed.title.includes('...'),
      false,
      `Seed expense title should not end with ellipsis: ${seed.title}`
    );
  }
});
