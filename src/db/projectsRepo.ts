import { cloneDefault5GroupCategories } from "../data/defaultCategoryTree";
import { DEFAULT_CATEGORIES_TEMPLATE } from "../data/pdfSeed";
import { connectToDatabase, DatabaseConfigError } from "../lib/mongodb";
import { deleteProjectImageFromS3 } from "../lib/projectImages";
import { CategoryModel, type CategoryDoc } from "../models/Category";
import { getNextSequence, getNextSequenceRange } from "../models/Counter";
import { ExpenseModel, type ExpenseDoc } from "../models/Expense";
import { ExpenseTagModel, type ExpenseTagDoc } from "../models/ExpenseTag";
import { PricingVersionModel, type PricingVersionDoc } from "../models/PricingVersion";
import { ProjectModel, type ProjectDoc } from "../models/Project";
import { ProjectWorkflowModel } from "../models/ProjectWorkflow";
import { TreasuryCheckModel } from "../models/TreasuryCheck";
import { TreasuryInvoiceModel } from "../models/TreasuryInvoice";
import { getCounterpartiesDataForUser } from "./counterpartiesRepo";
import { deleteAllMediaForProject } from "./projectMediaRepo";
import { getTreasuryDataForUser } from "./treasuryRepo";
import {
  deriveDirectSubcategories,
  ensureRelativePathInNodes,
  formatSubcategoryPathString,
  getExpenseCategoryPath,
  normalizeCategoryNodes,
  normalizeCategoryPath,
  remapCategoryRateKeysForRename,
} from "../utils/categoryTree";
import {
  formatMigratedFields,
  mapLegacyExpenseTo5GroupPath,
} from "../utils/legacyCategoryMigration";
import type {
  CategoryNode,
  ExpenseEntryMode,
  ExpenseImageAttachment,
  ExpenseUnitType,
  VersionItemSnapshot,
  WeightUnit,
} from "../types/app";

export class TagConflictError extends Error {
  constructor(message = "برچسبی با این نام از قبل در این پروژه وجود دارد.") {
    super(message);
    this.name = "TagConflictError";
  }
}

function sanitizeDbError(context: string, error: unknown): Error {
  if (error instanceof DatabaseConfigError || error instanceof TagConflictError) {
    return error;
  }
  console.error(`Database error in ${context}:`, error);
  return new Error("خطا در ارتباط با پایگاه داده. لطفاً دوباره تلاش کنید.", {
    cause: error,
  });
}

export function sanitizeRateRecord(input: unknown): Record<string, number> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return {};
  }
  const clean: Record<string, number> = {};
  for (const [key, val] of Object.entries(input)) {
    if (!key || key.startsWith("$") || key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    if (typeof val === "number" && Number.isFinite(val)) {
      clean[key] = val;
    }
  }
  return clean;
}

