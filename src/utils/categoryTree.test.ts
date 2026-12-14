import test from 'node:test';
import assert from 'node:assert/strict';
import type { CategoryItem, ExpenseItem } from '../types/app';
import {
  DEFAULT_5_GROUP_CATEGORIES_TEMPLATE,
  cloneDefault5GroupCategories,
} from '../data/defaultCategoryTree';
import {
  addChildNodeAtPath,
  buildCategoryRateKey,
  computeCategoryTreeRollup,
  countCategoryTreeNodes,
  deleteNodeAtPath,
  findCategoryBranchByPath,
  getExpenseCategoryPath,
  moveChildNodeAtPath,
  remapCategoryRateKeysForRename,
  renameNodeAtPath,
  resolveHierarchicalCategoryRate,
  splitLegacySubcategoryPath,
} from './categoryTree';
import { calculateProjectValuation } from './pricing';

test('Default 5-group template preserves exact 5 root groups, deep branches, and fractions like 16*1/2', () => {
  assert.equal(DEFAULT_5_GROUP_CATEGORIES_TEMPLATE.length, 5);
  assert.deepEqual(
    DEFAULT_5_GROUP_CATEGORIES_TEMPLATE.map((g) => g.name),
    [
      'مصالح پایه و سازه',
      'نازک‌کاری و اجزای معماری',
      'تأسیسات و تجهیزات ساختمان',
      'پیمان، دستمزد و ابزار کار',
      'هزینه‌های اداری، مجوز، مالی و فروش',
    ]
  );

  const clonedCategories: CategoryItem[] = cloneDefault5GroupCategories().map(
    (c, idx) => ({
      id: idx + 1,
      projectId: 1,
      name: c.name,
      sortOrder: c.sortOrder,
      subcategories: c.subcategories,
      children: c.children,
    })
  );

  // Depth 4 check: نازک‌کاری و اجزای معماری -> درب -> درب اتاقی -> چارچوب
  const doorFrame = findCategoryBranchByPath(clonedCategories, [
    'نازک‌کاری و اجزای معماری',
    'درب',
    'درب اتاقی',
    'چارچوب',
  ]);
  assert.ok(doorFrame.node);
  assert.equal(doorFrame.node?.name, 'چارچوب');

  // Fraction in node name ("زانو 16*1/2") must remain intact
  const kneeFitting = findCategoryBranchByPath(clonedCategories, [
    'تأسیسات و تجهیزات ساختمان',
    'تاسیسات مکانیکی',
    'آب (فاز 1)',
    'زانو 16*1/2',
  ]);
  assert.ok(kneeFitting.node);
  assert.equal(kneeFitting.node?.name, 'زانو 16*1/2');
  assert.deepEqual(splitLegacySubcategoryPath('تاسیسات مکانیکی / آب (فاز 1) / زانو 16*1/2'), [
    'تاسیسات مکانیکی',
    'آب (فاز 1)',
    'زانو 16*1/2',
  ]);

  // Every group contains nodes
  const totalChildNodes = clonedCategories.reduce(
    (sum, c) => sum + countCategoryTreeNodes(c.children),
    0
  );
  assert.ok(totalChildNodes > 200);
});

test('Tree mutations support unlimited depth (5+ levels), rename, move, and delete cleanly', () => {
  const initial = cloneDefault5GroupCategories()[0].children; // مصالح پایه و سازه
  const level4 = addChildNodeAtPath(initial, ['میلگرد', 'میلگرد 8'], 'شاخه ۱۲ متری');
  const level5 = addChildNodeAtPath(
    level4,
    ['میلگرد', 'میلگرد 8', 'شاخه ۱۲ متری'],
    'ذوب آهن'
  );
  const renamed = renameNodeAtPath(
    level5,
    ['میلگرد', 'میلگرد 8', 'شاخه ۱۲ متری', 'ذوب آهن'],
    'اصفهان'
  );

  const mockCats: CategoryItem[] = [
    {
      id: 1,
      projectId: 1,
      name: 'مصالح پایه و سازه',
      sortOrder: 1,
      subcategories: [],
      children: renamed,
    },
  ];
  const foundDeep = findCategoryBranchByPath(mockCats, [
    'مصالح پایه و سازه',
    'میلگرد',
    'میلگرد 8',
    'شاخه ۱۲ متری',
    'اصفهان',
  ]);
  assert.equal(foundDeep.node?.name, 'اصفهان');

  const moved = moveChildNodeAtPath(renamed, ['میلگرد', 'میلگرد 12'], 'up');
  const rebarChildren = moved.find((n) => n.name === 'میلگرد')?.children ?? [];
  assert.equal(rebarChildren[0]?.name, 'میلگرد 12');

  const afterDelete = deleteNodeAtPath(renamed, ['میلگرد', 'میلگرد 8', 'شاخه ۱۲ متری']);
  const rebarAfterDel = afterDelete.find((n) => n.name === 'میلگرد')?.children ?? [];
  const rebar8 = rebarAfterDel.find((n) => n.name === 'میلگرد 8');
  assert.equal(rebar8?.children.length, 0);
});

