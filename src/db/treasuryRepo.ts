import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import { deleteTreasuryImageFromS3 } from '../lib/projectImages';
import { BankAccountModel, type BankAccountDoc } from '../models/BankAccount';
import { BuilderModel } from '../models/Builder';
import { getNextSequence } from '../models/Counter';
import { CounterpartyModel } from '../models/Counterparty';
import { ProjectModel } from '../models/Project';
import {
  TreasuryCheckModel,
  type TreasuryCheckDoc,
} from '../models/TreasuryCheck';
import {
  TreasuryInvoiceModel,
  type InvoicePaymentSubdoc,
  type TreasuryInvoiceDoc,
} from '../models/TreasuryInvoice';
import {
  TreasuryTransactionModel,
  type TreasuryTransactionDoc,
  type TreasuryTransactionSourceType,
} from '../models/TreasuryTransaction';
import type {
  BankAccount,
  ExpenseImageAttachment,
  InvoicePayment,
  ProjectCurrency,
  TreasuryCheck,
  TreasuryInvoice,
  TreasuryTransaction,
} from '../types/app';
import {
  computeTotalBankBalance,
  formatBankAccountLabel,
  type ValidatedBankAccountInput,
} from '../utils/counterparties';
import {
  computeCheckAccountAdjustments,
  type ValidatedCheckInput,
  type ValidatedInvoiceInput,
  type ValidatedInvoicePaymentInput,
} from '../utils/treasury';

export class TreasuryNotFoundError extends Error {
  constructor(message = 'مورد درخواست‌شده یافت نشد.') {
    super(message);
    this.name = 'TreasuryNotFoundError';
  }
}

export class TreasuryValidationError extends Error {
  constructor(message = 'اطلاعات ارسال‌شده معتبر نیست.') {
    super(message);
    this.name = 'TreasuryValidationError';
  }
}

function sanitizeDbError(context: string, error: unknown): Error {
  if (
    error instanceof DatabaseConfigError ||
    error instanceof TreasuryNotFoundError ||
    error instanceof TreasuryValidationError
  ) {
    return error;
  }
  console.error(`Database error in ${context}:`, error);
  return new Error('خطا در ارتباط با پایگاه داده. لطفاً دوباره تلاش کنید.', {
    cause: error,
  });
}