function serializeProject(doc: ProjectDoc) {
  return {
    id: doc.id,
    userId: doc.userId,
    name: doc.name,
    address: doc.address ?? "",
    description: doc.description ?? "",
    areaSqm: typeof doc.areaSqm === "number" ? doc.areaSqm : null,
    usefulAreaSqm: typeof doc.usefulAreaSqm === "number" ? doc.usefulAreaSqm : null,
    floors: typeof doc.floors === "number" ? doc.floors : null,
    units: typeof doc.units === "number" ? doc.units : null,
    startDateJalali: doc.startDateJalali ?? "",
    endDateJalali: doc.endDateJalali ?? "",
    status: doc.status ?? "در حال ساخت",
    currency: doc.currency ?? "تعیین‌نشده",
    taxPercent: typeof doc.taxPercent === "number" ? doc.taxPercent : 0,
    landPrice: typeof doc.landPrice === "number" ? doc.landPrice : 0,
    partnershipPercent: typeof doc.partnershipPercent === "number" ? doc.partnershipPercent : null,
    pdfAuditNote: doc.pdfAuditNote ?? "",
    draftCategoryRates: sanitizeRateRecord(doc.draftCategoryRates),
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

function serializeCategory(doc: CategoryDoc) {
  const legacySubs = Array.isArray(doc.subcategories) ? doc.subcategories : [];
  const children = normalizeCategoryNodes(doc.children, legacySubs, `c${doc.id}`);
  return {
    id: doc.id,
    projectId: doc.projectId,
    name: doc.name,
    sortOrder: typeof doc.sortOrder === "number" ? doc.sortOrder : 0,
    subcategories: deriveDirectSubcategories(children),
    children,
  };
}

function serializeTag(doc: ExpenseTagDoc) {
  return {
    id: doc.id,
    projectId: doc.projectId,
    name: doc.name,
    percentAdjustment:
      typeof doc.percentAdjustment === "number" ? doc.percentAdjustment : 0,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : undefined,
  };
}

const LEGACY_ELLIPSIS_TITLE = "سیمان، گچ، پودر سنگ و ...";
const EXPANDED_SEED_TITLE = "سیمان، گچ و خاک، گچ سفید، سیمان سفید و پودر سنگ";

function normalizeLegacySeedTitle(title: string | null | undefined): string {
  const trimmed = typeof title === "string" ? title : "";
  return trimmed.trim() === LEGACY_ELLIPSIS_TITLE ? EXPANDED_SEED_TITLE : trimmed;
}

function serializeExpense(doc: ExpenseDoc) {
  const entryMode: ExpenseEntryMode =
    doc.entryMode === "detailed" || Boolean(doc.unitType)
      ? "detailed"
      : "general";
  const unitType: ExpenseUnitType | null =
    doc.unitType === "weight" ||
    doc.unitType === "count" ||
    doc.unitType === "meter" ||
    doc.unitType === "service"
      ? doc.unitType
      : null;
  const weightUnit: WeightUnit | null =
    doc.weightUnit === "kg" || doc.weightUnit === "ton" ? doc.weightUnit : null;
  const images: ExpenseImageAttachment[] = Array.isArray(doc.images)
    ? doc.images.map((img) => ({
        key: img.key,
        url: img.url,
        fileName: img.fileName ?? "image",
        contentType: img.contentType ?? "image/jpeg",
        size: typeof img.size === "number" ? img.size : 0,
        uploadedAt: img.uploadedAt ?? "",
      }))
    : [];

  const categoryPath = getExpenseCategoryPath({
    categoryName: doc.categoryName,
    subcategory: doc.subcategory ?? "",
    categoryPath: Array.isArray(doc.categoryPath) ? doc.categoryPath : undefined,
  });

  return {
    id: doc.id,
    projectId: doc.projectId,
    categoryId: typeof doc.categoryId === "number" ? doc.categoryId : null,
    categoryName: doc.categoryName,
    subcategory: doc.subcategory || formatSubcategoryPathString(categoryPath.slice(1)),
    categoryPath,
    tagId: typeof doc.tagId === "number" ? doc.tagId : null,
    tagName: doc.tagName ?? "",
    processStepKey:
      typeof doc.processStepKey === "string" && doc.processStepKey.trim()
        ? doc.processStepKey.trim()
        : null,
    processStepTitle: doc.processStepTitle ?? "",
    dateJalali: doc.dateJalali,
    title: normalizeLegacySeedTitle(doc.title),
    baseAmount: doc.baseAmount,
    overridePercent: typeof doc.overridePercent === "number" ? doc.overridePercent : null,
    source: doc.source ?? "دستی",
    entryMode,
    unitType,
    quantity: typeof doc.quantity === "number" ? doc.quantity : null,
    itemCount: typeof doc.itemCount === "number" ? doc.itemCount : null,
    weightUnit,
    unitPrice: typeof doc.unitPrice === "number" ? doc.unitPrice : null,
    description: doc.description ?? "",
    images,
  };
}

function serializeVersion(doc: PricingVersionDoc) {
  return {
    id: doc.id,
    projectId: doc.projectId,
    name: doc.name,
    versionDateJalali: doc.versionDateJalali,
    description: doc.description ?? "",
    baseReferenceType: doc.baseReferenceType === "VERSION" ? "VERSION" : "BASE",
    parentVersionId: typeof doc.parentVersionId === "number" ? doc.parentVersionId : null,
    parentVersionName: doc.parentVersionName ?? null,
    categoryRatesSnapshot: sanitizeRateRecord(doc.categoryRatesSnapshot),
    taxPercentSnapshot: typeof doc.taxPercentSnapshot === "number" ? doc.taxPercentSnapshot : 0,
    landPriceSnapshot: typeof doc.landPriceSnapshot === "number" ? doc.landPriceSnapshot : 0,
    partnershipPercentSnapshot: typeof doc.partnershipPercentSnapshot === "number" ? doc.partnershipPercentSnapshot : null,
    totalBaseAmount: doc.totalBaseAmount,
    totalReferenceAmount: doc.totalReferenceAmount,
    totalEstimatedAmount: doc.totalEstimatedAmount,
    diffFromBaseAmount: doc.diffFromBaseAmount,
    diffFromBasePercent: doc.diffFromBasePercent,
    itemsSnapshot: Array.isArray(doc.itemsSnapshot)
      ? doc.itemsSnapshot.map((item) => ({
          ...item,
          title: normalizeLegacySeedTitle(item.title),
        }))
      : [],
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : undefined,
  };
}

async function assertProjectOwnership(projectId: number, userId: number) {
  if (!Number.isInteger(projectId) || projectId <= 0) return null;
  if (!Number.isInteger(userId) || userId <= 0) return null;
  return ProjectModel.findOne({ id: projectId, userId }).lean();
}

export async function assertBuilderOwnsProject(
  userId: number,
  projectId: number,
): Promise<boolean> {
  try {
    await connectToDatabase();
    const owned = await assertProjectOwnership(projectId, userId);
    return Boolean(owned);
  } catch (error) {
    throw sanitizeDbError("assertBuilderOwnsProject", error);
  }
}

export async function getOwnedProjectName(userId: number, projectId: number): Promise<string | null> {
  try {
    await connectToDatabase();
    const project = await assertProjectOwnership(projectId, userId);
    return project?.name ?? null;
  } catch (error) {
    throw sanitizeDbError("getOwnedProjectName", error);
  }
}

export async function getOrSeedUserWorkspace(userId: number) {
  try {
    await connectToDatabase();

    let userProjects = await ProjectModel.find({ userId }).sort({ id: 1 }).lean();

    if (userProjects.length === 0) {
      const projectId = await getNextSequence("projects");
      await ProjectModel.create({
        id: projectId,
        userId,
        name: "پروژهٔ پیش‌فرض",
        address: "",
        description: "",
        areaSqm: null,
        usefulAreaSqm: null,
        floors: null,
        units: null,
        startDateJalali: "",
        endDateJalali: "",
        status: "در حال ساخت",
        currency: "تومان",
        taxPercent: 0,
        landPrice: 0,
        partnershipPercent: null,
        pdfAuditNote: "",
        draftCategoryRates: {},
      });

      const defaultTemplates = cloneDefault5GroupCategories();
      const catStartId = await getNextSequenceRange("categories", defaultTemplates.length);
      await CategoryModel.insertMany(
        defaultTemplates.map((c, idx) => ({
          id: catStartId + idx,
          projectId,
          name: c.name,
          sortOrder: c.sortOrder,
          subcategories: [...c.subcategories],
          children: c.children,
        })),
      );

      userProjects = await ProjectModel.find({ userId }).sort({ id: 1 }).lean();
    }

    const projectIds = userProjects.map((p) => p.id);
    if (projectIds.length === 0) {
      const [treasury, counterpartiesData] = await Promise.all([
        getTreasuryDataForUser(userId),
        getCounterpartiesDataForUser(userId),
      ]);
      return {
        projects: [],
        categories: [],
        expenses: [],
        versions: [],
        tags: [],
        cashBalance: treasury.cashBalance,
        bankAccounts: treasury.bankAccounts,
        checks: treasury.checks,
        invoices: treasury.invoices,
        counterpartyCategories: counterpartiesData.categories,
        counterparties: counterpartiesData.counterparties,
      };
    }

    const [allCategories, allExpenses, allVersions, allTags, treasury, counterpartiesData] =
      await Promise.all([
        CategoryModel.find({ projectId: { $in: projectIds } })
          .sort({ sortOrder: 1, id: 1 })
          .lean(),
        ExpenseModel.find({ projectId: { $in: projectIds } })
          .sort({ id: 1 })
          .lean(),
        PricingVersionModel.find({ projectId: { $in: projectIds } })
          .sort({ id: -1 })
          .lean(),
        ExpenseTagModel.find({ projectId: { $in: projectIds } })
          .sort({ id: 1 })
          .lean(),
        getTreasuryDataForUser(userId),
        getCounterpartiesDataForUser(userId),
      ]);

    return {
      projects: userProjects.map(serializeProject),
      categories: allCategories.map(serializeCategory),
      expenses: allExpenses.map(serializeExpense),
      versions: allVersions.map(serializeVersion),
      tags: allTags.map(serializeTag),
      cashBalance: treasury.cashBalance,
      bankAccounts: treasury.bankAccounts,
      checks: treasury.checks,
      invoices: treasury.invoices,
      counterpartyCategories: counterpartiesData.categories,
      counterparties: counterpartiesData.counterparties,
    };
  } catch (error) {
    throw sanitizeDbError("getOrSeedUserWorkspace", error);
  }
}

export async function createProjectForUser(
  userId: number,
  data: {
    name: string;
    address?: string;
    description?: string;
    areaSqm?: number | null;
    usefulAreaSqm?: number | null;
    floors?: number | null;
    units?: number | null;
    startDateJalali?: string;
    endDateJalali?: string;
    status?: string;
    currency?: string;
    taxPercent?: number;
    landPrice?: number;
    partnershipPercent?: number | null;
  },
) {
  try {
    await connectToDatabase();

    const projectId = await getNextSequence("projects");
    const createdDoc = await ProjectModel.create({
      id: projectId,
      userId,
      name: data.name,
      address: data.address ?? "",
      description: data.description ?? "",
      areaSqm: data.areaSqm ?? null,
      usefulAreaSqm: data.usefulAreaSqm ?? null,
      floors: data.floors ?? null,
      units: data.units ?? null,
      startDateJalali: data.startDateJalali ?? "",
      endDateJalali: data.endDateJalali ?? "",
      status: data.status ?? "در حال ساخت",
      currency: data.currency ?? "تومان",
      taxPercent: data.taxPercent ?? 0,
      landPrice: data.landPrice ?? 0,
      partnershipPercent: data.partnershipPercent ?? null,
      pdfAuditNote: "",
      draftCategoryRates: {},
    });

    const defaultTemplates = cloneDefault5GroupCategories();
    const catStartId = await getNextSequenceRange("categories", defaultTemplates.length);
    const insertedCats = await CategoryModel.insertMany(
      defaultTemplates.map((c, idx) => ({
        id: catStartId + idx,
        projectId,
        name: c.name,
        sortOrder: c.sortOrder,
        subcategories: [...c.subcategories],
        children: c.children,
      })),
    );

    return {
      project: serializeProject(createdDoc.toObject()),
      categories: insertedCats.map((c) => serializeCategory(c.toObject())),
    };
  } catch (error) {
    throw sanitizeDbError("createProjectForUser", error);
  }
}

export async function updateProjectForUser(
  userId: number,
  projectId: number,
  data: Partial<{
    name: string;
    address: string;
    description: string;
    areaSqm: number | null;
    usefulAreaSqm: number | null;
    floors: number | null;
    units: number | null;
    startDateJalali: string;
    endDateJalali: string;
    status: string;
    currency: string;
    taxPercent: number;
    landPrice: number;
    partnershipPercent: number | null;
    draftCategoryRates: Record<string, number>;
  }>,
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const cleanData: Record<string, unknown> = { ...data };
    if (data.draftCategoryRates !== undefined) {
      cleanData.draftCategoryRates = sanitizeRateRecord(data.draftCategoryRates);
    }

    const updated = await ProjectModel.findOneAndUpdate({ id: projectId, userId }, { $set: cleanData }, { returnDocument: "after" }).lean();

    if (updated && data.name && data.name !== owned.name) {
      await Promise.all([
        TreasuryCheckModel.updateMany(
          { userId, projectId },
          { $set: { projectName: updated.name } }
        ),
        TreasuryInvoiceModel.updateMany(
          { userId, projectId },
          { $set: { projectName: updated.name } }
        ),
      ]);
    }

    return updated ? serializeProject(updated) : null;
  } catch (error) {
    throw sanitizeDbError("updateProjectForUser", error);
  }
}

export async function deleteProjectForUser(userId: number, projectId: number) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return false;

    const projectExpenses = await ExpenseModel.find({ projectId })
      .select({ images: 1 })
      .lean();
    const imageKeys = projectExpenses.flatMap((exp) =>
      Array.isArray(exp.images) ? exp.images.map((i) => i.key) : [],
    );

    await Promise.all([
      CategoryModel.deleteMany({ projectId }),
      ExpenseModel.deleteMany({ projectId }),
      ExpenseTagModel.deleteMany({ projectId }),
      PricingVersionModel.deleteMany({ projectId }),
      deleteAllMediaForProject(projectId),
      import('./sharedFoldersRepo').then((m) => m.cleanupSharedFoldersForProject(projectId)),
      TreasuryCheckModel.updateMany(
        { userId, projectId },
        { $set: { projectId: null } }
      ),
      TreasuryInvoiceModel.updateMany(
        { userId, projectId },
        { $set: { projectId: null } }
      ),
      ProjectModel.deleteOne({ id: projectId, userId }),
    ]);

    if (imageKeys.length > 0) {
      await Promise.allSettled(
        imageKeys.map((key) => deleteProjectImageFromS3(projectId, key)),
      );
    }

    return true;
  } catch (error) {
    throw sanitizeDbError("deleteProjectForUser", error);
  }
}

