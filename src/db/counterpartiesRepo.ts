import { connectToDatabase, DatabaseConfigError } from '../lib/mongodb';
import {
  BankAccountModel,
} from '../models/BankAccount';
import { getNextSequence } from '../models/Counter';
import {
  CounterpartyModel,
  type CounterpartyDoc,
} from '../models/Counterparty';
import {
  CounterpartyCategoryModel,
  type CounterpartyCategoryDoc,
} from '../models/CounterpartyCategory';
import { ProjectBuyerAccountModel } from '../models/ProjectBuyerAccount';
import { ProjectShareOrderModel } from '../models/ProjectShareOrder';
import { ProjectWaitlistEntryModel } from '../models/ProjectWaitlistEntry';
import { TreasuryCheckModel } from '../models/TreasuryCheck';
import { TreasuryInvoiceModel } from '../models/TreasuryInvoice';
import type { Counterparty, CounterpartyCategory } from '../types/app';
import {
  DEFAULT_BUYER_CATEGORY_NAME,
  type ValidatedCounterpartyCategoryInput,
  type ValidatedCounterpartyInput,
} from '../utils/counterparties';

export class CounterpartyNotFoundError extends Error {
  constructor(message = 'مورد درخواست‌شده یافت نشد.') {
    super(message);
    this.name = 'CounterpartyNotFoundError';
  }
}

export class CounterpartyValidationError extends Error {
  constructor(message = 'اطلاعات ارسال‌شده معتبر نیست.') {
    super(message);
    this.name = 'CounterpartyValidationError';
  }
}

export class CounterpartyConflictError extends Error {
  constructor(message = 'موردی با این مشخصات از قبل وجود دارد.') {
    super(message);
    this.name = 'CounterpartyConflictError';
  }
}

function sanitizeDbError(context: string, error: unknown): Error {
  if (
    error instanceof DatabaseConfigError ||
    error instanceof CounterpartyNotFoundError ||
    error instanceof CounterpartyValidationError ||
    error instanceof CounterpartyConflictError
  ) {
    return error;
  }
  console.error(`Database error in ${context}:`, error);
  return new Error('خطا در ارتباط با پایگاه داده. لطفاً دوباره تلاش کنید.', {
    cause: error,
  });
}

