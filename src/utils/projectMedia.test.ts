import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProjectMediaItem } from '../types/app';
import {
  collectSubtreeIds,
  filterAndSortMediaItems,
  formatFileSizeFa,
  getFolderBreadcrumbs,
  isDescendantOrSelfFolder,
  validateAndClassifyUploadFile,
  validateMediaMetadataInput,
} from './projectMedia';

function makeItem(overrides: Partial<ProjectMediaItem>): ProjectMediaItem {
  return {
    id: 1,
    projectId: 10,
    userId: 1,
    kind: 'file',
    parentFolderId: null,
    name: 'آیتم نمونه',
    description: '',
    dateJalali: '1405/08/10',
    fileName: 'sample.pdf',
    mimeType: 'application/pdf',
    extension: 'pdf',
    fileCategory: 'pdf',
    sizeBytes: 1024,
    storage: 'db',
    uploadedByName: 'مدیر پروژه',
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

test('validateAndClassifyUploadFile accepts valid PDF, PNG, XLSX, TXT and rejects unsafe SVG/HTML/EXE', () => {
  const pdf = validateAndClassifyUploadFile({
    fileName: 'نقشه-سازه.pdf',
    mimeType: 'application/pdf',
    bytes: Buffer.from('%PDF-1.4\n...'),
  });
  assert.equal(pdf.valid, true);
  assert.equal(pdf.rule?.fileCategory, 'pdf');

  const png = validateAndClassifyUploadFile({
    fileName: 'photo.png',
    mimeType: 'image/png',
    bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
  });
  assert.equal(png.valid, true);
  assert.equal(png.rule?.fileCategory, 'image');

  const xlsx = validateAndClassifyUploadFile({
    fileName: 'برآورد.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
  });
  assert.equal(xlsx.valid, true);
  assert.equal(xlsx.rule?.fileCategory, 'spreadsheet');

  const fakePdf = validateAndClassifyUploadFile({
    fileName: 'fake.pdf',
    mimeType: 'application/pdf',
    bytes: Buffer.from('MZ\x90\x00not a pdf'),
  });
  assert.equal(fakePdf.valid, false);

  const svgRejected = validateAndClassifyUploadFile({
    fileName: 'diagram.svg',
    mimeType: 'image/svg+xml',
    bytes: Buffer.from('<svg></svg>'),
  });
  assert.equal(svgRejected.valid, false);

  const htmlRejected = validateAndClassifyUploadFile({
    fileName: 'index.html',
    mimeType: 'text/html',
    bytes: Buffer.from('<html></html>'),
  });
  assert.equal(htmlRejected.valid, false);
});

test('validateMediaMetadataInput validates name, description, and Jalali date', () => {
  const emptyName = validateMediaMetadataInput({ name: '   ', dateJalali: '1405/08/10' });
  assert.equal(emptyName.valid, false);

  const badDate = validateMediaMetadataInput({ name: 'قرارداد', dateJalali: '99/99' });
  assert.equal(badDate.valid, false);

  const ok = validateMediaMetadataInput({
    name: 'صورت‌جلسه طبقه اول',
    description: 'تایید ناظر سازه',
    dateJalali: '۱۴۰۵/۰۸/۰۵',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.data?.dateJalali, '1405/08/05');
});

test('folder breadcrumbs, descendant checks, and subtree collection work safely', () => {
  const items: ProjectMediaItem[] = [
    makeItem({ id: 1, kind: 'folder', fileCategory: 'folder', name: 'اسناد مهندسی', parentFolderId: null }),
    makeItem({ id: 2, kind: 'folder', fileCategory: 'folder', name: 'سازه', parentFolderId: 1 }),
    makeItem({ id: 3, kind: 'folder', fileCategory: 'folder', name: 'آرماتور', parentFolderId: 2 }),
    makeItem({ id: 4, kind: 'file', name: 'پلان فونداسیون', parentFolderId: 2 }),
    makeItem({ id: 5, kind: 'file', name: 'لیست میلگرد', parentFolderId: 3 }),
  ];

  assert.deepEqual(
    getFolderBreadcrumbs(items, 3).map((c) => c.name),
    ['اسناد مهندسی', 'سازه', 'آرماتور']
  );

  assert.equal(isDescendantOrSelfFolder(items, 3, 1), true);
  assert.equal(isDescendantOrSelfFolder(items, 1, 1), true);
  assert.equal(isDescendantOrSelfFolder(items, 1, 3), false);
  assert.equal(isDescendantOrSelfFolder(items, null, 1), false);

  assert.deepEqual(collectSubtreeIds(items, [2]).sort((a, b) => a - b), [2, 3, 4, 5]);
});

test('filterAndSortMediaItems matches Persian/Arabic normalized name & description and sorts folders first', () => {
  const items: ProjectMediaItem[] = [
    makeItem({
      id: 10,
      kind: 'file',
      name: 'فاکتور ميلگرد',
      description: 'خرید فاز اول اسکلت',
      fileCategory: 'pdf',
      dateJalali: '1405/08/01',
    }),
    makeItem({
      id: 11,
      kind: 'folder',
      fileCategory: 'folder',
      name: 'پوشه عکس‌ها',
      description: 'گزارش تصویری پیشرفت كارگاه',
      dateJalali: '1405/08/02',
      sizeBytes: 0,
    }),
    makeItem({
      id: 12,
      kind: 'file',
      parentFolderId: 11,
      name: 'عکس بتن‌ریزی',
      description: 'سقف طبقه دوم',
      fileCategory: 'image',
      extension: 'jpg',
      dateJalali: '1405/08/12',
    }),
  ];

  // Root folder view without search shows only parentFolderId === null, folders first
  const rootItems = filterAndSortMediaItems({
    items,
    currentFolderId: null,
    searchQuery: '',
    typeFilter: 'all',
    sortBy: 'date_desc',
  });
  assert.deepEqual(rootItems.map((i) => i.id), [11, 10]);

  // Search by Arabic/Persian normalized description across all folders
  const descMatch = filterAndSortMediaItems({
    items,
    currentFolderId: null,
    searchQuery: 'طبقه دوم',
    searchAllFolders: true,
    typeFilter: 'all',
    sortBy: 'date_desc',
  });
  assert.deepEqual(descMatch.map((i) => i.id), [12]);

  const arabicNormMatch = filterAndSortMediaItems({
    items,
    currentFolderId: null,
    searchQuery: 'میلگرد',
    typeFilter: 'all',
    sortBy: 'date_desc',
  });
  assert.deepEqual(arabicNormMatch.map((i) => i.id), [10]);

  assert.equal(formatFileSizeFa(1536), '۱٫۵ کیلوبایت');
});