export async function createCategoryForProject(
  userId: number,
  projectId: number,
  data: {
    name: string;
    subcategories?: string[];
    children?: CategoryNode[];
    sortOrder?: number;
  },
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const existing = await CategoryModel.find({ projectId }).lean();
    const maxOrder = existing.reduce((m, c) => Math.max(m, c.sortOrder), 0);
    const id = await getNextSequence("categories");

    const children = normalizeCategoryNodes(
      data.children,
      data.subcategories ?? [],
      `c${id}`,
    );

    const created = await CategoryModel.create({
      id,
      projectId,
      name: data.name,
      sortOrder: data.sortOrder ?? maxOrder + 1,
      subcategories: deriveDirectSubcategories(children),
      children,
    });

    return serializeCategory(created.toObject());
  } catch (error) {
    throw sanitizeDbError("createCategoryForProject", error);
  }
}

export async function updateCategoryForProject(
  userId: number,
  projectId: number,
  categoryId: number,
  data: Partial<{
    name: string;
    subcategories: string[];
    children: CategoryNode[];
    sortOrder: number;
  }>,
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const oldCat = await CategoryModel.findOne({
      id: categoryId,
      projectId,
    }).lean();
    if (!oldCat) return null;

    const updatePayload: Record<string, unknown> = {};
    if (typeof data.name === "string" && data.name.trim()) {
      updatePayload.name = data.name.trim();
    }
    if (typeof data.sortOrder === "number" && Number.isFinite(data.sortOrder)) {
      updatePayload.sortOrder = data.sortOrder;
    }
    if (data.children !== undefined) {
      const normalizedChildren = normalizeCategoryNodes(
        data.children,
        [],
        `c${categoryId}`,
      );
      updatePayload.children = normalizedChildren;
      updatePayload.subcategories = deriveDirectSubcategories(normalizedChildren);
    } else if (data.subcategories !== undefined) {
      const normalizedChildren = normalizeCategoryNodes(
        [],
        data.subcategories,
        `c${categoryId}`,
      );
      updatePayload.children = normalizedChildren;
      updatePayload.subcategories = deriveDirectSubcategories(normalizedChildren);
    }

    const updated = await CategoryModel.findOneAndUpdate(
      { id: categoryId, projectId },
      { $set: updatePayload },
      { returnDocument: "after" },
    ).lean();

    if (!updated) return null;

    const nextName = typeof updatePayload.name === "string" ? updatePayload.name : oldCat.name;
    if (nextName && nextName !== oldCat.name) {
      await Promise.all([
        ExpenseModel.updateMany(
          { projectId, categoryId, "categoryPath.0": { $exists: true } },
          { $set: { categoryName: nextName, "categoryPath.0": nextName } },
        ),
        ExpenseModel.updateMany(
          { projectId, categoryId, "categoryPath.0": { $exists: false } },
          { $set: { categoryName: nextName } },
        ),
      ]);

      const rates = sanitizeRateRecord(owned.draftCategoryRates);
      const remappedRates = remapCategoryRateKeysForRename(
        rates,
        [oldCat.name],
        nextName,
      );
      await ProjectModel.updateOne(
        { id: projectId, userId },
        { $set: { draftCategoryRates: remappedRates } },
      );
    }

    return serializeCategory(updated);
  } catch (error) {
    throw sanitizeDbError("updateCategoryForProject", error);
  }
}

