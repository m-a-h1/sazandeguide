import type { MediaFileCategory, ProjectMediaItem } from '../types/app';
import { getTodayJalali, normalizeDigits, parseJalaliDate } from './jalali';
import { formatNumberFa } from './pricing';

export const MAX_PROJECT_MEDIA_BYTES = 12 * 1024 * 1024; // 12 MB (safe for S3 & MongoDB binary fallback)

export interface AllowedMediaExtensionRule {
  extension: string;
  mimeType: string;
  fileCategory: Exclude<MediaFileCategory, 'folder'>;
  inlinePreviewable: boolean;
}

const ALLOWED_EXTENSION_RULES: Record<string, AllowedMediaExtensionRule> = {
  // Images
  jpg: { extension: 'jpg', mimeType: 'image/jpeg', fileCategory: 'image', inlinePreviewable: true },
  jpeg: { extension: 'jpg', mimeType: 'image/jpeg', fileCategory: 'image', inlinePreviewable: true },
  png: { extension: 'png', mimeType: 'image/png', fileCategory: 'image', inlinePreviewable: true },
  webp: { extension: 'webp', mimeType: 'image/webp', fileCategory: 'image', inlinePreviewable: true },
  gif: { extension: 'gif', mimeType: 'image/gif', fileCategory: 'image', inlinePreviewable: true },
  // PDF
  pdf: { extension: 'pdf', mimeType: 'application/pdf', fileCategory: 'pdf', inlinePreviewable: true },
  // Spreadsheets
  xlsx: {
    extension: 'xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileCategory: 'spreadsheet',
    inlinePreviewable: false,
  },
  xls: {
    extension: 'xls',
    mimeType: 'application/vnd.ms-excel',
    fileCategory: 'spreadsheet',
    inlinePreviewable: false,
  },
  csv: { extension: 'csv', mimeType: 'text/csv', fileCategory: 'spreadsheet', inlinePreviewable: true },
  // Documents
  txt: { extension: 'txt', mimeType: 'text/plain', fileCategory: 'document', inlinePreviewable: true },
  doc: { extension: 'doc', mimeType: 'application/msword', fileCategory: 'document', inlinePreviewable: false },
  docx: {
    extension: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    fileCategory: 'document',
    inlinePreviewable: false,
  },
  rtf: { extension: 'rtf', mimeType: 'application/rtf', fileCategory: 'document', inlinePreviewable: false },
  odt: {
    extension: 'odt',
    mimeType: 'application/vnd.oasis.opendocument.text',
    fileCategory: 'document',
    inlinePreviewable: false,
  },
  // Audio
  mp3: { extension: 'mp3', mimeType: 'audio/mpeg', fileCategory: 'audio', inlinePreviewable: true },
  m4a: { extension: 'm4a', mimeType: 'audio/mp4', fileCategory: 'audio', inlinePreviewable: true },
  wav: { extension: 'wav', mimeType: 'audio/wav', fileCategory: 'audio', inlinePreviewable: true },
  ogg: { extension: 'ogg', mimeType: 'audio/ogg', fileCategory: 'audio', inlinePreviewable: true },
  aac: { extension: 'aac', mimeType: 'audio/aac', fileCategory: 'audio', inlinePreviewable: true },
  flac: { extension: 'flac', mimeType: 'audio/flac', fileCategory: 'audio', inlinePreviewable: true },
  webm: { extension: 'webm', mimeType: 'audio/webm', fileCategory: 'audio', inlinePreviewable: true },
  // Video
  mp4: { extension: 'mp4', mimeType: 'video/mp4', fileCategory: 'video', inlinePreviewable: true },
  mov: { extension: 'mov', mimeType: 'video/quicktime', fileCategory: 'video', inlinePreviewable: true },
  m4v: { extension: 'm4v', mimeType: 'video/x-m4v', fileCategory: 'video', inlinePreviewable: true },
  // Archives
  zip: { extension: 'zip', mimeType: 'application/zip', fileCategory: 'archive', inlinePreviewable: false },
  rar: { extension: 'rar', mimeType: 'application/vnd.rar', fileCategory: 'archive', inlinePreviewable: false },
  '7z': { extension: '7z', mimeType: 'application/x-7z-compressed', fileCategory: 'archive', inlinePreviewable: false },
  // Construction CAD & Presentations
  dwg: { extension: 'dwg', mimeType: 'application/acad', fileCategory: 'other', inlinePreviewable: false },
  dxf: { extension: 'dxf', mimeType: 'application/dxf', fileCategory: 'other', inlinePreviewable: false },
  ppt: { extension: 'ppt', mimeType: 'application/vnd.ms-powerpoint', fileCategory: 'other', inlinePreviewable: false },
  pptx: {
    extension: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    fileCategory: 'other',
    inlinePreviewable: false,
  },
};