test('Hierarchical category rate inheritance resolves deepest rate, distinguishes duplicate leaf names across branches, and remaps renames', () => {
  const rates: Record<string, number> = {
    [buildCategoryRateKey(['مصالح پایه و سازه'])]: 10,
    [buildCategoryRateKey(['مصالح پایه و سازه', 'میلگرد'])]: 20,
    [buildCategoryRateKey(['مصالح پایه و سازه', 'میلگرد', 'ورق'])]: 35,
    [buildCategoryRateKey(['مصالح پایه و سازه', 'پروفیل', 'ورق'])]: 0,
  };

  // Sibling leaf inherits root (10%)
  const cement = resolveHierarchicalCategoryRate(
    ['مصالح پایه و سازه', 'مصالح', 'سیمان'],
    rates
  );
  assert.equal(cement.rate, 10);
  assert.deepEqual(cement.inheritedFromPath, ['مصالح پایه و سازه']);

  // Explicit 35% on میلگرد > ورق vs explicit 0% on پروفیل > ورق (same leaf name, distinct branches!)
  const rebarSheet = resolveHierarchicalCategoryRate(
    ['مصالح پایه و سازه', 'میلگرد', 'ورق'],
    rates
  );
  const profileSheet = resolveHierarchicalCategoryRate(
    ['مصالح پایه و سازه', 'پروفیل', 'ورق'],
    rates
  );
  assert.equal(rebarSheet.rate, 35);
  assert.equal(rebarSheet.isExplicitAtTarget, true);
  assert.equal(profileSheet.rate, 0);
  assert.equal(profileSheet.isExplicitAtTarget, true);

  // Mid-tree inheritance when leaf is not explicitly set
  const rebar12 = resolveHierarchicalCategoryRate(
    ['مصالح پایه و سازه', 'میلگرد', 'میلگرد 12'],
    rates
  );
  assert.equal(rebar12.rate, 20);
  assert.deepEqual(rebar12.inheritedFromPath, ['مصالح پایه و سازه', 'میلگرد']);

  // Rename cascade updates node + descendants
  const remapped = remapCategoryRateKeysForRename(
    rates,
    ['مصالح پایه و سازه', 'میلگرد'],
    'فولاد و میلگرد'
  );
  assert.equal(remapped['مصالح پایه و سازه > فولاد و میلگرد'], 20);
  assert.equal(remapped['مصالح پایه و سازه > فولاد و میلگرد > ورق'], 35);
  assert.equal(remapped['مصالح پایه و سازه > میلگرد'], undefined);
});

