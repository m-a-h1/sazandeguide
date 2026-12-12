'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  formatJalaliDisplay,
  getJalaliMonthGrid,
  getTodayJalali,
  JALALI_MONTHS,
  JALALI_WEEKDAYS_SHORT,
  parseJalaliDate,
  shiftJalaliMonth,
  toPersianDigits,
} from '../utils/jalali';

interface JalaliDatePickerProps {
  value: string;
  onChange: (dateJalali: string) => void;
  label?: string;
  id?: string;
  align?: 'right' | 'left';
  isActive?: boolean;
}

export function JalaliDatePicker({
  value,
  onChange,
  label,
  id,
  align = 'right',
  isActive = false,
}: JalaliDatePickerProps) {
  const todayJalali = getTodayJalali();
  const parsedValue = parseJalaliDate(value);
  const parsedToday = parseJalaliDate(todayJalali);
  const initialYear = parsedValue.year ?? parsedToday.year ?? 1405;
  const initialMonth = parsedValue.month ?? parsedToday.month ?? 1;

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const p = parseJalaliDate(value);
    if (p.valid && p.year && p.month) {
      setViewYear(p.year);
      setViewMonth(p.month);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const cells = getJalaliMonthGrid(viewYear, viewMonth);
  const normalizedSelected = parsedValue.valid ? parsedValue.normalized : '';
  const isTodaySelected = normalizedSelected === todayJalali;

  return (
    <div ref={containerRef} className="relative inline-block">
      {label && (
        <label
          htmlFor={id}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          {label}
        </label>
      )}
      <button
        id={id}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
          isActive || open
            ? 'border-slate-900 bg-slate-900 text-white'
            : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
        }`}
      >
        <Calendar className="h-3.5 w-3.5 shrink-0" />
        <span>{formatJalaliDisplay(normalizedSelected || todayJalali)}</span>
        {isTodaySelected && (
          <span
            className={`text-[11px] font-medium ${
              isActive || open ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            (امروز)
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="تقویم شمسی"
          className={`absolute top-full z-50 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-lg ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          {/* Month / Year header */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <button
              type="button"
              onClick={() => {
                const prev = shiftJalaliMonth(viewYear, viewMonth, -1);
                setViewYear(prev.year);
                setViewMonth(prev.month);
              }}
              aria-label="ماه قبل"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="text-xs font-bold text-slate-900 tabular-nums">
              {JALALI_MONTHS[viewMonth - 1]} {toPersianDigits(viewYear)}
            </div>
            <button
              type="button"
              onClick={() => {
                const next = shiftJalaliMonth(viewYear, viewMonth, 1);
                setViewYear(next.year);
                setViewMonth(next.month);
              }}
              aria-label="ماه بعد"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          {/* Weekday headings */}
          <div className="mt-2 grid grid-cols-7 gap-1 text-center">
            {JALALI_WEEKDAYS_SHORT.map((wd) => (
              <div
                key={wd}
                className="py-1 text-[11px] font-semibold text-slate-400"
              >
                {wd}
              </div>
            ))}
          </div>

          {/* Days grid */}
          <div className="mt-1 grid grid-cols-7 gap-1">
            {cells.map((cell) => {
              const selected = cell.dateJalali === normalizedSelected;
              const isToday = cell.dateJalali === todayJalali;
              return (
                <button
                  key={cell.dateJalali}
                  type="button"
                  onClick={() => {
                    onChange(cell.dateJalali);
                    setOpen(false);
                  }}
                  className={`flex h-8 w-full items-center justify-center rounded-md text-xs tabular-nums transition-colors ${
                    selected
                      ? 'bg-slate-900 font-bold text-white'
                      : isToday
                        ? 'border border-sky-600 bg-sky-50 font-bold text-sky-900 hover:bg-sky-100'
                        : cell.inCurrentMonth
                          ? 'text-slate-800 hover:bg-slate-100'
                          : 'text-slate-300 hover:bg-slate-50 hover:text-slate-500'
                  }`}
                >
                  {toPersianDigits(cell.day)}
                </button>
              );
            })}
          </div>

          {/* Footer shortcut */}
          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={() => {
                onChange(todayJalali);
                setOpen(false);
              }}
              className="text-xs font-semibold text-sky-800 hover:underline"
            >
              انتخاب امروز ({formatJalaliDisplay(todayJalali)})
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              بستن
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