function serializeCategory(
  doc: CounterpartyCategoryDoc,
  counterpartyCount?: number
): CounterpartyCategory {
  return {
    id: doc.id,
    userId: doc.userId,
    name: doc.name,
    description: doc.description ?? '',
    ...(typeof counterpartyCount === 'number' ? { counterpartyCount } : {}),
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeCounterparty(doc: CounterpartyDoc): Counterparty {
  return {
    id: doc.id,
    userId: doc.userId,
    fullName: doc.fullName,
    phone: doc.phone ?? '',
    birthdayJalali: doc.birthdayJalali ?? '',
    address: doc.address ?? '',
    nationalId: doc.nationalId ?? '',
    description: doc.description ?? '',
    categoryId: typeof doc.categoryId === 'number' ? doc.categoryId : null,
    categoryName: doc.categoryName ?? '',
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

export async function ensureDefaultBuyerCategory(
  userId: number
): Promise<CounterpartyCategoryDoc> {
  const existing = await CounterpartyCategoryModel.findOne({
    userId,
    name: DEFAULT_BUYER_CATEGORY_NAME,
  }).lean();
  if (existing) {
    return existing;
  }

  const id = await getNextSequence('counterpartyCategories');
  const created = await CounterpartyCategoryModel.create({
    id,
    userId,
    name: DEFAULT_BUYER_CATEGORY_NAME,
    description: 'خریداران و سهامداران پروژه‌های ساختمانی',
  });
  return created.toObject();
}

export async function getCounterpartiesDataForUser(userId: number): Promise<{
  categories: CounterpartyCategory[];
  counterparties: Counterparty[];
}> {
  try {
    await connectToDatabase();
    await ensureDefaultBuyerCategory(userId);
    const [categories, counterparties] = await Promise.all([
      CounterpartyCategoryModel.find({ userId }).sort({ id: 1 }).lean(),
      CounterpartyModel.find({ userId }).sort({ fullName: 1, id: -1 }).lean(),
    ]);

    const countByCategory = new Map<number, number>();
    for (const cp of counterparties) {
      if (typeof cp.categoryId === 'number') {
        countByCategory.set(
          cp.categoryId,
          (countByCategory.get(cp.categoryId) ?? 0) + 1
        );
      }
    }

    return {
      categories: categories.map((cat) =>
        serializeCategory(cat, countByCategory.get(cat.id) ?? 0)
      ),
      counterparties: counterparties.map(serializeCounterparty),
    };
  } catch (error) {
    throw sanitizeDbError('getCounterpartiesDataForUser', error);
  }
}

export async function createCounterpartyCategory(
  userId: number,
  input: ValidatedCounterpartyCategoryInput
): Promise<CounterpartyCategory> {
  try {
    await connectToDatabase();
    const existing = await CounterpartyCategoryModel.find({ userId })
      .select({ name: 1 })
      .lean();
    if (
      existing.some(
        (c) => c.name.trim().toLowerCase() === input.name.toLowerCase()
      )
    ) {
      throw new CounterpartyConflictError(
        'دسته‌بندی با این نام از قبل ثبت شده است.'
      );
    }

    const id = await getNextSequence('counterpartyCategories');
    const created = await CounterpartyCategoryModel.create({
      id,
      userId,
      name: input.name,
      description: input.description,
    });

    return serializeCategory(created.toObject(), 0);
  } catch (error) {
    throw sanitizeDbError('createCounterpartyCategory', error);
  }
}

export async function updateCounterpartyCategory(
  userId: number,
  categoryId: number,
  input: ValidatedCounterpartyCategoryInput
): Promise<CounterpartyCategory> {
  try {
    await connectToDatabase();
    const existing = await CounterpartyCategoryModel.findOne({
      id: categoryId,
      userId,
    }).lean();
    if (!existing) {
      throw new CounterpartyNotFoundError('دسته‌بندی مورد نظر یافت نشد.');
    }

    const others = await CounterpartyCategoryModel.find({
      userId,
      id: { $ne: categoryId },
    })
      .select({ name: 1 })
      .lean();
    if (
      others.some(
        (c) => c.name.trim().toLowerCase() === input.name.toLowerCase()
      )
    ) {
      throw new CounterpartyConflictError(
        'دسته‌بندی دیگری با این نام از قبل وجود دارد.'
      );
    }

    const updated = await CounterpartyCategoryModel.findOneAndUpdate(
      { id: categoryId, userId },
      {
        $set: {
          name: input.name,
          description: input.description,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new CounterpartyNotFoundError('دسته‌بندی مورد نظر یافت نشد.');
    }

    if (input.name !== existing.name) {
      await CounterpartyModel.updateMany(
        { userId, categoryId },
        { $set: { categoryName: input.name } }
      );
    }

    const count = await CounterpartyModel.countDocuments({ userId, categoryId });
    return serializeCategory(updated, count);
  } catch (error) {
    throw sanitizeDbError('updateCounterpartyCategory', error);
  }
}

export async function deleteCounterpartyCategory(
  userId: number,
  categoryId: number,
  targetCategoryId?: number | null
): Promise<boolean> {
  try {
    await connectToDatabase();
    const existing = await CounterpartyCategoryModel.findOne({
      id: categoryId,
      userId,
    }).lean();
    if (!existing) {
      throw new CounterpartyNotFoundError('دسته‌بندی مورد نظر یافت نشد.');
    }

    const linkedCount = await CounterpartyModel.countDocuments({
      userId,
      categoryId,
    });

    if (linkedCount > 0) {
      if (targetCategoryId && targetCategoryId !== categoryId) {
        const target = await CounterpartyCategoryModel.findOne({
          id: targetCategoryId,
          userId,
        }).lean();
        if (!target) {
          throw new CounterpartyValidationError(
            'دسته‌بندی مقصد برای انتقال طرف‌حساب‌ها یافت نشد.'
          );
        }
        await CounterpartyModel.updateMany(
          { userId, categoryId },
          {
            $set: {
              categoryId: target.id,
              categoryName: target.name,
            },
          }
        );
      } else {
        throw new CounterpartyConflictError(
          'این دسته‌بندی دارای طرف‌حساب ثبت‌شده است. ابتدا طرف‌حساب‌های آن را منتقل یا حذف کنید.'
        );
      }
    }

    await CounterpartyCategoryModel.deleteOne({ id: categoryId, userId });
    return true;
  } catch (error) {
    throw sanitizeDbError('deleteCounterpartyCategory', error);
  }
}

export async function createCounterparty(
  userId: number,
  input: ValidatedCounterpartyInput
): Promise<Counterparty> {
  try {
    await connectToDatabase();
    const category = await CounterpartyCategoryModel.findOne({
      id: input.categoryId,
      userId,
    }).lean();
    if (!category) {
      throw new CounterpartyValidationError(
        'دسته‌بندی انتخاب‌شده متعلق به مجموعه شما نیست یا یافت نشد.'
      );
    }

    const existingUsers = await CounterpartyModel.find({ userId })
      .select({ fullName: 1, phone: 1 })
      .lean();
    if (
      existingUsers.some(
        (u) => u.fullName.trim().toLowerCase() === input.fullName.toLowerCase()
      )
    ) {
      throw new CounterpartyConflictError(
        'طرف‌حساب یا همکاری با این نام کامل از قبل ثبت شده است.'
      );
    }

    const id = await getNextSequence('counterparties');
    const created = await CounterpartyModel.create({
      id,
      userId,
      fullName: input.fullName,
      phone: input.phone,
      birthdayJalali: input.birthdayJalali,
      address: input.address,
      nationalId: input.nationalId,
      description: input.description,
      categoryId: category.id,
      categoryName: category.name,
    });

    return serializeCounterparty(created.toObject());
  } catch (error) {
    throw sanitizeDbError('createCounterparty', error);
  }
}

export async function updateCounterparty(
  userId: number,
  counterpartyId: number,
  input: ValidatedCounterpartyInput
): Promise<Counterparty> {
  try {
    await connectToDatabase();
    const existing = await CounterpartyModel.findOne({
      id: counterpartyId,
      userId,
    }).lean();
    if (!existing) {
      throw new CounterpartyNotFoundError('طرف‌حساب مورد نظر یافت نشد.');
    }

    const category = await CounterpartyCategoryModel.findOne({
      id: input.categoryId,
      userId,
    }).lean();
    if (!category) {
      throw new CounterpartyValidationError(
        'دسته‌بندی انتخاب‌شده معتبر نیست یا یافت نشد.'
      );
    }

    const others = await CounterpartyModel.find({
      userId,
      id: { $ne: counterpartyId },
    })
      .select({ fullName: 1 })
      .lean();
    if (
      others.some(
        (u) => u.fullName.trim().toLowerCase() === input.fullName.toLowerCase()
      )
    ) {
      throw new CounterpartyConflictError(
        'طرف‌حساب دیگری با این نام کامل وجود دارد.'
      );
    }

    const updated = await CounterpartyModel.findOneAndUpdate(
      { id: counterpartyId, userId },
      {
        $set: {
          fullName: input.fullName,
          phone: input.phone,
          birthdayJalali: input.birthdayJalali,
          address: input.address,
          nationalId: input.nationalId,
          description: input.description,
          categoryId: category.id,
          categoryName: category.name,
        },
      },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw new CounterpartyNotFoundError('طرف‌حساب مورد نظر یافت نشد.');
    }

    const linkedBuyer = await ProjectBuyerAccountModel.findOne({
      builderId: userId,
      counterpartyId,
    }).lean();

    const syncTasks: Promise<unknown>[] = [];
    if (input.fullName !== existing.fullName) {
      syncTasks.push(
        TreasuryCheckModel.updateMany(
          { userId, partyId: counterpartyId },
          { $set: { partyName: updated.fullName } }
        ),
        TreasuryInvoiceModel.updateMany(
          { userId, supplierId: counterpartyId },
          { $set: { supplierName: updated.fullName } }
        )
      );
    }
    if (linkedBuyer) {
      const phoneConflict = await ProjectBuyerAccountModel.findOne({
        builderId: userId,
        phone: input.phone,
        id: { $ne: linkedBuyer.id },
      }).lean();
      const buyerUpdate: Record<string, unknown> = {
        fullName: updated.fullName,
        birthdayJalali: updated.birthdayJalali,
        address: updated.address,
        nationalId: updated.nationalId,
        notes: updated.description,
      };
      if (!phoneConflict) {
        buyerUpdate.phone = updated.phone;
      }
      syncTasks.push(
        ProjectBuyerAccountModel.updateOne(
          { builderId: userId, id: linkedBuyer.id },
          { $set: buyerUpdate }
        ),
        ProjectShareOrderModel.updateMany(
          { builderId: userId, buyerId: linkedBuyer.id },
          {
            $set: {
              buyerName: updated.fullName,
              ...(phoneConflict ? {} : { buyerPhone: updated.phone }),
            },
          }
        ),
        ProjectWaitlistEntryModel.updateMany(
          { builderId: userId, buyerId: linkedBuyer.id },
          {
            $set: {
              buyerName: updated.fullName,
              ...(phoneConflict ? {} : { buyerPhone: updated.phone }),
            },
          }
        )
      );
    }
    if (syncTasks.length > 0) {
      await Promise.all(syncTasks);
    }

    // Keep unused import check happy if needed — BankAccountModel stays in treasuryRepo
    void BankAccountModel;

    return serializeCounterparty(updated);
  } catch (error) {
    throw sanitizeDbError('updateCounterparty', error);
  }
}

export async function deleteCounterparty(
  userId: number,
  counterpartyId: number
): Promise<boolean> {
  try {
    await connectToDatabase();
    const existing = await CounterpartyModel.findOne({
      id: counterpartyId,
      userId,
    }).lean();
    if (!existing) {
      throw new CounterpartyNotFoundError('طرف‌حساب مورد نظر یافت نشد.');
    }

    await Promise.all([
      CounterpartyModel.deleteOne({ id: counterpartyId, userId }),
      TreasuryCheckModel.updateMany(
        { userId, partyId: counterpartyId },
        { $set: { partyId: null } }
      ),
      TreasuryInvoiceModel.updateMany(
        { userId, supplierId: counterpartyId },
        { $set: { supplierId: null } }
      ),
      ProjectBuyerAccountModel.updateMany(
        { builderId: userId, counterpartyId },
        { $set: { counterpartyId: null } }
      ),
    ]);

    return true;
  } catch (error) {
    throw sanitizeDbError('deleteCounterparty', error);
  }
}
