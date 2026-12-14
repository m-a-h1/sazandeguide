import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_5_GROUP_CATEGORIES_TEMPLATE } from '../data/defaultCategoryTree';
import { PDF_SAMPLE_EXPENSES } from '../data/pdfSeed';
import {
  formatMigratedFields,
  mapLegacyExpenseTo5GroupPath,
  pathExistsInDefault5GroupTree,
} from './legacyCategoryMigration';

test('DEFAULT_5_GROUP_CATEGORIES_TEMPLATE matches attachment file hierarchy exactly', () => {
  const raw = fs.readFileSync(
    'public/assets/aistudio/category-tree-5-groups_fa1852d9.txt',
    'utf8'
  );
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  interface ParsedNode {
    name: string;
    children: ParsedNode[];
  }
  const roots: ParsedNode[] = [];
  const stack: Array<{ depth: number; node: ParsedNode }> = [];
  for (const line of lines.slice(1)) {
    const m = line.match(/^([│ ]*)(├── |└── )(.*)$/);
    assert.ok(m, `Expected tree line to match format: ${line}`);
    const depth = m[1].length / 4;
    const name = m[3].replace(/\s+/g, ' ').trim();
    const node: ParsedNode = { name, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].depth >= depth) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].node.children.push(node);
    }
    stack.push({ depth, node });
  }

  const simplify = (
    list: Array<{ name: string; children?: Array<any> }>
  ): ParsedNode[] =>
    list.map((n) => ({ name: n.name, children: simplify(n.children ?? []) }));

  assert.deepEqual(
    simplify(DEFAULT_5_GROUP_CATEGORIES_TEMPLATE),
    roots
  );
});

test('all 86 PDF legacy seed expenses and Project 2 legacy expenses map to valid 5-group paths', () => {
  for (const item of PDF_SAMPLE_EXPENSES) {
    const mapped = mapLegacyExpenseTo5GroupPath(item);
    assert.ok(
      pathExistsInDefault5GroupTree(mapped),
      `Expected valid 5-group path for "${item.title}": got ${mapped.join(' > ')}`
    );
  }

  const rebars = mapLegacyExpenseTo5GroupPath({
    title: 'میلگرد',
    categoryName: 'مواد و مصالح',
    subcategory: 'میلگرد',
  });
  assert.deepEqual(rebars, ['مصالح پایه و سازه', 'میلگرد']);

  const joist = mapLegacyExpenseTo5GroupPath({
    title: 'تیرچه',
    categoryName: 'مواد و مصالح',
    subcategory: '',
  });
  assert.deepEqual(joist, ['مصالح پایه و سازه', 'تیرچه', 'تیرچه']);

  const rebarLabor = mapLegacyExpenseTo5GroupPath({
    title: 'ارماتوربند',
    categoryName: 'پیمان و اجرا',
    subcategory: '',
  });
  assert.deepEqual(rebarLabor, [
    'پیمان، دستمزد و ابزار کار',
    'هزینه های پیمان و دستمزد',
    'پیمان',
    'آرماتوربندی',
  ]);

  const formatted = formatMigratedFields(rebarLabor);
  assert.equal(formatted.categoryName, 'پیمان، دستمزد و ابزار کار');
  assert.equal(formatted.subcategory, 'هزینه های پیمان و دستمزد / پیمان / آرماتوربندی');
});

test('expenses already belonging to one of the 5 main groups keep their exact path', () => {
  const existing = mapLegacyExpenseTo5GroupPath({
    title: 'سیمان',
    categoryName: 'مصالح پایه و سازه',
    subcategory: 'مصالح / سیمان',
    categoryPath: ['مصالح پایه و سازه', 'مصالح', 'سیمان'],
  });
  assert.deepEqual(existing, ['مصالح پایه و سازه', 'مصالح', 'سیمان']);
});
