import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BUYER_CATEGORY_NAME,
  computeTotalBankBalance,
  formatBankAccountLabel,
  validateBankAccountInput,
  validateCounterpartyCategoryInput,
  validateCounterpartyInput,
} from './counterparties';

test('default buyer category name is خریدار', () => {
  assert.equal(DEFAULT_BUYER_CATEGORY_NAME, 'خریدار');
});

test('validateCounterpartyCategoryInput enforces name length and sanitizes description', () => {
  assert.equal(validateCounterpartyCategoryInput({ name: 'پ' }).valid, false);
  const valid = validateCounterpartyCategoryInput({
    name: '  پیمانکاران اسکلت  ',
    description: '  پیمانکاران اجرای فونداسیون و سازه  ',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.data?.name, 'پیمانکاران اسکلت');
  assert.equal(valid.data?.description, 'پیمانکاران اجرای فونداسیون و سازه');
});

test('validateCounterpartyInput requires fullName, positive integer categoryId, and valid phone while validating optional fields', () => {
  assert.equal(
    validateCounterpartyInput({
      fullName: 'فولاد البرز',
      categoryId: null,
      phone: '09123456789',
    }).valid,
    false
  );
  assert.equal(
    validateCounterpartyInput({
      fullName: 'ا',
      categoryId: 3,
      phone: '09123456789',
    }).valid,
    false
  );
  assert.equal(
    validateCounterpartyInput({
      fullName: 'امید محمدی',
      categoryId: 2,
      phone: '',
    }).valid,
    false
  );
  assert.equal(
    validateCounterpartyInput({
      fullName: 'امید محمدی',
      categoryId: 2,
      phone: '1234',
    }).valid,
    false
  );
  assert.equal(
    validateCounterpartyInput({
      fullName: 'امید محمدی',
      categoryId: 2,
      phone: '09123456789',
      birthdayJalali: '1368/15/99',
    }).valid,
    false
  );
  assert.equal(
    validateCounterpartyInput({
      fullName: 'امید محمدی',
      categoryId: 2,
      phone: '09123456789',
      nationalId: 'abc123',
    }).valid,
    false
  );

  const validMinimal = validateCounterpartyInput({
    fullName: 'شرکت بتن پاسارگاد',
    categoryId: 2,
    phone: '۰۹۱۲-۳۴۵-۶۷۸۹',
    description: 'تأمین‌کننده بتن آماده پروژه',
  });
  assert.equal(validMinimal.valid, true);
  assert.equal(validMinimal.data?.categoryId, 2);
  assert.equal(validMinimal.data?.phone, '09123456789');
  assert.equal(validMinimal.data?.birthdayJalali, '');
  assert.equal(validMinimal.data?.address, '');
  assert.equal(validMinimal.data?.nationalId, '');

  const validFull = validateCounterpartyInput({
    fullName: 'امید محمدی',
    categoryId: 5,
    phone: '۰۹۱۵ ۴۵۶ ۷۳۷۹',
    birthdayJalali: '۱۳۶۸/۰۵/۱۲',
    nationalId: '۰۰۱۲۳۴۵۶۷۸',
    address: '  مشهد، بلوار وکیل‌آباد، پلاک ۲۴  ',
    description: 'خریدار واحد شمالی',
  });
  assert.equal(validFull.valid, true);
  assert.equal(validFull.data?.phone, '09154567379');
  assert.equal(validFull.data?.birthdayJalali, '1368/05/12');
  assert.equal(validFull.data?.nationalId, '0012345678');
  assert.equal(validFull.data?.address, 'مشهد، بلوار وکیل‌آباد، پلاک ۲۴');
});

test('validateBankAccountInput normalizes digits, validates card/sheba, and sums balances cleanly', () => {
  assert.equal(
    validateBankAccountInput({
      title: 'حساب جاری ملت',
      bankName: 'ملت',
      cardNumber: '1234',
      balance: 100_000_000,
    }).valid,
    false
  );

  const valid = validateBankAccountInput({
    title: 'حساب جاری شرکت',
    bankName: 'بانک ملت',
    branch: 'مرکزی',
    accountNumber: '۱۲۳۴۵۶۷۸۹۰',
    cardNumber: '۶۱۰۴-۳۳۷۷-۱۱۱۱-۲۲۲۲',
    sheba: '۰۶۰۱۲۰۰۰۰۰۰۰۰۱۰۰۳۲۴۲۳۰۰۰',
    balance: 450_000_000,
    description: 'حساب اصلی پرداخت‌های پروژه',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.data?.accountNumber, '1234567890');
  assert.equal(valid.data?.cardNumber, '6104337711112222');
  assert.equal(valid.data?.sheba, 'IR060120000000010032423000');

  assert.equal(
    computeTotalBankBalance([
      { balance: 150_000_000 },
      { balance: 275_500_000 },
      { balance: -25_500_000 },
    ]),
    400_000_000
  );

  assert.equal(
    formatBankAccountLabel({ title: 'حساب تنخواه', bankName: 'سامان' }),
    'حساب تنخواه (سامان)'
  );
  assert.equal(
    formatBankAccountLabel({ title: 'حساب جاری ملت', bankName: 'ملت' }),
    'حساب جاری ملت'
  );
});
