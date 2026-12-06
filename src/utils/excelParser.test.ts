import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import type { ExpenseItem, ExpenseTag } from '../types/app';
import {
  createDetailedExpensesExportWorkbook,
  createSampleTemplateWorkbook,
  inspectSheet,
  readWorkbookFromArrayBuffer,
  validateMappedExcelRows,
  validateStrictExcelAmount,
} from './excelParser';

test('Sample template workbook passes strict 5-column inspection and validation', () => {
  const bytes = createSampleTemplateWorkbook();
  const wb = readWorkbookFromArrayBuffer(bytes.buffer as ArrayBuffer);
  assert.equal(wb.SheetNames.length, 1);

  const inspection = inspectSheet(wb, wb.SheetNames[0]);
  assert.equal(inspection.exactOrderMatch, true);
  assert.equal(inspection.exactHeaderMatch, true);
  assert.equal(inspection.hasExtraColumns, false);

  const summary = validateMappedExcelRows(inspection, inspection.suggestedMapping);
  assert.equal(summary.structuralErrors.length, 0);
  assert.equal(summary.invalidRows.length, 0);
  assert.equal(summary.validRows.length, 7);
});

test('Strict amount validation rejects currency words, commas, formulas, and letters', () => {
  assert.equal(validateStrictExcelAmount('18010058501').valid, true);
  assert.equal(validateStrictExcelAmount('18,010,058,501').valid, false);
  assert.equal(validateStrictExcelAmount('18010058501 تومان').valid, false);
  assert.equal(validateStrictExcelAmount('=SUM(A1:A2)').valid, false);
  assert.equal(validateStrictExcelAmount('').valid, false);
});

test('Excel parser detects extra columns, skips summary rows, and reports invalid dates/amounts in Persian', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['دسته اصلی', 'زیردسته / بخش', 'تاریخ هزینه', 'نام هزینه', 'مبلغ پایه', 'ستون اضافه'],
    ['مواد و مصالح', 'سازه و اسکلت', '1405/07/27', 'آهن و میلگرد', '18010058501', 'اضافی'],
    ['مواد و مصالح', 'سازه و اسکلت', 'امروز', 'بتن آماده', '8210670130', ''],
    ['پیمان و اجرا', 'سفت‌کاری', '1405/07/27', 'جمع کل', '26220728631', ''],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'برگه۱');
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const loaded = readWorkbookFromArrayBuffer(bytes);
  const inspection = inspectSheet(loaded, 'برگه۱');
  assert.equal(inspection.hasExtraColumns, true);
  assert.ok(inspection.extraColumnsWarning);

  const summary = validateMappedExcelRows(inspection, inspection.suggestedMapping);
  assert.equal(summary.validRows.length, 1);
  assert.equal(summary.invalidRows.length, 1);
  assert.equal(summary.ignoredSummaryRows.length, 1);
  assert.equal(summary.totalValidAmount, 18010058501);
});

