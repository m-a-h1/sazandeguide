export const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function normalizeDigits(input: string): string {
  let out = '';
  for (const ch of input) {
    const pIdx = PERSIAN_DIGITS.indexOf(ch);
    if (pIdx !== -1) {
      out += String(pIdx);
      continue;
    }
    const aIdx = ARABIC_DIGITS.indexOf(ch);
    if (aIdx !== -1) {
      out += String(aIdx);
      continue;
    }
    out += ch;
  }
  return out;
}

export function toPersianDigits(input: string | number): string {
  const str = String(input);
  return str.replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

/**
 * Birashk 33-year cycle leap year check for Jalali calendar.
 */
export function isJalaliLeapYear(jy: number): boolean {
  const breaks = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
    2192, 2262, 2324, 2394, 2456, 3178,
  ];
  let bl = breaks.length;
  let jp = breaks[0];
  let jump = 0;
  for (let i = 1; i < bl; i++) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    jp = jm;
  }
  let n = jy - jp;
  if (jump - n < 6) {
    n = n - jump + Math.floor((jump + 4) / 33) * 33;
  }
  let leap = (((n + 1) % 33) - 1) % 4;
  if (leap === -1) leap = 4;
  return leap === 0;
}

export function getDaysInJalaliMonth(jy: number, jm: number): number {
  if (jm >= 1 && jm <= 6) return 31;
  if (jm >= 7 && jm <= 11) return 30;
  if (jm === 12) return isJalaliLeapYear(jy) ? 30 : 29;
  return 0;
}

export interface JalaliParseResult {
  valid: boolean;
  normalized?: string;
  year?: number;
  month?: number;
  day?: number;
  error?: string;
}

export function parseJalaliDate(raw: string): JalaliParseResult {
  const trimmed = normalizeDigits(String(raw ?? '').trim());
  if (!trimmed) {
    return { valid: false, error: 'تاریخ وارد نشده است.' };
  }

  const match = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      error: 'قالب تاریخ باید دقیقاً به صورت YYYY/MM/DD شمسی باشد (نمونه: ۱۴۰۵/۰۷/۲۷).',
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1300 || year > 1500) {
    return {
      valid: false,
      error: 'سال تاریخ باید سال معتبر شمسی (بین ۱۳۰۰ تا ۱۵۰۰) باشد.',
    };
  }

  if (month < 1 || month > 12) {
    return { valid: false, error: 'ماه تاریخ شمسی باید بین ۰۱ تا ۱۲ باشد.' };
  }

  const maxDay = getDaysInJalaliMonth(year, month);
  if (day < 1 || day > maxDay) {
    return {
      valid: false,
      error: `روز تاریخ برای ماه ${JALALI_MONTHS[month - 1]} معتبر نیست.`,
    };
  }

  const normalized = `${String(year).padStart(4, '0')}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
  return { valid: true, normalized, year, month, day };
}

export function formatJalaliDisplay(dateStr: string): string {
  if (!dateStr) return '—';
  return toPersianDigits(normalizeDigits(dateStr));
}

export function compareJalaliDates(a: string, b: string): number {
  const na = normalizeDigits(a);
  const nb = normalizeDigits(b);
  if (na < nb) return -1;
  if (na > nb) return 1;
  return 0;
}

export function isJalaliInRange(
  dateStr: string,
  fromStr?: string,
  toStr?: string
): boolean {
  const target = normalizeDigits(dateStr.trim());
  if (!target) return false;
  if (fromStr && fromStr.trim()) {
    const f = parseJalaliDate(fromStr);
    if (f.valid && f.normalized && target < f.normalized) return false;
  }
  if (toStr && toStr.trim()) {
    const t = parseJalaliDate(toStr);
    if (t.valid && t.normalized && target > t.normalized) return false;
  }
  return true;
}

export function gregorianToJalali(gy: number, gm: number, gd: number): string {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm =
    days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd =
    1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return `${String(jy).padStart(4, '0')}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
}

export function getTodayJalali(referenceDate: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-gregory', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(referenceDate);
    const gy = Number(parts.find((p) => p.type === 'year')?.value);
    const gm = Number(parts.find((p) => p.type === 'month')?.value);
    const gd = Number(parts.find((p) => p.type === 'day')?.value);
    if (Number.isFinite(gy) && Number.isFinite(gm) && Number.isFinite(gd)) {
      return gregorianToJalali(gy, gm, gd);
    }
  } catch {
    // Fallback below if Intl timeZone is unavailable
  }
  return gregorianToJalali(
    referenceDate.getFullYear(),
    referenceDate.getMonth() + 1,
    referenceDate.getDate()
  );
}

/**
 * Exact Jalali to Gregorian conversion matching gregorianToJalali (33-year cycle).
 */
