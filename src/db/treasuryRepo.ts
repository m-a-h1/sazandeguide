import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import { deleteTreasuryImageFromS3 } from '../lib/projectImages';
import { BuilderModel } from '../models/Builder';
import { getNextSequence } from '../models/Counter';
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
import type {
  ExpenseImageAttachment,
  InvoicePayment,
  TreasuryCheck,
  TreasuryInvoice,
} from '../types/app';
import {
  computeCheckCashBalanceDelta,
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

function serializeCheck(doc: TreasuryCheckDoc): TreasuryCheck {
  return {
    id: doc.id,
    userId: doc.userId,
    direction: doc.direction,
    checkNumber: doc.checkNumber,
    sayadId: doc.sayadId ?? '',
    bankName: doc.bankName,
    branch: doc.branch ?? '',
    amount: doc.amount,
    issueDateJalali: doc.issueDateJalali,
    dueDateJalali: doc.dueDateJalali,
    settlementDateJalali: doc.settlementDateJalali ?? '',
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

async function adjustCashBalance(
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
  checks: TreasuryCheck[];
  invoices: TreasuryInvoice[];
}> {
  try {
    await connectToDatabase();
    const [builder, checks, invoices] = await Promise.all([
      BuilderModel.findOne({ id: userId }).select({ cashBalance: 1 }).lean(),
      TreasuryCheckModel.find({ userId })
        .sort({ dueDateJalali: 1, id: -1 })
        .lean(),
      TreasuryInvoiceModel.find({ userId })
        .sort({ dueDateJalali: 1, id: -1 })
        .lean(),
    ]);

    return {
      cashBalance:
        typeof builder?.cashBalance === 'number' &&
        Number.isFinite(builder.cashBalance)
          ? builder.cashBalance
          : 0,
      checks: checks.map(serializeCheck),
      invoices: invoices.map(serializeInvoice),
    };
  } catch (error) {
    throw sanitizeDbError('getTreasuryDataForUser', error);
  }
}

export async function updateBuilderCashBalance(
  userId: number,
  input: { mode: 'set' | 'adjust'; amount: number }
): Promise<number> {
  try {
    await connectToDatabase();
    const rounded = Math.round(input.amount * 100) / 100;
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

    return typeof updated.cashBalance === 'number' ? updated.cashBalance : 0;
  } catch (error) {
    throw sanitizeDbError('updateBuilderCashBalance', error);
  }
}

export async function createTreasuryCheck(
  userId: number,
  input: ValidatedCheckInput
): Promise<{ check: TreasuryCheck; cashBalance: number }> {
  try {
    await connectToDatabase();
    const projectRef = await resolveOptionalProject(userId, input.projectId);
    const id = await getNextSequence('treasuryChecks');

    const created = await TreasuryCheckModel.create({
      id,
      userId,
      direction: input.direction,
      checkNumber: input.checkNumber,
      sayadId: input.sayadId,
      bankName: input.bankName,
      branch: input.branch,
      amount: input.amount,
      issueDateJalali: input.issueDateJalali,
      dueDateJalali: input.dueDateJalali,
      settlementDateJalali: input.settlementDateJalali,
      partyName: input.partyName,
      projectId: projectRef.projectId,
      projectName: projectRef.projectName,
      categoryName: input.categoryName,
      status: input.status,
      transferredTo: input.transferredTo,
      description: input.description,
    });

    const delta = computeCheckCashBalanceDelta(null, {
      direction: input.direction,
      status: input.status,
      amount: input.amount,
    });
    const cashBalance = await adjustCashBalance(userId, delta);

    return {
      check: serializeCheck(created.toObject()),
      cashBalance,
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
): Promise<{ check: TreasuryCheck; cashBalance: number }> {
  try {
    await connectToDatabase();
    const existing = await TreasuryCheckModel.findOne({
      id: checkId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('چک مورد نظر یافت نشد.');
    }

    const projectRef = await resolveOptionalProject(userId, input.projectId);
    const updated = await TreasuryCheckModel.findOneAndUpdate(
      { id: checkId, userId },
      {
        $set: {
          direction: input.direction,
          checkNumber: input.checkNumber,
          sayadId: input.sayadId,
          bankName: input.bankName,
          branch: input.branch,
          amount: input.amount,
          issueDateJalali: input.issueDateJalali,
          dueDateJalali: input.dueDateJalali,
          settlementDateJalali: input.settlementDateJalali,
          partyName: input.partyName,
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

    const delta = computeCheckCashBalanceDelta(
      {
        direction: existing.direction,
        status: existing.status,
        amount: existing.amount,
      },
      {
        direction: updated.direction,
        status: updated.status,
        amount: updated.amount,
      }
    );
    const cashBalance = await adjustCashBalance(userId, delta);

    return {
      check: serializeCheck(updated),
      cashBalance,
    };
  } catch (error) {
    throw sanitizeDbError('updateTreasuryCheck', error);
  }
}

export async function deleteTreasuryCheck(
  userId: number,
  checkId: number
): Promise<{ deleted: boolean; cashBalance: number }> {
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

    const delta = computeCheckCashBalanceDelta(
      {
        direction: existing.direction,
        status: existing.status,
        amount: existing.amount,
      },
      null
    );
    const cashBalance = await adjustCashBalance(userId, delta);

    return { deleted: true, cashBalance };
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
    const projectRef = await resolveOptionalProject(userId, input.projectId);
    const id = await getNextSequence('treasuryInvoices');

    const created = await TreasuryInvoiceModel.create({
      id,
      userId,
      invoiceNumber: input.invoiceNumber,
      title: input.title,
      supplierName: input.supplierName,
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

    const projectRef = await resolveOptionalProject(userId, input.projectId);
    const updated = await TreasuryInvoiceModel.findOneAndUpdate(
      { id: invoiceId, userId },
      {
        $set: {
          invoiceNumber: input.invoiceNumber,
          title: input.title,
          supplierName: input.supplierName,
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
): Promise<{ deleted: boolean; cashBalance: number }> {
  try {
    await connectToDatabase();
    const existing = await TreasuryInvoiceModel.findOne({
      id: invoiceId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    const restoreCashDelta = (existing.payments ?? []).reduce((sum, p) => {
      if (p.deductedFromCash && Number.isFinite(p.amount) && p.amount > 0) {
        return sum + p.amount;
      }
      return sum;
    }, 0);

    await TreasuryInvoiceModel.deleteOne({ id: invoiceId, userId });

    const cashBalance = await adjustCashBalance(userId, restoreCashDelta);

    if (Array.isArray(existing.images) && existing.images.length > 0) {
      await Promise.allSettled(
        existing.images.map((img) => deleteTreasuryImageFromS3(userId, img.key))
      );
    }

    return { deleted: true, cashBalance };
  } catch (error) {
    throw sanitizeDbError('deleteTreasuryInvoice', error);
  }
}

export async function addPaymentToTreasuryInvoice(
  userId: number,
  invoiceId: number,
  input: ValidatedInvoicePaymentInput
): Promise<{ invoice: TreasuryInvoice; cashBalance: number }> {
  try {
    await connectToDatabase();
    const existing = await TreasuryInvoiceModel.findOne({
      id: invoiceId,
      userId,
    }).lean();
    if (!existing) {
      throw new TreasuryNotFoundError('فاکتور یا قرارداد مورد نظر یافت نشد.');
    }

    let resolvedRefNumber = input.referenceNumber;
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
    }

    const paymentId = await getNextSequence('treasuryInvoicePayments');
    const newPayment: InvoicePaymentSubdoc = {
      id: paymentId,
      dateJalali: input.dateJalali,
      amount: input.amount,
      method: input.method,
      checkId: input.checkId,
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

    const cashDelta = input.deductedFromCash ? -input.amount : 0;
    const cashBalance = await adjustCashBalance(userId, cashDelta);

    return {
      invoice: serializeInvoice(updated),
      cashBalance,
    };
  } catch (error) {
    throw sanitizeDbError('addPaymentToTreasuryInvoice', error);
  }
}

export async function deletePaymentFromTreasuryInvoice(
  userId: number,
  invoiceId: number,
  paymentId: number
): Promise<{ invoice: TreasuryInvoice; cashBalance: number }> {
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

    const cashDelta =
      targetPayment.deductedFromCash &&
      Number.isFinite(targetPayment.amount) &&
      targetPayment.amount > 0
        ? targetPayment.amount
        : 0;
    const cashBalance = await adjustCashBalance(userId, cashDelta);

    return {
      invoice: serializeInvoice(updated),
      cashBalance,
    };
  } catch (error) {
    throw sanitizeDbError('deletePaymentFromTreasuryInvoice', error);
  }
}