const MIME_TO_FALLBACK_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'text/csv': 'csv',
  'application/csv': 'csv',
  'text/plain': 'txt',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
};

const UNSAFE_EXTENSIONS = new Set([
  'svg',
  'svgz',
  'html',
  'htm',
  'xhtml',
  'xml',
  'js',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'jsx',
  'php',
  'asp',
  'aspx',
  'jsp',
  'py',
  'rb',
  'sh',
  'bash',
  'bat',
  'cmd',
  'ps1',
  'exe',
  'msi',
  'dll',
  'apk',
  'jar',
  'swf',
]);

const UNSAFE_MIME_TYPES = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'application/xml',
  'text/xml',
  'application/javascript',
  'text/javascript',
  'application/x-msdownload',
  'application/x-sh',
]);

export function sanitizeMediaFileName(rawName: string, fallback = 'file'): string {
  const cleaned = String(rawName ?? '')
    .replace(/[/\\<>:"|?*\u0000-\u001f\u007f]/g, '_')
    .trim()
    .slice(0, 140);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

export function extractFileExtension(fileName: string): string {
  const clean = sanitizeMediaFileName(fileName, '');
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function stripFileExtension(fileName: string): string {
  const clean = sanitizeMediaFileName(fileName, 'فایل');
  const idx = clean.lastIndexOf('.');
  if (idx <= 0) return clean;
  return clean.slice(0, idx).trim() || clean;
}

export function isPeExecutableHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a; // MZ
}

export function isElfExecutableHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  );
}

export function validateAndClassifyUploadFile(params: {
  fileName: string;
  mimeType?: string;
  bytes: Uint8Array;
}): {
  valid: boolean;
  rule?: AllowedMediaExtensionRule;
  safeFileName?: string;
  error?: string;
} {
  const safeFileName = sanitizeMediaFileName(params.fileName, 'file');
  const rawMime = (params.mimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (rawMime && UNSAFE_MIME_TYPES.has(rawMime)) {
    return {
      valid: false,
      error: 'بارگذاری فایل‌های اسکریپتی، HTML یا SVG به دلایل امنیتی مجاز نیست.',
    };
  }

  let ext = extractFileExtension(safeFileName);
  if (ext && UNSAFE_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `فرمت فایل (.${ext}) به دلایل امنیتی مجاز نیست.`,
    };
  }

  if (!ext && rawMime && MIME_TO_FALLBACK_EXT[rawMime]) {
    ext = MIME_TO_FALLBACK_EXT[rawMime];
  }

  const rule = ext ? ALLOWED_EXTENSION_RULES[ext] : undefined;
  if (!rule) {
    return {
      valid: false,
      error:
        'فرمت فایل پشتیبانی نمی‌شود. فرمت‌های مجاز: تصاویر، PDF، اکسل/CSV، ورد/متن، صوت، ویدئو، ZIP/RAR و فایل‌های CAD.',
    };
  }

  if (params.bytes.length === 0) {
    return { valid: false, error: 'فایل انتخاب‌شده خالی است.' };
  }
  if (params.bytes.length > MAX_PROJECT_MEDIA_BYTES) {
    return { valid: false, error: 'حداکثر حجم مجاز برای هر فایل ۱۲ مگابایت است.' };
  }

  if (isPeExecutableHeader(params.bytes) || isElfExecutableHeader(params.bytes)) {
    return {
      valid: false,
      error: 'محتوای فایل با فرمت اجرایی ناسازگار و غیرمجاز است.',
    };
  }

  // Verify magic bytes for strict visual/binary containers
  if (rule.fileCategory === 'image') {
    const b = params.bytes;
    const isJpeg = b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    const isPng =
      b.length >= 8 &&
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v);
    const isWebp =
      b.length >= 12 &&
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
    const isGif =
      b.length >= 6 &&
      b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;

    const match =
      (rule.extension === 'jpg' && isJpeg) ||
      (rule.extension === 'png' && isPng) ||
      (rule.extension === 'webp' && isWebp) ||
      (rule.extension === 'gif' && isGif);
    if (!match) {
      return {
        valid: false,
        error: 'محتوای فایل تصویری با پسوند انتخاب‌شده همخوانی ندارد.',
      };
    }
  } else if (rule.extension === 'pdf') {
    const head = Buffer.from(params.bytes.subarray(0, 8)).toString('ascii');
    if (!head.startsWith('%PDF-')) {
      return { valid: false, error: 'فایل انتخاب‌شده یک سند PDF معتبر نیست.' };
    }
  } else if (
    rule.extension === 'xlsx' ||
    rule.extension === 'docx' ||
    rule.extension === 'pptx' ||
    rule.extension === 'zip'
  ) {
    const b = params.bytes;
    const isZipHeader = b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b;
    if (!isZipHeader) {
      return {
        valid: false,
        error: `ساختار فایل .${rule.extension} معتبر نیست.`,
      };
    }
  }

  const finalFileName = extractFileExtension(safeFileName)
    ? safeFileName
    : `${safeFileName}.${rule.extension}`;

  return {
    valid: true,
    rule,
    safeFileName: finalFileName,
  };
}