function serializeBankAccount(doc: BankAccountDoc): BankAccount {
  return {
    id: doc.id,
    userId: doc.userId,
    title: doc.title,
    bankName: doc.bankName,
    branch: doc.branch ?? '',
    accountNumber: doc.accountNumber ?? '',
    cardNumber: doc.cardNumber ?? '',
    sheba: doc.sheba ?? '',
    balance: typeof doc.balance === 'number' && Number.isFinite(doc.balance) ? doc.balance : 0,
    description: doc.description ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeCheck(doc: TreasuryCheckDoc): TreasuryCheck {
  return {
    id: doc.id,
    userId: doc.userId,
    direction: doc.direction,
    checkNumber: doc.checkNumber,
    sayadId: doc.sayadId ?? '',
    bankName: doc.bankName,
    branch: doc.branch ?? '',
    bankAccountId: typeof doc.bankAccountId === 'number' ? doc.bankAccountId : null,
    bankAccountName: doc.bankAccountName ?? '',
    amount: doc.amount,
    issueDateJalali: doc.issueDateJalali,
    dueDateJalali: doc.dueDateJalali,
    settlementDateJalali: doc.settlementDateJalali ?? '',
    partyId: typeof doc.partyId === 'number' ? doc.partyId : null,
    partyName: doc.partyName,
    projectId: typeof doc.projectId === 'number' ? doc.projectId : null,
    projectName: doc.projectName ?? '',
    categoryName: doc.categoryName ?? '',
    status: doc.status,
    transferredTo: doc.transferredTo ?? '',
    description: doc.description ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializePayment(p: InvoicePaymentSubdoc): InvoicePayment {
  return {
    id: p.id,
    dateJalali: p.dateJalali,
    amount: p.amount,
    method: p.method,
    checkId: typeof p.checkId === 'number' ? p.checkId : null,
    bankAccountId: typeof p.bankAccountId === 'number' ? p.bankAccountId : null,
    bankAccountName: p.bankAccountName ?? '',
    referenceNumber: p.referenceNumber ?? '',
    note: p.note ?? '',
    deductedFromCash: Boolean(p.deductedFromCash),
    createdAt: p.createdAt ?? '',
  };
}

function serializeInvoice(doc: TreasuryInvoiceDoc): TreasuryInvoice {
  const images: ExpenseImageAttachment[] = Array.isArray(doc.images)
    ? doc.images.map((img) => ({
        key: img.key,
        url: img.url,
        fileName: img.fileName ?? 'document',
        contentType: img.contentType ?? 'image/jpeg',
        size: typeof img.size === 'number' ? img.size : 0,
        uploadedAt: img.uploadedAt ?? '',
      }))
    : [];

  return {
    id: doc.id,
    userId: doc.userId,
    invoiceNumber: doc.invoiceNumber ?? '',
    title: doc.title,
    supplierId: typeof doc.supplierId === 'number' ? doc.supplierId : null,
    supplierName: doc.supplierName,
    totalAmount: doc.totalAmount,
    issueDateJalali: doc.issueDateJalali,
    dueDateJalali: doc.dueDateJalali,
    projectId: typeof doc.projectId === 'number' ? doc.projectId : null,
    projectName: doc.projectName ?? '',
    constructionStage: doc.constructionStage ?? '',
    description: doc.description ?? '',
    images,
    payments: Array.isArray(doc.payments)
      ? doc.payments.map(serializePayment)
      : [],
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

async function resolveOptionalProject(
  userId: number,
  projectId: number | null
): Promise<{ projectId: number | null; projectName: string }> {
  if (projectId === null) {
    return { projectId: null, projectName: '' };
  }
  const project = await ProjectModel.findOne({ id: projectId, userId })
    .select({ id: 1, name: 1 })
    .lean();
  if (!project) {
    throw new TreasuryValidationError(
      'پروژهٔ انتخاب‌شده متعلق به حساب شما نیست یا یافت نشد.'
    );
  }
  return { projectId: project.id, projectName: project.name };
}

async function resolveOptionalCounterparty(
  userId: number,
  partyId: number | null,
  fallbackName: string
): Promise<{ partyId: number | null; partyName: string }> {
  if (partyId === null) {
    return { partyId: null, partyName: fallbackName };
  }
  const counterparty = await CounterpartyModel.findOne({ id: partyId, userId })
    .select({ id: 1, fullName: 1 })
    .lean();
  if (!counterparty) {
    throw new TreasuryValidationError(
      'طرف‌حساب انتخاب‌شده متعلق به مجموعه شما نیست یا یافت نشد.'
    );
  }
  return { partyId: counterparty.id, partyName: counterparty.fullName };
}

async function resolveOptionalBankAccount(
  userId: number,
  bankAccountId: number | null
): Promise<{
  bankAccountId: number | null;
  bankAccountName: string;
  bankName: string;
  branch: string;
}> {
  if (bankAccountId === null) {
    return { bankAccountId: null, bankAccountName: '', bankName: '', branch: '' };
  }
  const account = await BankAccountModel.findOne({ id: bankAccountId, userId })
    .select({ id: 1, title: 1, bankName: 1, branch: 1 })
    .lean();
  if (!account) {
    throw new TreasuryValidationError(
      'حساب بانکی انتخاب‌شده متعلق به مجموعه شما نیست یا یافت نشد.'
    );
  }
  return {
    bankAccountId: account.id,
    bankAccountName: formatBankAccountLabel(account),
    bankName: account.bankName,
    branch: account.branch ?? '',
  };
}

async function syncBuilderCashFromBankAccounts(userId: number): Promise<{
  bankAccounts: BankAccount[];
  cashBalance: number;
}> {
  const docs = await BankAccountModel.find({ userId }).sort({ id: 1 }).lean();
  const serialized = docs.map(serializeBankAccount);
  const total = computeTotalBankBalance(serialized);
  await BuilderModel.updateOne(
    { id: userId },
    { $set: { cashBalance: total } }
  );
  return { bankAccounts: serialized, cashBalance: total };
}

async function adjustLegacyBuilderCash(
  userId: number,
  delta: number
): Promise<number> {
  if (delta === 0) {
    const builder = await BuilderModel.findOne({ id: userId })
      .select({ cashBalance: 1 })
      .lean();
    return typeof builder?.cashBalance === 'number' ? builder.cashBalance : 0;
  }
  const updated = await BuilderModel.findOneAndUpdate(
    { id: userId },
    { $inc: { cashBalance: Math.round(delta * 100) / 100 } },
    { returnDocument: 'after', projection: { cashBalance: 1 } }
  ).lean();
  return typeof updated?.cashBalance === 'number' ? updated.cashBalance : 0;
}

export async function getTreasuryDataForUser(userId: number): Promise<{
  cashBalance: number;
  bankAccounts: BankAccount[];
  checks: TreasuryCheck[];
  invoices: TreasuryInvoice[];
}> {
  try {
    await connectToDatabase();
    const [builder, rawAccounts, checks, invoices] = await Promise.all([
      BuilderModel.findOne({ id: userId }).select({ cashBalance: 1 }).lean(),
      BankAccountModel.find({ userId }).sort({ id: 1 }).lean(),
      TreasuryCheckModel.find({ userId })
        .sort({ dueDateJalali: 1, id: -1 })
        .lean(),
      TreasuryInvoiceModel.find({ userId })
        .sort({ dueDateJalali: 1, id: -1 })
        .lean(),
    ]);

    let accounts = rawAccounts.map(serializeBankAccount);

    // One-time seamless migration if a builder previously had cashBalance != 0 before multi-bank support
    if (
      accounts.length === 0 &&
      typeof builder?.cashBalance === 'number' &&
      Number.isFinite(builder.cashBalance) &&
      builder.cashBalance !== 0
    ) {
      const accountId = await getNextSequence('bankAccounts');
      const created = await BankAccountModel.create({
        id: accountId,
        userId,
        title: 'حساب اصلی / صندوق اولیه',
        bankName: 'صندوق نقدی',
        branch: '',
        accountNumber: '',
        cardNumber: '',
        sheba: '',
        balance: Math.round(builder.cashBalance * 100) / 100,
        description: 'انتقال خودکار از موجودی نقدی قبلی سامانه',
      });
      accounts = [serializeBankAccount(created.toObject())];
    }

    const cashBalance =
      accounts.length > 0
        ? computeTotalBankBalance(accounts)
        : typeof builder?.cashBalance === 'number' &&
            Number.isFinite(builder.cashBalance)
          ? builder.cashBalance
          : 0;

    return {
      cashBalance,
      bankAccounts: accounts,
      checks: checks.map(serializeCheck),
      invoices: invoices.map(serializeInvoice),
    };
  } catch (error) {
    throw sanitizeDbError('getTreasuryDataForUser', error);
  }
}

export async function createBankAccount(
  userId: number,
  input: ValidatedBankAccountInput
): Promise<{
  bankAccount: BankAccount;
  bankAccounts: BankAccount[];
  cashBalance: number;
}> {
  try {
    await connectToDatabase();
    // Preserve any legacy cashBalance first if user had no accounts yet
    const existingCount = await BankAccountModel.countDocuments({ userId });
    if (existingCount === 0) {
      const builder = await BuilderModel.findOne({ id: userId })
        .select({ cashBalance: 1 })
        .lean();
      if (
        typeof builder?.cashBalance === 'number' &&
        Number.isFinite(builder.cashBalance) &&
        builder.cashBalance !== 0
      ) {
        const legacyId = await getNextSequence('bankAccounts');
        await BankAccountModel.create({
          id: legacyId,
          userId,
          title: 'حساب اصلی / صندوق اولیه',
          bankName: 'صندوق نقدی',
          branch: '',
          accountNumber: '',
          cardNumber: '',
          sheba: '',
          balance: Math.round(builder.cashBalance * 100) / 100,
          description: 'انتقال خودکار از موجودی نقدی قبلی سامانه',
        });
      }
    }

    const id = await getNextSequence('bankAccounts');
    const created = await BankAccountModel.create({
      id,
      userId,
      title: input.title,
      bankName: input.bankName,
      branch: input.branch,
      accountNumber: input.accountNumber,
      cardNumber: input.cardNumber,
      sheba: input.sheba,
      balance: input.balance,
      description: input.description,
    });

    const synced = await syncBuilderCashFromBankAccounts(userId);
    return {
      bankAccount: serializeBankAccount(created.toObject()),
      bankAccounts: synced.bankAccounts,
      cashBalance: synced.cashBalance,
    };
  } catch (error) {
    throw sanitizeDbError('createBankAccount', error);
  }
}

export async function updateBankAccount(
  userId: number,
  accountId: number,
  input: ValidatedBankAccountInput
): Promise<{
  bankAccount: BankAccount;
  bankAccounts: BankAccount[];
  cashBalance: number;
}> {
  try {
    await connectToDatabase();
    const existing = await BankAccountModel.findOne({
      id: accountId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('حساب بانکی مورد نظر یافت نشد.');
    }

    const updated = await BankAccountModel.findOneAndUpdate(
      { id: accountId, userId },
      {
        $set: {
          title: input.title,
          bankName: input.bankName,
          branch: input.branch,
          accountNumber: input.accountNumber,
          cardNumber: input.cardNumber,
          sheba: input.sheba,
          balance: input.balance,
          description: input.description,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new TreasuryNotFoundError('حساب بانکی مورد نظر یافت نشد.');
    }

    const nextLabel = formatBankAccountLabel(updated);
    const prevLabel = formatBankAccountLabel(existing);
    if (nextLabel !== prevLabel) {
      await Promise.all([
        TreasuryCheckModel.updateMany(
          { userId, bankAccountId: accountId },
          { $set: { bankAccountName: nextLabel } }
        ),
        TreasuryInvoiceModel.updateMany(
          { userId, 'payments.bankAccountId': accountId },
          { $set: { 'payments.$[elem].bankAccountName': nextLabel } },
          { arrayFilters: [{ 'elem.bankAccountId': accountId }] }
        ),
      ]);
    }

    const synced = await syncBuilderCashFromBankAccounts(userId);
    return {
      bankAccount: serializeBankAccount(updated),
      bankAccounts: synced.bankAccounts,
      cashBalance: synced.cashBalance,
    };
  } catch (error) {
    throw sanitizeDbError('updateBankAccount', error);
  }
}

export async function deleteBankAccount(
  userId: number,
  accountId: number
): Promise<{
  deleted: boolean;
  bankAccounts: BankAccount[];
  cashBalance: number;
}> {
  try {
    await connectToDatabase();
    const existing = await BankAccountModel.findOne({
      id: accountId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('حساب بانکی مورد نظر یافت نشد.');
    }

    await Promise.all([
      BankAccountModel.deleteOne({ id: accountId, userId }),
      TreasuryCheckModel.updateMany(
        { userId, bankAccountId: accountId },
        { $set: { bankAccountId: null } }
      ),
      TreasuryInvoiceModel.updateMany(
        { userId, 'payments.bankAccountId': accountId },
        { $set: { 'payments.$[elem].bankAccountId': null } },
        { arrayFilters: [{ 'elem.bankAccountId': accountId }] }
      ),
    ]);

    const synced = await syncBuilderCashFromBankAccounts(userId);
    return {
      deleted: true,
      bankAccounts: synced.bankAccounts,
      cashBalance: synced.cashBalance,
    };
  } catch (error) {
    throw sanitizeDbError('deleteBankAccount', error);
  }
}

export async function updateBuilderCashBalance(
  userId: number,
  input: { mode: 'set' | 'adjust'; amount: number; bankAccountId?: number | null }
): Promise<{ cashBalance: number; bankAccounts: BankAccount[] }> {
  try {
    await connectToDatabase();
    const rounded = Math.round(input.amount * 100) / 100;

    if (input.bankAccountId) {
      const updateOp =
        input.mode === 'set'
          ? { $set: { balance: rounded } }
          : { $inc: { balance: rounded } };

      const updatedAcc = await BankAccountModel.findOneAndUpdate(
        { id: input.bankAccountId, userId },
        updateOp,
        { returnDocument: 'after' }
      ).lean();
      if (!updatedAcc) {
        throw new TreasuryNotFoundError('حساب بانکی مورد نظر یافت نشد.');
      }
      return syncBuilderCashFromBankAccounts(userId);
    }

    const accounts = await BankAccountModel.find({ userId }).sort({ id: 1 }).lean();
    if (accounts.length > 0) {
      const targetAcc = accounts[0];
      const updateOp =
        input.mode === 'set'
          ? { $set: { balance: rounded } }
          : { $inc: { balance: rounded } };
      await BankAccountModel.updateOne({ id: targetAcc.id, userId }, updateOp);
      return syncBuilderCashFromBankAccounts(userId);
    }

    const updateOp =
      input.mode === 'set'
        ? { $set: { cashBalance: rounded } }
        : { $inc: { cashBalance: rounded } };

    const updated = await BuilderModel.findOneAndUpdate(
      { id: userId },
      updateOp,
      { returnDocument: 'after', projection: { cashBalance: 1 } }
    ).lean();

    if (!updated) {
      throw new TreasuryNotFoundError('حساب کاربری سازنده یافت نشد.');
    }

    return {
      cashBalance: typeof updated.cashBalance === 'number' ? updated.cashBalance : 0,
      bankAccounts: [],
    };
  } catch (error) {
    throw sanitizeDbError('updateBuilderCashBalance', error);
  }
}

export async function createTreasuryCheck(
  userId: number,
  input: ValidatedCheckInput
): Promise<{
  check: TreasuryCheck;
  cashBalance: number;
  bankAccounts: BankAccount[];
}> {
  try {
    await connectToDatabase();
    const [projectRef, partyRef, bankRef, accountsCount] = await Promise.all([
      resolveOptionalProject(userId, input.projectId),
      resolveOptionalCounterparty(userId, input.partyId, input.partyName),
      resolveOptionalBankAccount(userId, input.bankAccountId),
      BankAccountModel.countDocuments({ userId }),
    ]);

    if (input.status === 'cleared' && accountsCount > 0 && !bankRef.bankAccountId) {
      throw new TreasuryValidationError(
        'برای پاس شدن چک، انتخاب حساب بانکی مرتبط الزامی است.'
      );
    }

    const id = await getNextSequence('treasuryChecks');
    const resolvedBankName =
      bankRef.bankName || input.bankName || bankRef.bankAccountName || '';
    const resolvedBranch = bankRef.branch || input.branch || '';

    const created = await TreasuryCheckModel.create({
      id,
      userId,
      direction: input.direction,
      checkNumber: input.checkNumber,
      sayadId: input.sayadId,
      bankName: resolvedBankName,
      branch: resolvedBranch,
      bankAccountId: bankRef.bankAccountId,
      bankAccountName: bankRef.bankAccountName,
      amount: input.amount,
      issueDateJalali: input.issueDateJalali,
      dueDateJalali: input.dueDateJalali,
      settlementDateJalali: input.settlementDateJalali,
      partyId: partyRef.partyId,
      partyName: partyRef.partyName,
      projectId: projectRef.projectId,
      projectName: projectRef.projectName,
      categoryName: input.categoryName,
      status: input.status,
      transferredTo: input.transferredTo,
      description: input.description,
    });

    const adj = computeCheckAccountAdjustments(null, {
      direction: input.direction,
      status: input.status,
      amount: input.amount,
      bankAccountId: bankRef.bankAccountId,
    });

    for (const item of adj.accountDeltas) {
      await BankAccountModel.updateOne(
        { id: item.bankAccountId, userId },
        { $inc: { balance: item.delta } }
      );
    }

    if (accountsCount > 0) {
      const synced = await syncBuilderCashFromBankAccounts(userId);
      return {
        check: serializeCheck(created.toObject()),
        cashBalance: synced.cashBalance,
        bankAccounts: synced.bankAccounts,
      };
    }

    const cashBalance = await adjustLegacyBuilderCash(userId, adj.unlinkedDelta);
    return {
      check: serializeCheck(created.toObject()),
      cashBalance,
      bankAccounts: [],
    };
  } catch (error) {
    throw sanitizeDbError('createTreasuryCheck', error);
  }
}

export async function getTreasuryCheckById(
  userId: number,
  checkId: number
): Promise<TreasuryCheck | null> {
  try {
    await connectToDatabase();
    const doc = await TreasuryCheckModel.findOne({ id: checkId, userId }).lean();
    return doc ? serializeCheck(doc) : null;
  } catch (error) {
    throw sanitizeDbError('getTreasuryCheckById', error);
  }
}

export async function updateTreasuryCheck(
  userId: number,
  checkId: number,
  input: ValidatedCheckInput
): Promise<{
  check: TreasuryCheck;
  cashBalance: number;
  bankAccounts: BankAccount[];
}> {
  try {
    await connectToDatabase();
    const existing = await TreasuryCheckModel.findOne({
      id: checkId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('چک مورد نظر یافت نشد.');
    }

    const [projectRef, partyRef, bankRef, accountsCount] = await Promise.all([
      resolveOptionalProject(userId, input.projectId),
      resolveOptionalCounterparty(userId, input.partyId, input.partyName),
      resolveOptionalBankAccount(userId, input.bankAccountId),
      BankAccountModel.countDocuments({ userId }),
    ]);

    if (input.status === 'cleared' && accountsCount > 0 && !bankRef.bankAccountId) {
      throw new TreasuryValidationError(
        'برای ثبت وضعیت «پاس شده»، انتخاب حساب بانکی مرتبط الزامی است.'
      );
    }

    const resolvedBankName =
      bankRef.bankName || input.bankName || bankRef.bankAccountName || '';
    const resolvedBranch = bankRef.branch || input.branch || '';
    const updated = await TreasuryCheckModel.findOneAndUpdate(
      { id: checkId, userId },
      {
        $set: {
          direction: input.direction,
          checkNumber: input.checkNumber,
          sayadId: input.sayadId,
          bankName: resolvedBankName,
          branch: resolvedBranch,
          bankAccountId: bankRef.bankAccountId,
          bankAccountName: bankRef.bankAccountName,
          amount: input.amount,
          issueDateJalali: input.issueDateJalali,
          dueDateJalali: input.dueDateJalali,
          settlementDateJalali: input.settlementDateJalali,
          partyId: partyRef.partyId,
          partyName: partyRef.partyName,
          projectId: projectRef.projectId,
          projectName: projectRef.projectName,
          categoryName: input.categoryName,
          status: input.status,
          transferredTo: input.transferredTo,
          description: input.description,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new TreasuryNotFoundError('چک مورد نظر یافت نشد.');
    }

    const adj = computeCheckAccountAdjustments(
      {
        direction: existing.direction,
        status: existing.status,
        amount: existing.amount,
        bankAccountId: existing.bankAccountId ?? null,
      },
      {
        direction: updated.direction,
        status: updated.status,
        amount: updated.amount,
        bankAccountId: updated.bankAccountId ?? null,
      }
    );

    for (const item of adj.accountDeltas) {
      await BankAccountModel.updateOne(
        { id: item.bankAccountId, userId },
        { $inc: { balance: item.delta } }
      );
    }

    if (accountsCount > 0) {
      const synced = await syncBuilderCashFromBankAccounts(userId);
      return {
        check: serializeCheck(updated),
        cashBalance: synced.cashBalance,
        bankAccounts: synced.bankAccounts,
      };
    }

    const cashBalance = await adjustLegacyBuilderCash(userId, adj.unlinkedDelta);
    return {
      check: serializeCheck(updated),
      cashBalance,
      bankAccounts: [],
    };
  } catch (error) {
    throw sanitizeDbError('updateTreasuryCheck', error);
  }
}

export async function deleteTreasuryCheck(
  userId: number,
  checkId: number
): Promise<{
  deleted: boolean;
  cashBalance: number;
  bankAccounts: BankAccount[];
}> {
  try {
    await connectToDatabase();
    const existing = await TreasuryCheckModel.findOne({
      id: checkId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('چک مورد نظر یافت نشد.');
    }

    await TreasuryCheckModel.deleteOne({ id: checkId, userId });

    // Safely detach checkId references in invoice payments while keeping audit referenceNumber
    await TreasuryInvoiceModel.updateMany(
      { userId, 'payments.checkId': checkId },
      {
        $set: {
          'payments.$[elem].checkId': null,
        },
      },
      {
        arrayFilters: [{ 'elem.checkId': checkId }],
      }
    );

    const adj = computeCheckAccountAdjustments(
      {
        direction: existing.direction,
        status: existing.status,
        amount: existing.amount,
        bankAccountId: existing.bankAccountId ?? null,
      },
      null
    );

    for (const item of adj.accountDeltas) {
      await BankAccountModel.updateOne(
        { id: item.bankAccountId, userId },
        { $inc: { balance: item.delta } }
      );
    }

    const accountsCount = await BankAccountModel.countDocuments({ userId });
    if (accountsCount > 0) {
      const synced = await syncBuilderCashFromBankAccounts(userId);
      return {
        deleted: true,
        cashBalance: synced.cashBalance,
        bankAccounts: synced.bankAccounts,
      };
    }

    const cashBalance = await adjustLegacyBuilderCash(userId, adj.unlinkedDelta);
    return { deleted: true, cashBalance, bankAccounts: [] };
  } catch (error) {
    throw sanitizeDbError('deleteTreasuryCheck', error);
  }
}

export async function createTreasuryInvoice(
  userId: number,
  input: ValidatedInvoiceInput
): Promise<TreasuryInvoice> {
  try {
    await connectToDatabase();
    const [projectRef, supplierRef] = await Promise.all([
      resolveOptionalProject(userId, input.projectId),
      resolveOptionalCounterparty(userId, input.supplierId, input.supplierName),
    ]);
    const id = await getNextSequence('treasuryInvoices');

    const created = await TreasuryInvoiceModel.create({
      id,
      userId,
      invoiceNumber: input.invoiceNumber,
      title: input.title,
      supplierId: supplierRef.partyId,
      supplierName: supplierRef.partyName,
      totalAmount: input.totalAmount,
      issueDateJalali: input.issueDateJalali,
      dueDateJalali: input.dueDateJalali,
      projectId: projectRef.projectId,
      projectName: projectRef.projectName,
      constructionStage: input.constructionStage,
      description: input.description,
      images: input.images,
      payments: [],
    });

    return serializeInvoice(created.toObject());
  } catch (error) {
    throw sanitizeDbError('createTreasuryInvoice', error);
  }
}

export async function updateTreasuryInvoice(
  userId: number,
  invoiceId: number,
  input: ValidatedInvoiceInput
): Promise<TreasuryInvoice> {
  try {
    await connectToDatabase();
    const existing = await TreasuryInvoiceModel.findOne({
      id: invoiceId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    const [projectRef, supplierRef] = await Promise.all([
      resolveOptionalProject(userId, input.projectId),
      resolveOptionalCounterparty(userId, input.supplierId, input.supplierName),
    ]);
    const updated = await TreasuryInvoiceModel.findOneAndUpdate(
      { id: invoiceId, userId },
      {
        $set: {
          invoiceNumber: input.invoiceNumber,
          title: input.title,
          supplierId: supplierRef.partyId,
          supplierName: supplierRef.partyName,
          totalAmount: input.totalAmount,
          issueDateJalali: input.issueDateJalali,
          dueDateJalali: input.dueDateJalali,
          projectId: projectRef.projectId,
          projectName: projectRef.projectName,
          constructionStage: input.constructionStage,
          description: input.description,
          images: input.images,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    if (Array.isArray(existing.images)) {
      const nextKeys = new Set(input.images.map((i) => i.key));
      const removedKeys = existing.images
        .map((i) => i.key)
        .filter((k) => !nextKeys.has(k));
      if (removedKeys.length > 0) {
        await Promise.allSettled(
          removedKeys.map((k) => deleteTreasuryImageFromS3(userId, k))
        );
      }
    }

    return serializeInvoice(updated);
  } catch (error) {
    throw sanitizeDbError('updateTreasuryInvoice', error);
  }
}

export async function deleteTreasuryInvoice(
  userId: number,
  invoiceId: number
): Promise<{
  deleted: boolean;
  cashBalance: number;
  bankAccounts: BankAccount[];
}> {
  try {
    await connectToDatabase();
    const existing = await TreasuryInvoiceModel.findOne({
      id: invoiceId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    await TreasuryInvoiceModel.deleteOne({ id: invoiceId, userId });

    let unlinkedRestore = 0;
    const accountRestore = new Map<number, number>();
    for (const p of existing.payments ?? []) {
      if (p.deductedFromCash && Number.isFinite(p.amount) && p.amount > 0) {
        if (typeof p.bankAccountId === 'number' && p.bankAccountId > 0) {
          accountRestore.set(
            p.bankAccountId,
            (accountRestore.get(p.bankAccountId) ?? 0) + p.amount
          );
        } else {
          unlinkedRestore += p.amount;
        }
      }
    }

    for (const [bankAccountId, delta] of accountRestore.entries()) {
      await BankAccountModel.updateOne(
        { id: bankAccountId, userId },
        { $inc: { balance: Math.round(delta * 100) / 100 } }
      );
    }

    if (Array.isArray(existing.images) && existing.images.length > 0) {
      await Promise.allSettled(
        existing.images.map((img) => deleteTreasuryImageFromS3(userId, img.key))
      );
    }

    const accountsCount = await BankAccountModel.countDocuments({ userId });
    if (accountsCount > 0) {
      const synced = await syncBuilderCashFromBankAccounts(userId);
      return {
        deleted: true,
        cashBalance: synced.cashBalance,
        bankAccounts: synced.bankAccounts,
      };
    }

    const cashBalance = await adjustLegacyBuilderCash(userId, unlinkedRestore);
    return { deleted: true, cashBalance, bankAccounts: [] };
  } catch (error) {
    throw sanitizeDbError('deleteTreasuryInvoice', error);
  }
}

export async function addPaymentToTreasuryInvoice(
  userId: number,
  invoiceId: number,
  input: ValidatedInvoicePaymentInput
): Promise<{
  invoice: TreasuryInvoice;
  cashBalance: number;
  bankAccounts: BankAccount[];
}> {
  try {
    await connectToDatabase();
    const [existing, accountsCount] = await Promise.all([
      TreasuryInvoiceModel.findOne({ id: invoiceId, userId }).lean(),
      BankAccountModel.countDocuments({ userId }),
    ]);
    if (!existing) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    let resolvedRefNumber = input.referenceNumber;
    let resolvedBankId: number | null = null;
    let resolvedBankName = '';

    if (input.method === 'check') {
      if (!input.checkId) {
        throw new TreasuryValidationError(
          'برای پرداخت از طریق چک، انتخاب چک الزامی است.'
        );
      }
      const ownedCheck = await TreasuryCheckModel.findOne({
        id: input.checkId,
        userId,
      }).lean();
      if (!ownedCheck) {
        throw new TreasuryValidationError(
          'چک انتخاب‌شده متعلق به حساب شما نیست یا یافت نشد.'
        );
      }
      if (!resolvedRefNumber) {
        resolvedRefNumber = ownedCheck.sayadId || ownedCheck.checkNumber;
      }
      resolvedBankId = ownedCheck.bankAccountId ?? null;
      resolvedBankName = ownedCheck.bankAccountName ?? '';
    } else if (input.bankAccountId !== null) {
      const bankRef = await resolveOptionalBankAccount(
        userId,
        input.bankAccountId
      );
      resolvedBankId = bankRef.bankAccountId;
      resolvedBankName = bankRef.bankAccountName;
    } else if (input.deductedFromCash && accountsCount > 0) {
      throw new TreasuryValidationError(
        'لطفاً حساب بانکی مرتبط با این پرداخت را انتخاب کنید.'
      );
    }

    const paymentId = await getNextSequence('treasuryInvoicePayments');
    const newPayment: InvoicePaymentSubdoc = {
      id: paymentId,
      dateJalali: input.dateJalali,
      amount: input.amount,
      method: input.method,
      checkId: input.checkId,
      bankAccountId: resolvedBankId,
      bankAccountName: resolvedBankName,
      referenceNumber: resolvedRefNumber,
      note: input.note,
      deductedFromCash: input.deductedFromCash,
      createdAt: new Date().toISOString(),
    };

    const updated = await TreasuryInvoiceModel.findOneAndUpdate(
      { id: invoiceId, userId },
      { $push: { payments: newPayment } },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    if (input.deductedFromCash) {
      if (resolvedBankId) {
        await BankAccountModel.updateOne(
          { id: resolvedBankId, userId },
          { $inc: { balance: -Math.round(input.amount * 100) / 100 } }
        );
      } else {
        await adjustLegacyBuilderCash(userId, -input.amount);
      }
    }

    if (accountsCount > 0) {
      const synced = await syncBuilderCashFromBankAccounts(userId);
      return {
        invoice: serializeInvoice(updated),
        cashBalance: synced.cashBalance,
        bankAccounts: synced.bankAccounts,
      };
    }

    const cashBalance = await adjustLegacyBuilderCash(userId, 0);
    return {
      invoice: serializeInvoice(updated),
      cashBalance,
      bankAccounts: [],
    };
  } catch (error) {
    throw sanitizeDbError('addPaymentToTreasuryInvoice', error);
  }
}

export async function deletePaymentFromTreasuryInvoice(
  userId: number,
  invoiceId: number,
  paymentId: number
): Promise<{
  invoice: TreasuryInvoice;
  cashBalance: number;
  bankAccounts: BankAccount[];
}> {
  try {
    await connectToDatabase();
    const existing = await TreasuryInvoiceModel.findOne({
      id: invoiceId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    const targetPayment = (existing.payments ?? []).find(
      (p) => p.id === paymentId
    );
    if (!targetPayment) {
      throw new TreasuryNotFoundError('ردیف پرداخت مورد نظر یافت نشد.');
    }

    const updated = await TreasuryInvoiceModel.findOneAndUpdate(
      { id: invoiceId, userId },
      { $pull: { payments: { id: paymentId } } },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    const restoreAmount =
      targetPayment.deductedFromCash &&
      Number.isFinite(targetPayment.amount) &&
      targetPayment.amount > 0
        ? Math.round(targetPayment.amount * 100) / 100
        : 0;

    if (restoreAmount > 0) {
      if (
        typeof targetPayment.bankAccountId === 'number' &&
        targetPayment.bankAccountId > 0
      ) {
        await BankAccountModel.updateOne(
          { id: targetPayment.bankAccountId, userId },
          { $inc: { balance: restoreAmount } }
        );
      } else {
        await adjustLegacyBuilderCash(userId, restoreAmount);
      }
    }

    const accountsCount = await BankAccountModel.countDocuments({ userId });
    if (accountsCount > 0) {
      const synced = await syncBuilderCashFromBankAccounts(userId);
      return {
        invoice: serializeInvoice(updated),
        cashBalance: synced.cashBalance,
        bankAccounts: synced.bankAccounts,
      };
    }

    const cashBalance = await adjustLegacyBuilderCash(userId, 0);
    return {
      invoice: serializeInvoice(updated),
      cashBalance,
      bankAccounts: [],
    };
  } catch (error) {
    throw sanitizeDbError('deletePaymentFromTreasuryInvoice', error);
  }
}

function serializeTreasuryTransaction(
  doc: TreasuryTransactionDoc
): TreasuryTransaction {
  return {
    id: doc.id,
    userId: doc.userId,
    sourceType: doc.sourceType,
    sourceKey: doc.sourceKey,
    projectId: typeof doc.projectId === 'number' ? doc.projectId : null,
    projectName: doc.projectName ?? '',
    orderId: doc.orderId,
    stepId: typeof doc.stepId === 'number' ? doc.stepId : null,
    buyerId: typeof doc.buyerId === 'number' ? doc.buyerId : null,
    buyerName: doc.buyerName ?? '',
    bankAccountId: typeof doc.bankAccountId === 'number' ? doc.bankAccountId : null,
    bankAccountName: doc.bankAccountName ?? '',
    direction: doc.direction,
    amount: typeof doc.amount === 'number' ? doc.amount : 0,
    currency: doc.currency ?? 'تعیین‌نشده',
    dateJalali: doc.dateJalali,
    description: doc.description ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export async function listTreasuryTransactionsForUser(
  userId: number,
  options?: { projectId?: number; orderId?: number; limit?: number }
): Promise<TreasuryTransaction[]> {
  try {
    await connectToDatabase();
    const filter: Record<string, unknown> = { userId };
    if (typeof options?.projectId === 'number' && options.projectId > 0) {
      filter.projectId = options.projectId;
    }
    if (typeof options?.orderId === 'number' && options.orderId > 0) {
      filter.orderId = options.orderId;
    }
    const safeLimit =
      typeof options?.limit === 'number' && options.limit > 0
        ? Math.min(Math.trunc(options.limit), 500)
        : 200;
    const docs = await TreasuryTransactionModel.find(filter)
      .sort({ id: -1 })
      .limit(safeLimit)
      .lean();
    return docs.map(serializeTreasuryTransaction);
  } catch (error) {
    throw sanitizeDbError('listTreasuryTransactionsForUser', error);
  }
}

export async function resolveSaleBankAccount(
  userId: number,
  requestedBankAccountId?: number | null
): Promise<{
  bankAccountId: number | null;
  bankAccountName: string;
}> {
  await connectToDatabase();
  if (typeof requestedBankAccountId === 'number' && requestedBankAccountId > 0) {
    const acc = await BankAccountModel.findOne({
      id: requestedBankAccountId,
      userId,
    })
      .select({ id: 1, title: 1, bankName: 1 })
      .lean();
    if (!acc) {
      throw new TreasuryValidationError(
        'حساب بانکی انتخاب‌شده متعلق به مجموعه شما نیست یا یافت نشد.'
      );
    }
    return {
      bankAccountId: acc.id,
      bankAccountName: formatBankAccountLabel(acc),
    };
  }
  const firstAcc = await BankAccountModel.findOne({ userId })
    .sort({ id: 1 })
    .select({ id: 1, title: 1, bankName: 1 })
    .lean();
  if (firstAcc) {
    return {
      bankAccountId: firstAcc.id,
      bankAccountName: formatBankAccountLabel(firstAcc),
    };
  }
  return { bankAccountId: null, bankAccountName: '' };
}

/**
 * Idempotently syncs the net paid amount for a project sale order or payment step
 * into Treasury balances and creates a traceable TreasuryTransaction record.
 */
export async function syncProjectSaleTreasuryDelta(params: {
  userId: number;
  sourceType: TreasuryTransactionSourceType;
  sourceKey: string;
  projectId: number;
  projectName: string;
  orderId: number;
  stepId: number | null;
  buyerId: number | null;
  buyerName: string;
  bankAccountId?: number | null;
  targetPaidAmount: number;
  previousSyncedAmount?: number;
  currency: ProjectCurrency;
  dateJalali: string;
  description: string;
}): Promise<{
  transaction: TreasuryTransaction | null;
  syncedAmount: number;
  deltaApplied: number;
  bankAccountId: number | null;
  bankAccountName: string;
  cashBalance: number;
}> {
  try {
    await connectToDatabase();
    const cleanTarget = Math.max(
      0,
      Math.round((Number.isFinite(params.targetPaidAmount) ? params.targetPaidAmount : 0) * 100) / 100
    );

    const existingTxs = await TreasuryTransactionModel.find({
      userId: params.userId,
      sourceKey: params.sourceKey,
    })
      .sort({ id: 1 })
      .lean();

    const netFromLedger = existingTxs.reduce(
      (sum, tx) => sum + (tx.direction === 'inflow' ? tx.amount : -tx.amount),
      0
    );
    const alreadySynced =
      existingTxs.length > 0
        ? Math.round(netFromLedger * 100) / 100
        : Math.max(0, Math.round((params.previousSyncedAmount ?? 0) * 100) / 100);

    const delta = Math.round((cleanTarget - alreadySynced) * 100) / 100;

    // Resolve bank account (prefer existing tx bank account if reversing or caller didn't override)
    const fallbackTxBankId =
      existingTxs.length > 0 ? existingTxs[existingTxs.length - 1].bankAccountId : null;
    const bankRef = await resolveSaleBankAccount(
      params.userId,
      params.bankAccountId ?? fallbackTxBankId
    );

    if (Math.abs(delta) < 0.01) {
      const builder = await BuilderModel.findOne({ id: params.userId })
        .select({ cashBalance: 1 })
        .lean();
      return {
        transaction: null,
        syncedAmount: alreadySynced,
        deltaApplied: 0,
        bankAccountId: bankRef.bankAccountId,
        bankAccountName: bankRef.bankAccountName,
        cashBalance: typeof builder?.cashBalance === 'number' ? builder.cashBalance : 0,
      };
    }

    const direction = delta > 0 ? 'inflow' : 'reversal';
    const absAmount = Math.abs(delta);
    const txId = await getNextSequence('treasuryTransactions');

    const created = await TreasuryTransactionModel.create({
      id: txId,
      userId: params.userId,
      sourceType: params.sourceType,
      sourceKey: params.sourceKey,
      projectId: params.projectId,
      projectName: params.projectName,
      orderId: params.orderId,
      stepId: params.stepId,
      buyerId: params.buyerId,
      buyerName: params.buyerName,
      bankAccountId: bankRef.bankAccountId,
      bankAccountName: bankRef.bankAccountName,
      direction,
      amount: absAmount,
      currency: params.currency,
      dateJalali: params.dateJalali,
      description: params.description.slice(0, 300),
    });

    const accountsCount = await BankAccountModel.countDocuments({
      userId: params.userId,
    });

    let cashBalance = 0;
    if (bankRef.bankAccountId) {
      await BankAccountModel.updateOne(
        { id: bankRef.bankAccountId, userId: params.userId },
        { $inc: { balance: delta } }
      );
      const synced = await syncBuilderCashFromBankAccounts(params.userId);
      cashBalance = synced.cashBalance;
    } else if (accountsCount > 0) {
      const firstAcc = await BankAccountModel.findOne({ userId: params.userId })
        .sort({ id: 1 })
        .lean();
      if (firstAcc) {
        await BankAccountModel.updateOne(
          { id: firstAcc.id, userId: params.userId },
          { $inc: { balance: delta } }
        );
      }
      const synced = await syncBuilderCashFromBankAccounts(params.userId);
      cashBalance = synced.cashBalance;
    } else {
      cashBalance = await adjustLegacyBuilderCash(params.userId, delta);
    }

    return {
      transaction: serializeTreasuryTransaction(created.toObject()),
      syncedAmount: cleanTarget,
      deltaApplied: delta,
      bankAccountId: bankRef.bankAccountId,
      bankAccountName: bankRef.bankAccountName,
      cashBalance,
    };
  } catch (error) {
    throw sanitizeDbError('syncProjectSaleTreasuryDelta', error);
  }
}

/**
 * Reverses all positive net Treasury inflows linked to a canceled project sale order.
 */
export async function reverseAllTreasuryTransactionsForOrder(params: {
  userId: number;
  orderId: number;
  projectId: number;
  projectName: string;
  buyerId: number | null;
  buyerName: string;
  currency: ProjectCurrency;
  dateJalali: string;
}): Promise<{ reversedTotal: number; transactions: TreasuryTransaction[] }> {
  try {
    await connectToDatabase();
    const existingTxs = await TreasuryTransactionModel.find({
      userId: params.userId,
      orderId: params.orderId,
    })
      .sort({ id: 1 })
      .lean();

    if (existingTxs.length === 0) {
      return { reversedTotal: 0, transactions: [] };
    }

    const bySourceKey = new Map<
      string,
      {
        sourceType: TreasuryTransactionSourceType;
        stepId: number | null;
        bankAccountId: number | null;
        net: number;
      }
    >();

    for (const tx of existingTxs) {
      const prev = bySourceKey.get(tx.sourceKey) ?? {
        sourceType: tx.sourceType,
        stepId: tx.stepId ?? null,
        bankAccountId: tx.bankAccountId ?? null,
        net: 0,
      };
      prev.net += tx.direction === 'inflow' ? tx.amount : -tx.amount;
      if (tx.bankAccountId) prev.bankAccountId = tx.bankAccountId;
      bySourceKey.set(tx.sourceKey, prev);
    }

    const createdReversals: TreasuryTransaction[] = [];
    let reversedTotal = 0;

    for (const [sourceKey, entry] of bySourceKey.entries()) {
      const netRounded = Math.round(entry.net * 100) / 100;
      if (netRounded <= 0.01) continue;
      const res = await syncProjectSaleTreasuryDelta({
        userId: params.userId,
        sourceType: entry.sourceType,
        sourceKey,
        projectId: params.projectId,
        projectName: params.projectName,
        orderId: params.orderId,
        stepId: entry.stepId,
        buyerId: params.buyerId,
        buyerName: params.buyerName,
        bankAccountId: entry.bankAccountId,
        targetPaidAmount: 0,
        previousSyncedAmount: netRounded,
        currency: params.currency,
        dateJalali: params.dateJalali,
        description: `برگشت وجه به دلیل لغو قرارداد فروش #${params.orderId}${entry.stepId ? ` (مرحله ${entry.stepId})` : ''} — ${params.buyerName}`,
      });
      if (res.transaction) {
        createdReversals.push(res.transaction);
        reversedTotal += Math.abs(res.deltaApplied);
      }
    }

    return { reversedTotal: Math.round(reversedTotal * 100) / 100, transactions: createdReversals };
  } catch (error) {
    throw sanitizeDbError('reverseAllTreasuryTransactionsForOrder', error);
  }
}