test('createDetailedExpensesExportWorkbook exports separate rows, metrics/quantities, label sum rows, and small general report at the end', () => {
  const tags: ExpenseTag[] = [
    { id: 10, projectId: 1, name: 'میلگرد ۱۶', percentAdjustment: 0 },
  ];
  const detailedItems: ExpenseItem[] = [
    {
      id: 1,
      projectId: 1,
      categoryId: 1,
      categoryName: 'مواد و مصالح',
      subcategory: 'اسکلت',
      dateJalali: '1405/08/01',
      title: 'میلگرد نوبت اول',
      baseAmount: 350000000,
      overridePercent: null,
      source: 'جزئیات',
      entryMode: 'detailed',
      unitType: 'weight',
      quantity: 10,
      itemCount: 80,
      weightUnit: 'ton',
      unitPrice: 35000000,
      tagId: 10,
      tagName: 'میلگرد ۱۶',
      description: 'فاکتور ۱',
      images: [],
    },
    {
      id: 2,
      projectId: 1,
      categoryId: 1,
      categoryName: 'مواد و مصالح',
      subcategory: 'اسکلت',
      dateJalali: '1405/08/05',
      title: 'میلگرد نوبت دوم',
      baseAmount: 210000000,
      overridePercent: null,
      source: 'جزئیات',
      entryMode: 'detailed',
      unitType: 'weight',
      quantity: 5,
      itemCount: 40,
      weightUnit: 'ton',
      unitPrice: 42000000,
      tagId: 10,
      tagName: 'میلگرد ۱۶',
      description: 'فاکتور ۲',
      images: [],
    },
    {
      id: 3,
      projectId: 1,
      categoryId: 2,
      categoryName: 'پیمان و اجرا',
      subcategory: 'تأسیسات',
      dateJalali: '1405/08/08',
      title: 'لوله‌کشی طبقه اول',
      baseAmount: 60000000,
      overridePercent: null,
      source: 'جزئیات',
      entryMode: 'detailed',
      unitType: 'meter',
      quantity: 120,
      weightUnit: null,
      unitPrice: 500000,
      tagId: null,
      tagName: '',
      description: '',
      images: [],
    },
  ];
  const allExpenses: ExpenseItem[] = [
    ...detailedItems,
    {
      id: 4,
      projectId: 1,
      categoryId: 3,
      categoryName: 'اداری و تشکیلاتی',
      subcategory: 'دفتر',
      dateJalali: '1405/08/10',
      title: 'اجاره دفتر',
      baseAmount: 80000000,
      overridePercent: null,
      source: 'دستی',
      entryMode: 'general',
    },
  ];

  const bytes = createDetailedExpensesExportWorkbook({
    projectName: 'پروژه تست',
    currency: 'تومان',
    areaSqm: 1000,
    usefulAreaSqm: 800,
    items: detailedItems,
    allProjectExpenses: allExpenses,
    tags,
  });

  const wb = XLSX.read(bytes, { type: 'array' });
  assert.equal(wb.SheetNames.length, 1);
  const ws = wb.Sheets[wb.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json<(string | number)[]>(ws, {
    header: 1,
    defval: '',
  });

  // Check separate rows for both tagged items and untagged item
  const itemRow1 = matrix.find((r) => r[2] === 'میلگرد نوبت اول');
  const itemRow2 = matrix.find((r) => r[2] === 'میلگرد نوبت دوم');
  const itemRow3 = matrix.find((r) => r[2] === 'لوله‌کشی طبقه اول');
  assert.ok(itemRow1 && itemRow2 && itemRow3);
  assert.equal(itemRow1[7], 10);
  assert.equal(itemRow1[8], 'تن');
  assert.equal(itemRow1[9], 80);
  assert.equal(itemRow1[11], 350000000);
  assert.equal(itemRow3[7], 120);
  assert.equal(itemRow3[8], 'متر');

  // Check extra label sum row
  const tagSumRow = matrix.find(
    (r) => r[0] === 'جمع برچسب' && r[1] === 'میلگرد ۱۶'
  );
  assert.ok(tagSumRow);
  assert.equal(tagSumRow[7], 15);
  assert.equal(tagSumRow[8], 'تن');
  assert.equal(tagSumRow[9], 120);
  assert.equal(tagSumRow[11], 560000000);

  // Check untagged subtotal and grand total
  const untaggedSumRow = matrix.find((r) => r[0] === 'جمع بدون برچسب');
  assert.ok(untaggedSumRow);
  assert.equal(untaggedSumRow[11], 60000000);

  const grandTotalRow = matrix.find((r) => r[0] === 'جمع کل');
  assert.ok(grandTotalRow);
  assert.equal(grandTotalRow[11], 620000000);

  // Check small general report section at the end
  const generalHeaderIdx = matrix.findIndex(
    (r) => r[0] === 'گزارش کلی خلاصه (متریک‌ها و دسته‌بندی‌ها)'
  );
  assert.ok(generalHeaderIdx > 0);
  const weightMetricRow = matrix.find(
    (r, idx) => idx > generalHeaderIdx && r[0] === 'مجموع وزن کل (تن)'
  );
  assert.ok(weightMetricRow);
  assert.equal(weightMetricRow[1], 15);

  const meterMetricRow = matrix.find(
    (r, idx) => idx > generalHeaderIdx && r[0] === 'مجموع متراژ کل'
  );
  assert.ok(meterMetricRow);
  assert.equal(meterMetricRow[1], 120);

  const perSqmRow = matrix.find(
    (r, idx) =>
      idx > generalHeaderIdx &&
      typeof r[0] === 'string' &&
      r[0].includes('زیربنای کل')
  );
  assert.ok(perSqmRow);
  assert.equal(perSqmRow[1], 620000);

  const catSummaryTitleIdx = matrix.findIndex(
    (r) => r[0] === 'خلاصه بر اساس دسته‌بندی'
  );
  assert.ok(catSummaryTitleIdx > generalHeaderIdx);
  const materialsCatRow = matrix.find(
    (r, idx) => idx > catSummaryTitleIdx && r[1] === 'مواد و مصالح'
  );
  assert.ok(materialsCatRow);
  assert.equal(materialsCatRow[3], 15000);
  assert.equal(materialsCatRow[8], 560000000);
});

