import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTotalBankBalance,
  formatBankAccountLabel,
  validateBankAccountInput,
  validateCounterpartyCategoryInput,
  validateCounterpartyInput,
} from './counterparties';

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

test('validateCounterpartyInput requires fullName and positive integer categoryId', () => {
  assert.equal(
    validateCounterpartyInput({
      fullName: 'فولاد البرز',
      categoryId: null,
    }).valid,
    false
  );
  assert.equal(
    validateCounterpartyInput({
      fullName: 'ا',
      categoryId: 3,
    }).valid,
    false
  );
  const valid = validateCounterpartyInput({
    fullName: 'شرکت بتن پاسارگاد',
    categoryId: 2,
    description: 'تأمین‌کننده بتن آماده پروژه',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.data?.categoryId, 2);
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