export async function resetProjectCategoriesToDefault(
  userId: number,
  projectId: number,
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const defaultTemplates = cloneDefault5GroupCategories();
    await CategoryModel.deleteMany({ projectId });
    const catStartId = await getNextSequenceRange("categories", defaultTemplates.length);
    const inserted = await CategoryModel.insertMany(
      defaultTemplates.map((c, idx) => ({
        id: catStartId + idx,
        projectId,
        name: c.name,
        sortOrder: c.sortOrder,
        subcategories: [...c.subcategories],
        children: c.children,
      })),
    );

    const catByName = new Map(inserted.map((c) => [c.name, c.id]));
    const projectExpenses = await ExpenseModel.find({ projectId }).lean();
    if (projectExpenses.length > 0) {
      await ExpenseModel.bulkWrite(
        projectExpenses.map((exp) => {
          const mappedPath = mapLegacyExpenseTo5GroupPath({
            title: exp.title,
            categoryName: exp.categoryName,
            subcategory: exp.subcategory ?? "",
            categoryPath: Array.isArray(exp.categoryPath) ? exp.categoryPath : undefined,
          });
          const fields = formatMigratedFields(mappedPath);
          return {
            updateOne: {
              filter: { id: exp.id, projectId },
              update: {
                $set: {
                  categoryId: catByName.get(fields.categoryName) ?? null,
                  categoryName: fields.categoryName,
                  subcategory: fields.subcategory,
                  categoryPath: fields.categoryPath,
                },
              },
            },
          };
        }),
      );
    }

    await ProjectModel.updateOne(
      { id: projectId, userId },
      { $set: { draftCategoryRates: {} } },
    );

    const updatedProjectExpenses = await ExpenseModel.find({ projectId })
      .sort({ id: 1 })
      .lean();

    return {
      categories: inserted.map((c) => serializeCategory(c.toObject())),
      expenses: updatedProjectExpenses.map(serializeExpense),
    };
  } catch (error) {
    throw sanitizeDbError("resetProjectCategoriesToDefault", error);
  }
}

