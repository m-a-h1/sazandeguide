'use client';

import React from 'react';
import type { ProjectCurrency } from '../types/app';
import {
  formatCurrencyValue,
  formatNumericInputWithCommas,
  formatNumberFa,
  parseStrictNumericInput,
} from '../utils/pricing';

interface PriceNumberInputProps {
  id?: string;
  value: string;
  onChange: (formattedValue: string) => void;
  currency?: ProjectCurrency;
  unitLabel?: string;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
  showFormattedCaption?: boolean;
  captionPrefix?: string;
  captionSuffix?: string;
  showZeroCaption?: boolean;
}

export function PriceNumberInput({
  id,
  value,
  onChange,
  currency = 'تعیین‌نشده',
  unitLabel,
  allowDecimal = false,
  allowNegative = false,
  placeholder,
  disabled = false,
  required = false,
  ariaLabel,
  className = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-sky-700 focus:outline-none',
  showFormattedCaption = true,
  captionPrefix,
  captionSuffix,
  showZeroCaption = false,
}: PriceNumberInputProps) {
  const displayValue = formatNumericInputWithCommas(value, {
    allowDecimal,
    allowNegative,
  });
  const formattedPlaceholder = placeholder
    ? formatNumericInputWithCommas(placeholder, { allowDecimal, allowNegative }) ||
      placeholder
    : undefined;

  const parsedValue = displayValue.trim()
    ? parseStrictNumericInput(displayValue)
    : null;

  const shouldShowCaption =
    showFormattedCaption &&
    parsedValue !== null &&
    (showZeroCaption ? parsedValue >= 0 : parsedValue !== 0);

  const captionText =
    parsedValue !== null
      ? unitLabel
        ? `${formatNumberFa(parsedValue, {
            maxDecimals: allowDecimal && !Number.isInteger(parsedValue) ? 2 : 0,
          })} ${unitLabel}`
        : formatCurrencyValue(parsedValue, currency)
      : '';

  return (
    <div>
      <input
        id={id}
        type="text"
        inputMode={allowDecimal ? 'decimal' : 'numeric'}
        dir="ltr"
        value={displayValue}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        placeholder={formattedPlaceholder}
        onChange={(e) => {
          const nextFormatted = formatNumericInputWithCommas(e.target.value, {
            allowDecimal,
            allowNegative,
          });
          onChange(nextFormatted);
        }}
        className={`text-right tabular-nums ${className}`}
      />
      {shouldShowCaption && (
        <p className="mt-1 text-[11px] font-medium text-slate-600 tabular-nums">
          {captionPrefix ? `${captionPrefix} ` : ''}
          {captionText}
          {captionSuffix ?? ''}
        </p>
      )}
    </div>
  );
}