export function isInlinePreviewAllowedForMime(mimeType: string, extension: string): boolean {
  const rule = ALLOWED_EXTENSION_RULES[extension.toLowerCase()];
  if (rule) return rule.inlinePreviewable;
  const cleanMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (UNSAFE_MIME_TYPES.has(cleanMime)) return false;
  return (
    cleanMime.startsWith('image/') ||
    cleanMime === 'application/pdf' ||
    cleanMime === 'text/plain' ||
    cleanMime === 'text/csv' ||
    cleanMime.startsWith('audio/') ||
    cleanMime.startsWith('video/')
  );
}

export function normalizeMediaSearchText(raw: string): string {
  return normalizeDigits(String(raw ?? ''))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ۀ/g, 'ه')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function validateMediaMetadataInput(raw: {
  name?: unknown;
  description?: unknown;
  dateJalali?: unknown;
  defaultName?: string;
}): {
  valid: boolean;
  data?: {
    name: string;
    description: string;
    dateJalali: string;
  };
  error?: string;
} {
  const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
  const name = rawName || (raw.defaultName ?? '').trim();
  if (!name || name.length < 1 || name.length > 140) {
    return {
      valid: false,
      error: 'نام فایل یا پوشه باید بین ۱ تا ۱۴۰ کاراکتر باشد.',
    };
  }

  const description =
    typeof raw.description === 'string'
      ? raw.description.trim().slice(0, 1000)
      : '';

  const rawDate = typeof raw.dateJalali === 'string' ? raw.dateJalali.trim() : '';
  const dateJalali = rawDate || getTodayJalali();
  const dateCheck = parseJalaliDate(dateJalali);
  if (!dateCheck.valid || !dateCheck.normalized) {
    return {
      valid: false,
      error: dateCheck.error ?? 'تاریخ واردشده معتبر نیست.',
    };
  }

  return {
    valid: true,
    data: {
      name,
      description,
      dateJalali: dateCheck.normalized,
    },
  };
}

export function getFolderBreadcrumbs(
  items: ProjectMediaItem[],
  currentFolderId: number | null
): Array<{ id: number; name: string }> {
  if (currentFolderId === null) return [];
  const folderById = new Map(
    items.filter((i) => i.kind === 'folder').map((f) => [f.id, f])
  );
  const crumbs: Array<{ id: number; name: string }> = [];
  const visited = new Set<number>();
  let cursor: number | null = currentFolderId;

  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor);
    const folder = folderById.get(cursor);
    if (!folder) break;
    crumbs.unshift({ id: folder.id, name: folder.name });
    cursor = folder.parentFolderId;
  }

  return crumbs;
}

export function isDescendantOrSelfFolder(
  items: ProjectMediaItem[],
  candidateTargetFolderId: number | null,
  movingFolderId: number
): boolean {
  if (candidateTargetFolderId === null) return false;
  if (candidateTargetFolderId === movingFolderId) return true;

  const folderById = new Map(
    items.filter((i) => i.kind === 'folder').map((f) => [f.id, f])
  );
  const visited = new Set<number>();
  let cursor: number | null = candidateTargetFolderId;

  while (cursor !== null && !visited.has(cursor)) {
    if (cursor === movingFolderId) return true;
    visited.add(cursor);
    cursor = folderById.get(cursor)?.parentFolderId ?? null;
  }

  return false;
}

