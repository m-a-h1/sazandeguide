import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToJalali,
  compareJalaliDates,
  diffJalaliDays,
  formatJalaliDisplay,
  getJalaliMonthGrid,
  getTodayJalali,
  gregorianToJalali,
  isJalaliInRange,
  isJalaliLeapYear,
  parseJalaliDate,
  resolveReportDateWindow,
  shiftJalaliMonth,
} from './jalali';

test('parseJalaliDate validates standard YYYY/MM/DD Persian dates', () => {
  const valid = parseJalaliDate('1405/07/27');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized, '1405/07/27');

  const persianDigits = parseJalaliDate('۱۴۰۵/۰۷/۲۷');
  assert.equal(persianDigits.valid, true);
  assert.equal(persianDigits.normalized, '1405/07/27');
});

test('parseJalaliDate rejects Gregorian dates, text, and invalid days', () => {
  assert.equal(parseJalaliDate('2026/11/20').valid, false);
  assert.equal(parseJalaliDate('امروز').valid, false);
  assert.equal(parseJalaliDate('1405-07-27').valid, false);
  assert.equal(parseJalaliDate('1405/07/31').valid, false); // Mehr has 30 days
  assert.equal(parseJalaliDate('1405/12/30').valid, false); // 1405 is not leap
  assert.equal(isJalaliLeapYear(1403), true);
  assert.equal(parseJalaliDate('1403/12/30').valid, true);
});

test('compareJalaliDates and isJalaliInRange work chronologically', () => {
  assert.equal(compareJalaliDates('1405/06/31', '1405/07/01'), -1);
  assert.equal(compareJalaliDates('1405/07/27', '1405/07/27'), 0);
  assert.equal(isJalaliInRange('1405/07/15', '1405/07/01', '1405/07/30'), true);
  assert.equal(isJalaliInRange('1405/08/01', '1405/07/01', '1405/07/30'), false);
});

test('formatJalaliDisplay converts digits to Persian and gregorianToJalali converts accurately', () => {
  assert.equal(formatJalaliDisplay('1405/07/27'), '۱۴۰۵/۰۷/۲۷');
  assert.equal(gregorianToJalali(2026, 10, 19), '1405/07/27');
});

test('diffJalaliDays and addDaysToJalali compute exact calendar day offsets across months and leap years', () => {
  assert.equal(diffJalaliDays('1405/06/30', '1405/07/01'), 2); // Shahrivar has 31 days
  assert.equal(diffJalaliDays('1405/07/29', '1405/08/01'), 2); // Mehr has 30 days
  assert.equal(diffJalaliDays('1403/12/29', '1404/01/01'), 2); // 1403 is leap year (30 Esfand)
  assert.equal(diffJalaliDays('1405/12/29', '1406/01/01'), 1); // 1405 is non-leap
  assert.equal(addDaysToJalali('1405/09/10', 3), '1405/09/13');
  assert.equal(addDaysToJalali('1405/06/30', 2), '1405/07/01');
});

test('getJalaliMonthGrid builds 42-cell Saturday-first matrix and shiftJalaliMonth wraps years', () => {
  const grid = getJalaliMonthGrid(1405, 7); // Mehr 1405 has 30 days
  assert.equal(grid.length, 42);
  const currentMonthCells = grid.filter((c) => c.inCurrentMonth);
  assert.equal(currentMonthCells.length, 30);
  assert.equal(currentMonthCells[0].dateJalali, '1405/07/01');
  assert.equal(currentMonthCells[29].dateJalali, '1405/07/30');

  assert.deepEqual(shiftJalaliMonth(1405, 1, -1), { year: 1404, month: 12 });
  assert.deepEqual(shiftJalaliMonth(1405, 12, 1), { year: 1406, month: 1 });
});

test('resolveReportDateWindow supports today, 7d, paginated 30d windows, and specific Jalali date', () => {
  const todayWin = resolveReportDateWindow({
    preset: 'today',
    todayJalali: '1405/09/21',
  });
  assert.equal(todayWin.startDateJalali, '1405/09/21');
  assert.equal(todayWin.endDateJalali, '1405/09/21');

  const sevenWin = resolveReportDateWindow({
    preset: '7d',
    todayJalali: '1405/09/21',
  });
  assert.equal(sevenWin.startDateJalali, '1405/09/15');
  assert.equal(sevenWin.endDateJalali, '1405/09/21');
  assert.equal(diffJalaliDays(sevenWin.startDateJalali, sevenWin.endDateJalali), 6);

  const p1 = resolveReportDateWindow({
    preset: '30d',
    todayJalali: '1405/09/21',
    windowPage: 1,
  });
  assert.equal(p1.endDateJalali, '1405/09/21');
  assert.equal(diffJalaliDays(p1.startDateJalali, p1.endDateJalali), 29);

  const p2 = resolveReportDateWindow({
    preset: '30d',
    todayJalali: '1405/09/21',
    windowPage: 2,
  });
  assert.equal(diffJalaliDays(p2.endDateJalali, p1.startDateJalali), 1);
  assert.equal(diffJalaliDays(p2.startDateJalali, p2.endDateJalali), 29);

  const specific = resolveReportDateWindow({
    preset: 'date',
    todayJalali: '1405/09/21',
    selectedDateJalali: '۱۴۰۵/۰۸/۰۵',
  });
  assert.equal(specific.startDateJalali, '1405/08/05');
  assert.equal(specific.endDateJalali, '1405/08/05');
});

test('getTodayJalali resolves date consistently in Asia/Tehran timezone across UTC midnight', () => {
  // 2026-10-19T22:00:00Z is 2026-10-20 01:30 in Asia/Tehran (+03:30) => 1405/07/28
  const utcLateNight = new Date('2026-10-19T22:00:00.000Z');
  assert.equal(getTodayJalali(utcLateNight), '1405/07/28');
});