export async function reorderCategoriesForProject(userId: number, projectId: number, orderedIds: number[]) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return false;

    if (orderedIds.length > 0) {
      await CategoryModel.bulkWrite(
        orderedIds.map((catId, idx) => ({
          updateOne: {
            filter: { id: catId, projectId },
            update: { $set: { sortOrder: idx + 1 } },
          },
        })),
      );
    }

    return true;
  } catch (error) {
    throw sanitizeDbError("reorderCategoriesForProject", error);
  }
}

export async function deleteCategoryForProject(userId: number, projectId: number, categoryId: number, targetCategoryId: number | null) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return false;

    if (targetCategoryId) {
      const targetCat = await CategoryModel.findOne({
        id: targetCategoryId,
        projectId,
      }).lean();
      if (targetCat) {
        await ExpenseModel.updateMany(
          { projectId, categoryId },
          {
            $set: {
              categoryId: targetCat.id,
              categoryName: targetCat.name,
            },
          },
        );
      }
    } else {
      await ExpenseModel.updateMany({ projectId, categoryId }, { $set: { categoryId: null } });
    }

    await CategoryModel.deleteOne({ id: categoryId, projectId });
    return true;
  } catch (error) {
    throw sanitizeDbError("deleteCategoryForProject", error);
  }
}