export function collectSubtreeIds(
  items: ProjectMediaItem[],
  rootIds: number[]
): number[] {
  const childrenByParent = new Map<number, number[]>();
  for (const item of items) {
    if (item.parentFolderId !== null) {
      const list = childrenByParent.get(item.parentFolderId) ?? [];
      list.push(item.id);
      childrenByParent.set(item.parentFolderId, list);
    }
  }

  const collected = new Set<number>();
  const stack = [...rootIds];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (collected.has(id)) continue;
    collected.add(id);
    const children = childrenByParent.get(id);
    if (children) {
      for (const childId of children) {
        if (!collected.has(childId)) stack.push(childId);
      }
    }
  }
  return Array.from(collected);
}

export function getFolderPathLabel(
  items: ProjectMediaItem[],
  parentFolderId: number | null
): string {
  const crumbs = getFolderBreadcrumbs(items, parentFolderId);
  if (crumbs.length === 0) return 'ریشهٔ پروژه';
  return crumbs.map((c) => c.name).join(' / ');
}

export type MediaSortBy = 'date_desc' | 'name_asc' | 'size_desc' | 'newest';
export type MediaTypeFilter =
  | 'all'
  | 'folder'
  | 'image'
  | 'pdf'
  | 'spreadsheet'
  | 'document'
  | 'other';

export function filterAndSortMediaItems(params: {
  items: ProjectMediaItem[];
  currentFolderId: number | null;
  searchQuery: string;
  searchAllFolders?: boolean;
  typeFilter: MediaTypeFilter;
  sortBy: MediaSortBy;
}): ProjectMediaItem[] {
  const normalizedQuery = normalizeMediaSearchText(params.searchQuery);
  const isSearching = normalizedQuery.length > 0;
  const searchGlobally = isSearching && (params.searchAllFolders ?? true);

  const filtered = params.items.filter((item) => {
    if (!searchGlobally && item.parentFolderId !== params.currentFolderId) {
      return false;
    }

    if (params.typeFilter !== 'all') {
      if (params.typeFilter === 'other') {
        if (
          item.fileCategory !== 'other' &&
          item.fileCategory !== 'audio' &&
          item.fileCategory !== 'video' &&
          item.fileCategory !== 'archive'
        ) {
          return false;
        }
      } else if (item.fileCategory !== params.typeFilter) {
        return false;
      }
    }

    if (isSearching) {
      const hayName = normalizeMediaSearchText(item.name);
      const hayDesc = normalizeMediaSearchText(item.description);
      const hayFile = normalizeMediaSearchText(item.fileName);
      const hayExt = normalizeMediaSearchText(item.extension);
      return (
        hayName.includes(normalizedQuery) ||
        hayDesc.includes(normalizedQuery) ||
        hayFile.includes(normalizedQuery) ||
        hayExt.includes(normalizedQuery)
      );
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    // Folders always appear first
    if (a.kind !== b.kind) {
      return a.kind === 'folder' ? -1 : 1;
    }
    if (params.sortBy === 'name_asc') {
      return a.name.localeCompare(b.name, 'fa');
    }
    if (params.sortBy === 'size_desc') {
      if (b.sizeBytes !== a.sizeBytes) return b.sizeBytes - a.sizeBytes;
      return b.id - a.id;
    }
    if (params.sortBy === 'date_desc') {
      const cmp = b.dateJalali.localeCompare(a.dateJalali);
      if (cmp !== 0) return cmp;
      return b.id - a.id;
    }
    // newest
    return b.id - a.id;
  });
}

export function formatFileSizeFa(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '۰ بایت';
  if (bytes < 1024) return `${formatNumberFa(bytes)} بایت`;
  if (bytes < 1024 * 1024) {
    return `${formatNumberFa(bytes / 1024, { maxDecimals: 1 })} کیلوبایت`;
  }
  return `${formatNumberFa(bytes / (1024 * 1024), { maxDecimals: 2 })} مگابایت`;
}

export function getMediaCategoryLabel(category: MediaFileCategory): string {
  switch (category) {
    case 'folder':
      return 'پوشه';
    case 'image':
      return 'تصویر';
    case 'pdf':
      return 'PDF';
    case 'spreadsheet':
      return 'اکسل / جدول';
    case 'document':
      return 'سند متنی';
    case 'audio':
      return 'فایل صوتی';
    case 'video':
      return 'ویدئو';
    case 'archive':
      return 'فایل فشرده';
    default:
      return 'سایر فایل‌ها';
  }
}