test('Parent-share rollup computes exact % of parent price on roots, mid-tree nodes, leaves, and items', () => {
  const categories: CategoryItem[] = [
    {
      id: 1,
      projectId: 1,
      name: 'مصالح پایه و سازه',
      sortOrder: 1,
      subcategories: ['میلگرد', 'مصالح'],
      children: [
        {
          id: 'r',
          name: 'میلگرد',
          children: [
            { id: 'r8', name: 'میلگرد 8', children: [] },
            { id: 'r12', name: 'میلگرد 12', children: [] },
          ],
        },
        { id: 'm', name: 'مصالح', children: [] },
      ],
    },
    {
      id: 2,
      projectId: 1,
      name: 'پیمان، دستمزد و ابزار کار',
      sortOrder: 2,
      subcategories: [],
      children: [],
    },
  ];

  // Construct 4 expenses totaling 1,000 base:
  // - Directly on میلگرد (mid-tree landing!): 200
  // - On میلگرد > میلگرد 8: 200
  // - On میلگرد > میلگرد 12: 400
  //   => میلگرد total = 800 (200 direct + 200 + 400).
  //      Inside میلگرد: direct item = 25%, میلگرد 8 = 25%, میلگرد 12 = 50% (sum = 100%)
  // - On مصالح: 200 => مصالح پایه و سازه total = 1000 (100% of project)
  const expenses: ExpenseItem[] = [
    {
      id: 1,
      projectId: 1,
      categoryId: 1,
      categoryName: 'مصالح پایه و سازه',
      subcategory: 'میلگرد',
      categoryPath: ['مصالح پایه و سازه', 'میلگرد'],
      dateJalali: '1405/08/01',
      title: 'حمل مستقیم میلگرد',
      baseAmount: 200,
      overridePercent: null,
      source: 'جزئیات',
    },
    {
      id: 2,
      projectId: 1,
      categoryId: 1,
      categoryName: 'مصالح پایه و سازه',
      subcategory: 'میلگرد / میلگرد 8',
      categoryPath: ['مصالح پایه و سازه', 'میلگرد', 'میلگرد 8'],
      dateJalali: '1405/08/01',
      title: 'میلگرد ۸ کلاف',
      baseAmount: 200,
      overridePercent: null,
      source: 'جزئیات',
    },
    {
      id: 3,
      projectId: 1,
      categoryId: 1,
      categoryName: 'مصالح پایه و سازه',
      subcategory: 'میلگرد / میلگرد 12',
      categoryPath: ['مصالح پایه و سازه', 'میلگرد', 'میلگرد 12'],
      dateJalali: '1405/08/01',
      title: 'میلگرد ۱۲ شاخه',
      baseAmount: 400,
      overridePercent: null,
      source: 'جزئیات',
    },
    {
      id: 4,
      projectId: 1,
      categoryId: 1,
      categoryName: 'مصالح پایه و سازه',
      subcategory: 'مصالح',
      categoryPath: ['مصالح پایه و سازه', 'مصالح'],
      dateJalali: '1405/08/01',
      title: 'سیمان تیپ ۲',
      baseAmount: 200,
      overridePercent: null,
      source: 'جزئیات',
    },
  ];

  const val = calculateProjectValuation({
    expenses,
    categories,
    categoryRates: {
      'مصالح پایه و سازه': 0,
      'مصالح پایه و سازه > میلگرد > میلگرد 12': 25, // 400 -> 500 estimated
    },
    areaSqm: null,
  });

  // Base total = 1000, Estimated total = 200 + 200 + 500 + 200 = 1100
  assert.equal(val.totalBaseAmount, 1000);
  assert.equal(val.totalEstimatedAmount, 1100);

  const root = val.categoryTreeBreakdown![0];
  assert.equal(root.name, 'مصالح پایه و سازه');
  assert.equal(root.shareOfParentBasePercent, 100);
  assert.equal(root.shareOfParentEstimatedPercent, 100);

  const rebarNode = root.children.find((c) => c.name === 'میلگرد')!;
  const matNode = root.children.find((c) => c.name === 'مصالح')!;
  assert.equal(rebarNode.totalBaseAmount, 800);
  assert.equal(rebarNode.totalEstimatedAmount, 900);
  assert.equal(rebarNode.shareOfParentBasePercent, 80); // 800 / 1000
  assert.equal(matNode.shareOfParentBasePercent, 20); // 200 / 1000

  const rebar8 = rebarNode.children.find((c) => c.name === 'میلگرد 8')!;
  const rebar12 = rebarNode.children.find((c) => c.name === 'میلگرد 12')!;
  assert.equal(rebar8.shareOfParentBasePercent, 25); // 200 / 800
  assert.equal(rebar12.shareOfParentBasePercent, 50); // 400 / 800
  assert.ok(Math.abs(rebar12.shareOfParentEstimatedPercent - (500 / 900) * 100) < 0.01);

  // Item 1 landed directly on میلگرد -> share of direct parent میلگرد base = 200 / 800 = 25%
  assert.equal(val.items[0].shareOfDirectParentBasePercent, 25);
  // Item 2 is sole item in میلگرد 8 -> 100% of میلگرد 8
  assert.equal(val.items[1].shareOfDirectParentBasePercent, 100);
  assert.equal(val.items[1].shareOfDirectParentEstimatedPercent, 100);

  // Also test rollup directly with virtual fallback path
  const rollupOnly = computeCategoryTreeRollup(categories, val.items);
  assert.equal(rollupOnly.tree.length, 2);
  assert.deepEqual(getExpenseCategoryPath(expenses[2]), [
    'مصالح پایه و سازه',
    'میلگرد',
    'میلگرد 12',
  ]);
});