export async function createExpensesForProject(
  userId: number,
  projectId: number,
  items: Array<{
    categoryName: string;
    subcategory: string;
    categoryPath?: string[];
    tagId?: number | null;
    processStepKey?: string | null;
    processStepTitle?: string;
    dateJalali: string;
    title: string;
    baseAmount: number;
    overridePercent?: number | null;
    source: string;
    entryMode?: ExpenseEntryMode;
    unitType?: ExpenseUnitType | null;
    quantity?: number | null;
    itemCount?: number | null;
    weightUnit?: WeightUnit | null;
    unitPrice?: number | null;
    description?: string;
    images?: ExpenseImageAttachment[];
  }>,
  mode: "append" | "replace" = "append",
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    if (mode === "replace") {
      await ExpenseModel.deleteMany({ projectId });
    }

    const hasStepLink = items.some((it) => Boolean(it.processStepKey));
    const [existingCats, existingTags, workflowDoc] = await Promise.all([
      CategoryModel.find({ projectId }).lean(),
      ExpenseTagModel.find({ projectId }).lean(),
      hasStepLink
        ? ProjectWorkflowModel.findOne({ projectId, builderId: userId })
            .select({ activities: 1 })
            .lean()
        : Promise.resolve(null),
    ]);
    const catByName = new Map<string, CategoryDoc>(existingCats.map((c) => [c.name, c]));
    const tagById = new Map<number, ExpenseTagDoc>(existingTags.map((t) => [t.id, t]));
    const stepTitleByKey = new Map<string, string>(
      Array.isArray(workflowDoc?.activities)
        ? workflowDoc.activities.map((a) => [String(a.key), String(a.title ?? "")])
        : []
    );
    let maxOrder = existingCats.reduce((m, c) => Math.max(m, c.sortOrder), 0);

    const normalizedPaths: string[][] = [];

    for (const item of items) {
      const path = getExpenseCategoryPath({
        categoryName: item.categoryName,
        subcategory: item.subcategory,
        categoryPath: item.categoryPath,
      });
      const rootName = path[0] || item.categoryName;
      const subParts = path.slice(1);
      normalizedPaths.push(path);

      let cat = catByName.get(rootName);
      if (!cat) {
        maxOrder += 1;
        const catId = await getNextSequence("categories");
        const ensured = ensureRelativePathInNodes([], subParts, `c${catId}`);
        const created = await CategoryModel.create({
          id: catId,
          projectId,
          name: rootName,
          sortOrder: maxOrder,
          subcategories: deriveDirectSubcategories(ensured.nodes),
          children: ensured.nodes,
        });
        cat = created.toObject();
        catByName.set(cat.name, cat);
      } else if (subParts.length > 0) {
        const currentChildren = normalizeCategoryNodes(
          cat.children,
          Array.isArray(cat.subcategories) ? cat.subcategories : [],
          `c${cat.id}`,
        );
        const ensured = ensureRelativePathInNodes(currentChildren, subParts, `c${cat.id}`);
        if (ensured.changed || !Array.isArray(cat.children) || cat.children.length === 0) {
          const nextSubs = deriveDirectSubcategories(ensured.nodes);
          const updatedCat = await CategoryModel.findOneAndUpdate(
            { id: cat.id, projectId },
            { $set: { children: ensured.nodes, subcategories: nextSubs } },
            { returnDocument: "after" },
          ).lean();
          if (updatedCat) {
            cat = updatedCat;
            catByName.set(cat.name, cat);
          }
        }
      }
    }

    const expStartId = await getNextSequenceRange("expenses", items.length);
    const inserted = await ExpenseModel.insertMany(
      items.map((item, idx) => {
        const path = normalizedPaths[idx];
        const rootName = path[0] || item.categoryName;
        const subDisplay = formatSubcategoryPathString(path.slice(1));
        const resolvedTag =
          typeof item.tagId === "number" ? tagById.get(item.tagId) ?? null : null;
        return {
          id: expStartId + idx,
          projectId,
          categoryId: catByName.get(rootName)?.id ?? null,
          categoryName: rootName,
          subcategory: subDisplay,
          categoryPath: path,
          tagId: resolvedTag ? resolvedTag.id : null,
          tagName: resolvedTag ? resolvedTag.name : "",
          processStepKey:
            typeof item.processStepKey === "string" && item.processStepKey.trim()
              ? item.processStepKey.trim()
              : null,
          processStepTitle:
            typeof item.processStepKey === "string" && item.processStepKey.trim()
              ? stepTitleByKey.get(item.processStepKey.trim()) ||
                (typeof item.processStepTitle === "string" ? item.processStepTitle.trim() : "")
              : "",
          dateJalali: item.dateJalali,
          title: item.title,
          baseAmount: item.baseAmount,
          overridePercent: item.overridePercent ?? null,
          source: item.source,
          entryMode: item.entryMode ?? "general",
          unitType: item.unitType ?? null,
          quantity: item.quantity ?? null,
          itemCount: item.itemCount ?? null,
          weightUnit: item.weightUnit ?? null,
          unitPrice: item.unitPrice ?? null,
          description: item.description ?? "",
          images: Array.isArray(item.images) ? item.images : [],
        };
      }),
    );

    const updatedCats = await CategoryModel.find({ projectId }).sort({ sortOrder: 1, id: 1 }).lean();

    return {
      inserted: inserted.map((e) => serializeExpense(e.toObject())),
      categories: updatedCats.map(serializeCategory),
    };
  } catch (error) {
    throw sanitizeDbError("createExpensesForProject", error);
  }
}

