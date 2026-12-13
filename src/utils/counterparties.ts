import type { BankAccount } from '../types/app';
import { normalizeDigits } from './jalali';

export interface ValidatedCounterpartyCategoryInput {
  name: string;
  description: string;
}

export function validateCounterpartyCategoryInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: ValidatedCounterpartyCategoryInput;
  error?: string;
} {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 2 || name.length > 80) {
    return {
      valid: false,
      error: 'نام دسته‌بندی باید بین ۲ تا ۸۰ کاراکتر باشد.',
    };
  }

  const description =
    typeof raw.description === 'string'
      ? raw.description.trim().slice(0, 300)
      : '';

  return {
    valid: true,
    data: {
      name,
      description,
    },
  };
}

export interface ValidatedCounterpartyInput {
  fullName: string;
  categoryId: number;
  description: string;
}

export function validateCounterpartyInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: ValidatedCounterpartyInput;
  error?: string;
} {
  const fullName = typeof raw.fullName === 'string' ? raw.fullName.trim() : '';
  if (fullName.length < 2 || fullName.length > 120) {
    return {
      valid: false,
      error: 'نام کامل طرف‌حساب باید بین ۲ تا ۱۲۰ کاراکتر باشد.',
    };
  }

  const categoryId = Number(raw.categoryId);
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    return {
      valid: false,
      error: 'انتخاب دسته‌بندی معتبر برای طرف‌حساب الزامی است.',
    };
  }

  const description =
    typeof raw.description === 'string'
      ? raw.description.trim().slice(0, 1000)
      : '';

  return {
    valid: true,
    data: {
      fullName,
      categoryId,
      description,
    },
  };
}

export interface ValidatedBankAccountInput {
  title: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  cardNumber: string;
  sheba: string;
  balance: number;
  description: string;
}

export function validateBankAccountInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: ValidatedBankAccountInput;
  error?: string;
} {
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (title.length < 2 || title.length > 100) {
    return {
      valid: false,
      error: 'عنوان حساب بانکی باید بین ۲ تا ۱۰۰ کاراکتر باشد.',
    };
  }

  const bankName = typeof raw.bankName === 'string' ? raw.bankName.trim() : '';
  if (bankName.length < 2 || bankName.length > 80) {
    return {
      valid: false,
      error: 'نام بانک باید بین ۲ تا ۸۰ کاراکتر باشد.',
    };
  }

  const branch =
    typeof raw.branch === 'string' ? raw.branch.trim().slice(0, 80) : '';

  const accountNumber = normalizeDigits(
    typeof raw.accountNumber === 'string'
      ? raw.accountNumber.trim().slice(0, 40)
      : ''
  );

  const cardNumber = normalizeDigits(
    typeof raw.cardNumber === 'string'
      ? raw.cardNumber.replace(/[\s-]/g, '').trim()
      : ''
  );
  if (cardNumber && !/^\d{16}$/.test(cardNumber)) {
    return {
      valid: false,
      error: 'شماره کارت (در صورت وارد کردن) باید دقیقاً ۱۶ رقم باشد.',
    };
  }

  const rawSheba = normalizeDigits(
    typeof raw.sheba === 'string'
      ? raw.sheba.replace(/[\s-]/g, '').trim().toUpperCase()
      : ''
  );
  if (rawSheba && !/^(IR)?\d{24}$/.test(rawSheba)) {
    return {
      valid: false,
      error: 'شماره شبا (در صورت وارد کردن) باید ۲۴ رقم یا با پیشوند IR باشد.',
    };
  }
  const sheba = rawSheba
    ? rawSheba.startsWith('IR')
      ? rawSheba
      : `IR${rawSheba}`
    : '';

  const balance = Number(raw.balance);
  if (!Number.isFinite(balance)) {
    return {
      valid: false,
      error: 'موجودی حساب بانکی باید یک عدد معتبر باشد.',
    };
  }

  const description =
    typeof raw.description === 'string'
      ? raw.description.trim().slice(0, 500)
      : '';

  return {
    valid: true,
    data: {
      title,
      bankName,
      branch,
      accountNumber,
      cardNumber,
      sheba,
      balance: Math.round(balance * 100) / 100,
      description,
    },
  };
}

export function computeTotalBankBalance(
  accounts: ReadonlyArray<Pick<BankAccount, 'balance'>>
): number {
  let sum = 0;
  for (const acc of accounts) {
    if (typeof acc.balance === 'number' && Number.isFinite(acc.balance)) {
      sum += acc.balance;
    }
  }
  return Math.round(sum * 100) / 100;
}

export function formatBankAccountLabel(
  account: Pick<BankAccount, 'title' | 'bankName'>
): string {
  return account.bankName && !account.title.includes(account.bankName)
    ? `${account.title} (${account.bankName})`
    : account.title;
}