export function jalaliToGregorian(
  jy: number,
  jm: number,
  jd: number
): { gy: number; gm: number; gd: number } {
  const jy1 = jy + 1595;
  let days =
    -355668 +
    365 * jy1 +
    Math.floor(jy1 / 33) * 8 +
    Math.floor(((jy1 % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const isLeapG = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const salA = [0, 31, isLeapG ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (; gm < 13 && gd > salA[gm]; gm++) {
    gd -= salA[gm];
  }
  return { gy, gm, gd };
}

/**
 * Exact integer UTC epoch day count for a Jalali date.
 */
export function jalaliToJulianDay(jy: number, jm: number, jd: number): number {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  return Math.floor(Date.UTC(gy, gm - 1, gd) / 86400000);
}

/**
 * Returns exact calendar day difference: targetDate - baseDate (in days).
 * Positive means targetDate is in the future relative to baseDate; 0 means same day; negative means past.
 */
export function diffJalaliDays(
  baseJalali: string,
  targetJalali: string
): number | null {
  const b = parseJalaliDate(baseJalali);
  const t = parseJalaliDate(targetJalali);
  if (
    !b.valid ||
    !t.valid ||
    b.year === undefined ||
    b.month === undefined ||
    b.day === undefined ||
    t.year === undefined ||
    t.month === undefined ||
    t.day === undefined
  ) {
    return null;
  }
  return (
    jalaliToJulianDay(t.year, t.month, t.day) -
    jalaliToJulianDay(b.year, b.month, b.day)
  );
}

/**
 * Adds signed days to a valid Jalali YYYY/MM/DD date string.
 */
export function addDaysToJalali(baseJalali: string, daysToAdd: number): string | null {
  const parsed = parseJalaliDate(baseJalali);
  if (
    !parsed.valid ||
    parsed.year === undefined ||
    parsed.month === undefined ||
    parsed.day === undefined ||
    !Number.isFinite(daysToAdd)
  ) {
    return null;
  }
  const { gy, gm, gd } = jalaliToGregorian(parsed.year, parsed.month, parsed.day);
  const next = new Date(Date.UTC(gy, gm - 1, gd + Math.trunc(daysToAdd)));
  return gregorianToJalali(
    next.getUTCFullYear(),
    next.getUTCMonth() + 1,
    next.getUTCDate()
  );
}

export const JALALI_WEEKDAYS_SHORT = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const;

export const JALALI_WEEKDAYS_FULL = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
] as const;

/**
 * Returns 0 for Saturday (شنبه) ... 6 for Friday (جمعه).
 */
export function getJalaliWeekdayIndex(jy: number, jm: number, jd: number): number {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  const jsDay = new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 1) % 7;
}

export interface JalaliCalendarCell {
  dateJalali: string;
  day: number;
  inCurrentMonth: boolean;
}

/**
 * Builds a 42-cell (6x7) Saturday-first calendar matrix for the given Jalali year/month.
 */
export function getJalaliMonthGrid(jy: number, jm: number): JalaliCalendarCell[] {
  const daysInMonth = getDaysInJalaliMonth(jy, jm);
  const firstWeekday = getJalaliWeekdayIndex(jy, jm, 1);

  const prevYear = jm === 1 ? jy - 1 : jy;
  const prevMonth = jm === 1 ? 12 : jm - 1;
  const prevDays = getDaysInJalaliMonth(prevYear, prevMonth);

  const nextYear = jm === 12 ? jy + 1 : jy;
  const nextMonth = jm === 12 ? 1 : jm + 1;

  const formatCell = (y: number, m: number, d: number) =>
    `${String(y).padStart(4, '0')}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;

  const cells: JalaliCalendarCell[] = [];

  for (let i = firstWeekday - 1; i >= 0; i--) {
    const day = prevDays - i;
    cells.push({
      dateJalali: formatCell(prevYear, prevMonth, day),
      day,
      inCurrentMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      dateJalali: formatCell(jy, jm, day),
      day,
      inCurrentMonth: true,
    });
  }

  let nextDay = 1;
  while (cells.length < 42) {
    cells.push({
      dateJalali: formatCell(nextYear, nextMonth, nextDay),
      day: nextDay,
      inCurrentMonth: false,
    });
    nextDay++;
  }

  return cells;
}

export function shiftJalaliMonth(
  jy: number,
  jm: number,
  deltaMonths: number
): { year: number; month: number } {
  const totalMonths = jy * 12 + (jm - 1) + Math.trunc(deltaMonths);
  const year = Math.floor(totalMonths / 12);
  const month = ((totalMonths % 12) + 12) % 12 + 1;
  return { year, month };
}

export type ReportRangePreset = 'today' | '7d' | '30d' | 'date';

export interface ResolvedReportDateWindow {
  preset: ReportRangePreset;
  startDateJalali: string;
  endDateJalali: string;
  windowPage: number;
}

/**
 * Resolves inclusive [startDateJalali, endDateJalali] for user/admin report filtering.
 * For '30d', windowPage=1 is [today-29 .. today], windowPage=2 is [today-59 .. today-30], etc.
 */
export function resolveReportDateWindow(params: {
  preset: ReportRangePreset;
  todayJalali?: string;
  selectedDateJalali?: string;
  windowPage?: number;
}): ResolvedReportDateWindow {
  const parsedToday = parseJalaliDate(params.todayJalali ?? '');
  const today =
    parsedToday.valid && parsedToday.normalized
      ? parsedToday.normalized
      : getTodayJalali();

  const safeWindowPage =
    typeof params.windowPage === 'number' &&
    Number.isInteger(params.windowPage) &&
    params.windowPage >= 1
      ? params.windowPage
      : 1;

  if (params.preset === 'date') {
    const parsedSelected = parseJalaliDate(params.selectedDateJalali ?? '');
    const day =
      parsedSelected.valid && parsedSelected.normalized
        ? parsedSelected.normalized
        : today;
    return {
      preset: 'date',
      startDateJalali: day,
      endDateJalali: day,
      windowPage: 1,
    };
  }

  if (params.preset === '7d') {
    return {
      preset: '7d',
      startDateJalali: addDaysToJalali(today, -6) ?? today,
      endDateJalali: today,
      windowPage: 1,
    };
  }

  if (params.preset === '30d') {
    const endOffset = -(safeWindowPage - 1) * 30;
    const startOffset = endOffset - 29;
    return {
      preset: '30d',
      startDateJalali: addDaysToJalali(today, startOffset) ?? today,
      endDateJalali: addDaysToJalali(today, endOffset) ?? today,
      windowPage: safeWindowPage,
    };
  }

  return {
    preset: 'today',
    startDateJalali: today,
    endDateJalali: today,
    windowPage: 1,
  };
}