export async function updateExpenseForProject(
  userId: number,
  projectId: number,
  expenseId: number,
  data: Partial<{
    categoryId: number | null;
    categoryName: string;
    subcategory: string;
    categoryPath: string[];
    tagId: number | null;
    processStepKey: string | null;
    processStepTitle: string;
    dateJalali: string;
    title: string;
    baseAmount: number;
    overridePercent: number | null;
    entryMode: ExpenseEntryMode;
    unitType: ExpenseUnitType | null;
    quantity: number | null;
    itemCount: number | null;
    weightUnit: WeightUnit | null;
    unitPrice: number | null;
    description: string;
    images: ExpenseImageAttachment[];
  }>,
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const existing = await ExpenseModel.findOne({ id: expenseId, projectId }).lean();
    if (!existing) return null;

    const cleanUpdates: Record<string, unknown> = { ...data };

    const hasPathMutation =
      data.categoryPath !== undefined ||
      data.categoryName !== undefined ||
      data.subcategory !== undefined;

    if (hasPathMutation) {
      const nextPath =
        Array.isArray(data.categoryPath) && data.categoryPath.length > 0
          ? normalizeCategoryPath(data.categoryPath)
          : getExpenseCategoryPath({
              categoryName: data.categoryName ?? existing.categoryName,
              subcategory: data.subcategory ?? existing.subcategory ?? "",
            });
      if (nextPath.length > 0) {
        const rootName = nextPath[0];
        const subParts = nextPath.slice(1);
        cleanUpdates.categoryName = rootName;
        cleanUpdates.categoryPath = nextPath;
        cleanUpdates.subcategory = formatSubcategoryPathString(subParts);

        const cat = await CategoryModel.findOne({
          projectId,
          name: rootName,
        }).lean();
        if (cat) {
          cleanUpdates.categoryId = cat.id;
          if (subParts.length > 0) {
            const currentChildren = normalizeCategoryNodes(
              cat.children,
              Array.isArray(cat.subcategories) ? cat.subcategories : [],
              `c${cat.id}`,
            );
            const ensured = ensureRelativePathInNodes(currentChildren, subParts, `c${cat.id}`);
            if (ensured.changed) {
              await CategoryModel.updateOne(
                { id: cat.id, projectId },
                {
                  $set: {
                    children: ensured.nodes,
                    subcategories: deriveDirectSubcategories(ensured.nodes),
                  },
                },
              );
            }
          }
        }
      }
    }

    if (data.tagId !== undefined) {
      if (data.tagId === null) {
        cleanUpdates.tagId = null;
        cleanUpdates.tagName = "";
      } else if (typeof data.tagId === "number") {
        const tagDoc = await ExpenseTagModel.findOne({
          id: data.tagId,
          projectId,
        }).lean();
        if (tagDoc) {
          cleanUpdates.tagId = tagDoc.id;
          cleanUpdates.tagName = tagDoc.name;
        } else {
          cleanUpdates.tagId = null;
          cleanUpdates.tagName = "";
        }
      }
    }

    if (data.processStepKey !== undefined) {
      if (!data.processStepKey || !data.processStepKey.trim()) {
        cleanUpdates.processStepKey = null;
        cleanUpdates.processStepTitle = "";
      } else {
        const cleanedKey = data.processStepKey.trim();
        cleanUpdates.processStepKey = cleanedKey;
        const workflowDoc = await ProjectWorkflowModel.findOne({
          projectId,
          builderId: userId,
        })
          .select({ activities: 1 })
          .lean();
        const matchedStep = Array.isArray(workflowDoc?.activities)
          ? workflowDoc.activities.find((a) => String(a.key) === cleanedKey)
          : undefined;
        cleanUpdates.processStepTitle =
          matchedStep?.title ||
          (typeof data.processStepTitle === "string" ? data.processStepTitle.trim() : "") ||
          (existing.processStepKey === cleanedKey ? existing.processStepTitle ?? "" : "");
      }
    }

    const updated = await ExpenseModel.findOneAndUpdate(
      { id: expenseId, projectId },
      { $set: cleanUpdates },
      { returnDocument: "after" },
    ).lean();

    if (updated && Array.isArray(data.images) && Array.isArray(existing.images)) {
      const nextKeys = new Set(data.images.map((i) => i.key));
      const removedKeys = existing.images
        .map((i) => i.key)
        .filter((key) => !nextKeys.has(key));
      if (removedKeys.length > 0) {
        await Promise.allSettled(
          removedKeys.map((key) => deleteProjectImageFromS3(projectId, key)),
        );
      }
    }

    return updated ? serializeExpense(updated) : null;
  } catch (error) {
    throw sanitizeDbError("updateExpenseForProject", error);
  }
}

export async function bulkSetSubcategoryOverrideForProject(
  userId: number,
  projectId: number,
  categoryName: string,
  subcategory: string,
  overridePercent: number | null,
  categoryPath?: string[],
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const cleanPath = Array.isArray(categoryPath)
      ? normalizeCategoryPath(categoryPath)
      : [];

    const filter =
      cleanPath.length > 1
        ? {
            projectId,
            $or: [
              { categoryPath: cleanPath },
              {
                categoryName: cleanPath[0],
                subcategory: formatSubcategoryPathString(cleanPath.slice(1)),
              },
            ],
          }
        : cleanPath.length === 1
          ? { projectId, categoryName: cleanPath[0] }
          : { projectId, categoryName, subcategory };

    await ExpenseModel.updateMany(filter, { $set: { overridePercent } });

    const updated = await ExpenseModel.find(filter).sort({ id: 1 }).lean();

    return updated.map(serializeExpense);
  } catch (error) {
    throw sanitizeDbError("bulkSetSubcategoryOverrideForProject", error);
  }
}

export async function deleteExpenseForProject(userId: number, projectId: number, expenseId: number) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return false;

    const existing = await ExpenseModel.findOne({ id: expenseId, projectId }).lean();
    if (!existing) return false;

    const res = await ExpenseModel.deleteOne({ id: expenseId, projectId });
    if (res.deletedCount > 0 && Array.isArray(existing.images) && existing.images.length > 0) {
      await Promise.allSettled(
        existing.images.map((img) => deleteProjectImageFromS3(projectId, img.key)),
      );
    }
    return res.deletedCount > 0;
  } catch (error) {
    throw sanitizeDbError("deleteExpenseForProject", error);
  }
}

export async function createPricingVersionForProject(
  userId: number,
  projectId: number,
  payload: {
    name: string;
    versionDateJalali: string;
    description: string;
    baseReferenceType: "BASE" | "VERSION";
    parentVersionId: number | null;
    parentVersionName: string | null;
    categoryRatesSnapshot: Record<string, number>;
    taxPercentSnapshot: number;
    landPriceSnapshot: number;
    partnershipPercentSnapshot: number | null;
    totalBaseAmount: number;
    totalReferenceAmount: number;
    totalEstimatedAmount: number;
    diffFromBaseAmount: number;
    diffFromBasePercent: number;
    itemsSnapshot: VersionItemSnapshot[];
  },
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const id = await getNextSequence("pricingVersions");
    const created = await PricingVersionModel.create({
      id,
      projectId,
      ...payload,
      categoryRatesSnapshot: sanitizeRateRecord(payload.categoryRatesSnapshot),
    });

    return serializeVersion(created.toObject());
  } catch (error) {
    throw sanitizeDbError("createPricingVersionForProject", error);
  }
}

export async function updatePricingVersionMetaForProject(
  userId: number,
  projectId: number,
  versionId: number,
  data: { name: string; versionDateJalali: string; description: string },
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const updated = await PricingVersionModel.findOneAndUpdate(
      { id: versionId, projectId },
      {
        $set: {
          name: data.name,
          versionDateJalali: data.versionDateJalali,
          description: data.description,
        },
      },
      { returnDocument: "after" },
    ).lean();

    return updated ? serializeVersion(updated) : null;
  } catch (error) {
    throw sanitizeDbError("updatePricingVersionMetaForProject", error);
  }
}

export async function deletePricingVersionForProject(userId: number, projectId: number, versionId: number) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return false;

    const res = await PricingVersionModel.deleteOne({
      id: versionId,
      projectId,
    });
    return res.deletedCount > 0;
  } catch (error) {
    throw sanitizeDbError("deletePricingVersionForProject", error);
  }
}

export async function listTagsForProject(userId: number, projectId: number) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const docs = await ExpenseTagModel.find({ projectId }).sort({ id: 1 }).lean();
    return docs.map(serializeTag);
  } catch (error) {
    throw sanitizeDbError("listTagsForProject", error);
  }
}

export async function createTagForProject(
  userId: number,
  projectId: number,
  data: { name: string; percentAdjustment?: number },
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const existing = await ExpenseTagModel.findOne({
      projectId,
      name: data.name,
    }).lean();
    if (existing) {
      throw new TagConflictError();
    }

    const id = await getNextSequence("tags");
    const created = await ExpenseTagModel.create({
      id,
      projectId,
      name: data.name,
      percentAdjustment:
        typeof data.percentAdjustment === "number" &&
        Number.isFinite(data.percentAdjustment)
          ? data.percentAdjustment
          : 0,
    });

    return serializeTag(created.toObject());
  } catch (error) {
    throw sanitizeDbError("createTagForProject", error);
  }
}

export async function updateTagForProject(
  userId: number,
  projectId: number,
  tagId: number,
  data: Partial<{ name: string; percentAdjustment: number }>,
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return null;

    const existing = await ExpenseTagModel.findOne({ id: tagId, projectId }).lean();
    if (!existing) return null;

    const cleanUpdates: Record<string, unknown> = {};
    if (data.name !== undefined) {
      if (data.name !== existing.name) {
        const dup = await ExpenseTagModel.findOne({
          projectId,
          name: data.name,
          id: { $ne: tagId },
        }).lean();
        if (dup) {
          throw new TagConflictError();
        }
      }
      cleanUpdates.name = data.name;
    }

    if (
      data.percentAdjustment !== undefined &&
      typeof data.percentAdjustment === "number" &&
      Number.isFinite(data.percentAdjustment)
    ) {
      cleanUpdates.percentAdjustment = data.percentAdjustment;
    }

    const updated = await ExpenseTagModel.findOneAndUpdate(
      { id: tagId, projectId },
      { $set: cleanUpdates },
      { returnDocument: "after" },
    ).lean();

    if (!updated) return null;

    if (data.name && data.name !== existing.name) {
      await ExpenseModel.updateMany(
        { projectId, tagId },
        { $set: { tagName: data.name } },
      );
    }

    return serializeTag(updated);
  } catch (error) {
    throw sanitizeDbError("updateTagForProject", error);
  }
}

export async function deleteTagForProject(
  userId: number,
  projectId: number,
  tagId: number,
) {
  try {
    await connectToDatabase();

    const owned = await assertProjectOwnership(projectId, userId);
    if (!owned) return false;

    const res = await ExpenseTagModel.deleteOne({ id: tagId, projectId });
    if (res.deletedCount > 0) {
      await ExpenseModel.updateMany(
        { projectId, tagId },
        { $set: { tagId: null, tagName: "" } },
      );
      return true;
    }
    return false;
  } catch (error) {
    throw sanitizeDbError("deleteTagForProject", error);
  }
}
