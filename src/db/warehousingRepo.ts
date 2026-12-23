import { connectToDatabase } from '../lib/mongodb';
import { getNextSequence } from '../models/Counter';
import { ProjectModel } from '../models/Project';
import {
  ProjectMaterialRequirementModel,
  type ProjectMaterialRequirementDoc,
} from '../models/ProjectMaterialRequirement';
import {
  WarehouseMaterialModel,
  type WarehouseMaterialDoc,
} from '../models/WarehouseMaterial';
import { getTodayJalali, parseJalaliDate } from '../utils/jalali';
import {
  computeAlarmDateJalali,
  computeMaterialAvailability,
  DEFAULT_ALARM_LEAD_DAYS,
  deriveRequirementStatus,
  evaluateRequirementAlarm,
  roundQty,
  validateAllocationAmount,
  type MaterialAllocationBreakdown,
  type MaterialRequirementStatus,
  type MaterialSource,
  type ProjectMaterialRequirementLike,
  type RequirementAlarmEvaluation,
} from '../utils/warehousing';

export interface WarehouseMaterialDTO {
  id: number;
  name: string;
  category: string;
  unit: string;
  totalQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  allocations: MaterialAllocationBreakdown[];
  location: string;
  unitEstimatedPrice: number | null;
  notes: string;
  source: MaterialSource;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectMaterialRequirementDTO {
  id: number;
  projectId: number;
  projectName: string;
  materialId: number | null;
  materialName: string;
  category: string;
  unit: string;
  requiredQuantity: number;
  allocatedQuantity: number;
  shortageQuantity: number;
  processStepKey: string | null;
  processStepTitle: string;
  neededByDateJalali: string;
  alarmLeadDays: number;
  alarmDateJalali: string;
  status: MaterialRequirementStatus;
  source: MaterialSource;
  aiSuggestionNote: string;
  lastAlarmSentDateJalali: string;
  notes: string;
  createdByName: string;
  alarm: RequirementAlarmEvaluation;
  createdAt: string;
  updatedAt: string;
}

export interface WarehousingSnapshot {
  stockMaterials: WarehouseMaterialDTO[];
  requirements: ProjectMaterialRequirementDTO[];
  projects: Array<{ id: number; name: string; status: string }>;
  todayJalali: string;
  summary: {
    stockItemsCount: number;
    totalRequirementsCount: number;
    allocatedCount: number;
    shortageCount: number;
    dueAlarmsCount: number;
    overdueAlarmsCount: number;
    aiSuggestedCount: number;
  };
}

function toRequirementLike(
  doc: ProjectMaterialRequirementDoc
): ProjectMaterialRequirementLike {
  return {
    id: doc.id,
    projectId: doc.projectId,
    projectName: doc.projectName,
    materialId: doc.materialId ?? null,
    materialName: doc.materialName,
    category: doc.category,
    unit: doc.unit,
    requiredQuantity: doc.requiredQuantity,
    allocatedQuantity: doc.allocatedQuantity,
    processStepKey: doc.processStepKey ?? null,
    processStepTitle: doc.processStepTitle ?? '',
    neededByDateJalali: doc.neededByDateJalali ?? '',
    alarmLeadDays: doc.alarmLeadDays ?? DEFAULT_ALARM_LEAD_DAYS,
    alarmDateJalali: doc.alarmDateJalali ?? '',
    status: doc.status,
    source: doc.source ?? 'manual',
    aiSuggestionNote: doc.aiSuggestionNote ?? '',
    lastAlarmSentDateJalali: doc.lastAlarmSentDateJalali ?? '',
    notes: doc.notes ?? '',
  };
}

export async function getWarehousingSnapshot(params: {
  builderId: number;
  projectId?: number | null;
}): Promise<WarehousingSnapshot> {
  await connectToDatabase();
  const todayJalali = getTodayJalali();

  const [materialDocs, allReqDocs, projectDocs] = await Promise.all([
    WarehouseMaterialModel.find({ builderId: params.builderId })
      .sort({ name: 1, id: -1 })
      .lean<WarehouseMaterialDoc[]>(),
    ProjectMaterialRequirementModel.find({ builderId: params.builderId })
      .sort({ neededByDateJalali: 1, id: -1 })
      .lean<ProjectMaterialRequirementDoc[]>(),
    ProjectModel.find({ userId: params.builderId })
      .select({ id: 1, name: 1, status: 1 })
      .sort({ id: -1 })
      .lean<Array<{ id: number; name: string; status: string }>>(),
  ]);

  const projectNameById = new Map<number, string>();
  for (const p of projectDocs) {
    projectNameById.set(p.id, p.name);
  }

  const allReqLikes = allReqDocs.map((doc) => ({
    ...toRequirementLike(doc),
    projectName: projectNameById.get(doc.projectId) ?? doc.projectName ?? '',
  }));

  const stockMaterials: WarehouseMaterialDTO[] = materialDocs.map((doc) => {
    const avail = computeMaterialAvailability(
      { id: doc.id, totalQuantity: doc.totalQuantity },
      allReqLikes
    );
    return {
      id: doc.id,
      name: doc.name,
      category: doc.category,
      unit: doc.unit,
      totalQuantity: avail.totalQuantity,
      reservedQuantity: avail.reservedQuantity,
      availableQuantity: avail.availableQuantity,
      allocations: avail.allocations,
      location: doc.location ?? 'انبار مرکزی',
      unitEstimatedPrice: doc.unitEstimatedPrice ?? null,
      notes: doc.notes ?? '',
      source: doc.source ?? 'manual',
      updatedByName: doc.updatedByName ?? '',
      createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : '',
      updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : '',
    };
  });

  const filteredReqDocs = params.projectId
    ? allReqDocs.filter((r) => r.projectId === params.projectId)
    : allReqDocs;

  const requirements: ProjectMaterialRequirementDTO[] = filteredReqDocs.map(
    (doc) => {
      const like = {
        ...toRequirementLike(doc),
        projectName: projectNameById.get(doc.projectId) ?? doc.projectName ?? '',
      };
      const alarm = evaluateRequirementAlarm(like, todayJalali);
      return {
        ...like,
        shortageQuantity: alarm.shortageQuantity,
        alarmDateJalali: alarm.alarmDateJalali,
        createdByName: doc.createdByName ?? '',
        alarm,
        createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : '',
        updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : '',
      };
    }
  );

  // Summary across returned requirements
  let allocatedCount = 0;
  let shortageCount = 0;
  let dueAlarmsCount = 0;
  let overdueAlarmsCount = 0;
  let aiSuggestedCount = 0;

  for (const r of requirements) {
    if (r.source === 'ai') aiSuggestedCount += 1;
    if (r.status === 'cancelled' || r.status === 'consumed') continue;
    if (r.status === 'allocated') allocatedCount += 1;
    if (r.shortageQuantity > 0) shortageCount += 1;
    if (r.alarm.isAlarmDue) {
      dueAlarmsCount += 1;
      if (r.alarm.severity === 'overdue') overdueAlarmsCount += 1;
    }
  }

  return {
    stockMaterials,
    requirements,
    projects: projectDocs.map((p) => ({
      id: p.id,
      name: p.name,
      status: p.status,
    })),
    todayJalali,
    summary: {
      stockItemsCount: stockMaterials.length,
      totalRequirementsCount: requirements.filter((r) => r.status !== 'cancelled').length,
      allocatedCount,
      shortageCount,
      dueAlarmsCount,
      overdueAlarmsCount,
      aiSuggestedCount,
    },
  };
}

export async function createWarehouseMaterial(params: {
  builderId: number;
  name: string;
  category: string;
  unit: string;
  totalQuantity: number;
  location: string;
  unitEstimatedPrice: number | null;
  notes: string;
  updatedByName: string;
  source?: MaterialSource;
}): Promise<WarehouseMaterialDoc> {
  await connectToDatabase();
  const id = await getNextSequence('warehouse_material');
  const created = await WarehouseMaterialModel.create({
    id,
    builderId: params.builderId,
    name: params.name.trim(),
    category: params.category.trim() || 'سایر مصالح',
    unit: params.unit.trim() || 'عدد',
    totalQuantity: Math.max(0, roundQty(params.totalQuantity)),
    location: params.location.trim() || 'انبار مرکزی',
    unitEstimatedPrice:
      params.unitEstimatedPrice !== null &&
      Number.isFinite(params.unitEstimatedPrice) &&
      params.unitEstimatedPrice >= 0
        ? params.unitEstimatedPrice
        : null,
    notes: params.notes.trim(),
    source: params.source ?? 'manual',
    updatedByName: params.updatedByName.trim(),
  });
  return created.toObject();
}

export async function updateWarehouseMaterial(params: {
  builderId: number;
  materialId: number;
  name?: string;
  category?: string;
  unit?: string;
  totalQuantity?: number;
  location?: string;
  unitEstimatedPrice?: number | null;
  notes?: string;
  updatedByName: string;
}): Promise<{ ok: boolean; status: number; error?: string; item?: WarehouseMaterialDoc }> {
  await connectToDatabase();
  const existing = await WarehouseMaterialModel.findOne({
    id: params.materialId,
    builderId: params.builderId,
  });
  if (!existing) {
    return { ok: false, status: 404, error: 'کالای انبار یافت نشد.' };
  }

  if (params.totalQuantity !== undefined) {
    const nextTotal = Math.max(0, roundQty(params.totalQuantity));
    const allReqs = await ProjectMaterialRequirementModel.find({
      builderId: params.builderId,
      materialId: params.materialId,
    }).lean<ProjectMaterialRequirementDoc[]>();
    const avail = computeMaterialAvailability(
      { id: params.materialId, totalQuantity: existing.totalQuantity },
      allReqs.map(toRequirementLike)
    );
    if (nextTotal < avail.reservedQuantity) {
      return {
        ok: false,
        status: 409,
        error: `این مقدار کمتر از موجودی رزروشده برای پروژه‌ها (${avail.reservedQuantity} ${existing.unit}) است. ابتدا بخشی از تخصیص پروژه‌ها را آزاد کنید.`,
      };
    }
    existing.totalQuantity = nextTotal;
  }

  if (params.name !== undefined && params.name.trim()) {
    existing.name = params.name.trim();
  }
  if (params.category !== undefined) {
    existing.category = params.category.trim() || 'سایر مصالح';
  }
  if (params.unit !== undefined) {
    existing.unit = params.unit.trim() || 'عدد';
  }
  if (params.location !== undefined) {
    existing.location = params.location.trim() || 'انبار مرکزی';
  }
  if (params.unitEstimatedPrice !== undefined) {
    existing.unitEstimatedPrice =
      params.unitEstimatedPrice !== null &&
      Number.isFinite(params.unitEstimatedPrice) &&
      params.unitEstimatedPrice >= 0
        ? params.unitEstimatedPrice
        : null;
  }
  if (params.notes !== undefined) {
    existing.notes = params.notes.trim();
  }
  existing.updatedByName = params.updatedByName.trim();
  await existing.save();
  return { ok: true, status: 200, item: existing.toObject() };
}

export async function deleteWarehouseMaterial(params: {
  builderId: number;
  materialId: number;
}): Promise<{ ok: boolean; status: number; error?: string }> {
  await connectToDatabase();
  const existing = await WarehouseMaterialModel.findOne({
    id: params.materialId,
    builderId: params.builderId,
  }).lean();
  if (!existing) {
    return { ok: false, status: 404, error: 'کالای انبار یافت نشد.' };
  }

  const allReqs = await ProjectMaterialRequirementModel.find({
    builderId: params.builderId,
    materialId: params.materialId,
  }).lean<ProjectMaterialRequirementDoc[]>();
  const avail = computeMaterialAvailability(
    { id: params.materialId, totalQuantity: existing.totalQuantity },
    allReqs.map(toRequirementLike)
  );
  if (avail.reservedQuantity > 0) {
    return {
      ok: false,
      status: 409,
      error: 'این مصالح به یک یا چند پروژه تخصیص داده شده است. ابتدا رزروها را آزاد کنید سپس حذف نمایید.',
    };
  }

  await ProjectMaterialRequirementModel.updateMany(
    { builderId: params.builderId, materialId: params.materialId },
    { $set: { materialId: null } }
  );
  await WarehouseMaterialModel.deleteOne({
    id: params.materialId,
    builderId: params.builderId,
  });
  return { ok: true, status: 200 };
}

export async function createProjectMaterialRequirement(params: {
  builderId: number;
  projectId: number;
  materialId?: number | null;
  materialName: string;
  category: string;
  unit: string;
  requiredQuantity: number;
  allocatedQuantity?: number;
  processStepKey?: string | null;
  processStepTitle?: string;
  neededByDateJalali?: string;
  alarmLeadDays?: number;
  status?: MaterialRequirementStatus;
  source?: MaterialSource;
  aiSuggestionNote?: string;
  notes?: string;
  createdByName: string;
}): Promise<{ ok: boolean; status: number; error?: string; item?: ProjectMaterialRequirementDoc }> {
  await connectToDatabase();
  const project = await ProjectModel.findOne({
    id: params.projectId,
    userId: params.builderId,
  })
    .select({ id: 1, name: 1 })
    .lean<{ id: number; name: string } | null>();
  if (!project) {
    return { ok: false, status: 404, error: 'پروژه انتخاب‌شده یافت نشد.' };
  }

  const requiredQuantity = roundQty(params.requiredQuantity);
  if (!Number.isFinite(requiredQuantity) || requiredQuantity <= 0) {
    return { ok: false, status: 400, error: 'مقدار نیاز باید عددی بزرگ‌تر از صفر باشد.' };
  }

  let materialId: number | null = params.materialId ?? null;
  let allocatedQuantity = Math.max(0, roundQty(params.allocatedQuantity ?? 0));

  if (materialId !== null) {
    const stock = await WarehouseMaterialModel.findOne({
      id: materialId,
      builderId: params.builderId,
    }).lean<WarehouseMaterialDoc | null>();
    if (!stock) {
      return { ok: false, status: 404, error: 'کالای انتخاب‌شده در انبار یافت نشد.' };
    }
    if (allocatedQuantity > 0) {
      const allReqs = await ProjectMaterialRequirementModel.find({
        builderId: params.builderId,
        materialId,
      }).lean<ProjectMaterialRequirementDoc[]>();
      const check = validateAllocationAmount({
        materialTotalQuantity: stock.totalQuantity,
        materialId,
        allRequirements: allReqs.map(toRequirementLike),
        requiredQuantity,
        nextAllocatedQuantity: allocatedQuantity,
      });
      if (!check.valid) {
        return { ok: false, status: 409, error: check.error };
      }
    }
  } else {
    allocatedQuantity = 0;
  }

  const neededRaw = String(params.neededByDateJalali ?? '').trim();
  const parsedDate = parseJalaliDate(neededRaw);
  const neededByDateJalali = parsedDate.valid && parsedDate.normalized ? parsedDate.normalized : '';
  const alarmLeadDays = Number.isFinite(params.alarmLeadDays)
    ? Math.max(0, Math.min(180, Math.trunc(Number(params.alarmLeadDays))))
    : DEFAULT_ALARM_LEAD_DAYS;
  const alarmDateJalali = neededByDateJalali
    ? computeAlarmDateJalali(neededByDateJalali, alarmLeadDays)
    : '';

  const derivedStatus = deriveRequirementStatus({
    requiredQuantity,
    allocatedQuantity,
    currentStatus: params.status,
  });

  const id = await getNextSequence('project_material_requirement');
  const created = await ProjectMaterialRequirementModel.create({
    id,
    builderId: params.builderId,
    projectId: project.id,
    projectName: project.name,
    materialId,
    materialName: params.materialName.trim(),
    category: params.category.trim() || 'سایر مصالح',
    unit: params.unit.trim() || 'عدد',
    requiredQuantity,
    allocatedQuantity,
    processStepKey: params.processStepKey?.trim() || null,
    processStepTitle: (params.processStepTitle ?? '').trim(),
    neededByDateJalali,
    alarmLeadDays,
    alarmDateJalali,
    status: derivedStatus,
    source: params.source ?? 'manual',
    aiSuggestionNote: (params.aiSuggestionNote ?? '').trim(),
    lastAlarmSentDateJalali: '',
    notes: (params.notes ?? '').trim(),
    createdByName: params.createdByName.trim(),
  });

  return { ok: true, status: 201, item: created.toObject() };
}

export async function updateProjectMaterialRequirement(params: {
  builderId: number;
  requirementId: number;
  materialId?: number | null;
  materialName?: string;
  category?: string;
  unit?: string;
  requiredQuantity?: number;
  allocatedQuantity?: number;
  processStepKey?: string | null;
  processStepTitle?: string;
  neededByDateJalali?: string;
  alarmLeadDays?: number;
  status?: MaterialRequirementStatus;
  notes?: string;
}): Promise<{ ok: boolean; status: number; error?: string; item?: ProjectMaterialRequirementDoc }> {
  await connectToDatabase();
  const existing = await ProjectMaterialRequirementModel.findOne({
    id: params.requirementId,
    builderId: params.builderId,
  });
  if (!existing) {
    return { ok: false, status: 404, error: 'ردیف نیاز مصالح یافت نشد.' };
  }

  const prevStatus = existing.status;
  const nextStatusRequested = params.status ?? prevStatus;
  const nextRequired =
    params.requiredQuantity !== undefined
      ? roundQty(params.requiredQuantity)
      : existing.requiredQuantity;

  if (!Number.isFinite(nextRequired) || nextRequired <= 0) {
    return { ok: false, status: 400, error: 'مقدار نیاز باید بزرگ‌تر از صفر باشد.' };
  }

  const nextMaterialId =
    params.materialId !== undefined ? params.materialId : existing.materialId;
  let nextAllocated =
    params.allocatedQuantity !== undefined
      ? Math.max(0, roundQty(params.allocatedQuantity))
      : existing.allocatedQuantity;

  if (nextMaterialId === null) {
    nextAllocated = 0;
  }

  // If cancelling a requirement, automatically free its reserved quantity
  if (nextStatusRequested === 'cancelled') {
    nextAllocated = 0;
  }

  // Validate allocation strictly against available (non-reserved-by-other-projects) stock
  if (
    nextMaterialId !== null &&
    nextStatusRequested !== 'cancelled' &&
    nextStatusRequested !== 'consumed'
  ) {
    const stock = await WarehouseMaterialModel.findOne({
      id: nextMaterialId,
      builderId: params.builderId,
    }).lean<WarehouseMaterialDoc | null>();
    if (!stock) {
      return { ok: false, status: 404, error: 'کالای انتخاب‌شده در انبار یافت نشد.' };
    }
    if (nextAllocated > 0) {
      const allReqs = await ProjectMaterialRequirementModel.find({
        builderId: params.builderId,
        materialId: nextMaterialId,
      }).lean<ProjectMaterialRequirementDoc[]>();
      const check = validateAllocationAmount({
        materialTotalQuantity: stock.totalQuantity,
        materialId: nextMaterialId,
        allRequirements: allReqs.map(toRequirementLike),
        excludeRequirementId: existing.id,
        requiredQuantity: nextRequired,
        nextAllocatedQuantity: nextAllocated,
      });
      if (!check.valid) {
        return { ok: false, status: 409, error: check.error };
      }
    }
  }

  // Atomic deduction from central warehouse when transitioning into 'consumed'
  if (
    prevStatus !== 'consumed' &&
    nextStatusRequested === 'consumed' &&
    nextMaterialId !== null &&
    existing.allocatedQuantity > 0
  ) {
    const deductQty = Math.max(0, roundQty(existing.allocatedQuantity));
    const deducted = await WarehouseMaterialModel.findOneAndUpdate(
      {
        id: nextMaterialId,
        builderId: params.builderId,
        totalQuantity: { $gte: deductQty },
      },
      { $inc: { totalQuantity: -deductQty } },
      { new: true }
    );
    if (!deducted) {
      return {
        ok: false,
        status: 409,
        error: 'موجودی انبار برای ثبت مصرف کافی نیست.',
      };
    }
  }

  existing.materialId = nextMaterialId;
  if (params.materialName !== undefined && params.materialName.trim()) {
    existing.materialName = params.materialName.trim();
  }
  if (params.category !== undefined) {
    existing.category = params.category.trim() || 'سایر مصالح';
  }
  if (params.unit !== undefined) {
    existing.unit = params.unit.trim() || 'عدد';
  }
  existing.requiredQuantity = nextRequired;
  existing.allocatedQuantity = nextAllocated;
  if (params.processStepKey !== undefined) {
    existing.processStepKey = params.processStepKey?.trim() || null;
  }
  if (params.processStepTitle !== undefined) {
    existing.processStepTitle = params.processStepTitle.trim();
  }
  if (params.neededByDateJalali !== undefined) {
    const raw = params.neededByDateJalali.trim();
    const parsed = parseJalaliDate(raw);
    existing.neededByDateJalali = parsed.valid && parsed.normalized ? parsed.normalized : '';
  }
  if (params.alarmLeadDays !== undefined) {
    existing.alarmLeadDays = Math.max(
      0,
      Math.min(180, Math.trunc(Number(params.alarmLeadDays) || 0))
    );
  }
  existing.alarmDateJalali = existing.neededByDateJalali
    ? computeAlarmDateJalali(existing.neededByDateJalali, existing.alarmLeadDays)
    : '';
  if (params.notes !== undefined) {
    existing.notes = params.notes.trim();
  }

  existing.status = deriveRequirementStatus({
    requiredQuantity: existing.requiredQuantity,
    allocatedQuantity: existing.allocatedQuantity,
    currentStatus: nextStatusRequested,
  });

  await existing.save();
  return { ok: true, status: 200, item: existing.toObject() };
}

export async function deleteProjectMaterialRequirement(params: {
  builderId: number;
  requirementId: number;
}): Promise<{ ok: boolean; status: number; error?: string }> {
  await connectToDatabase();
  const res = await ProjectMaterialRequirementModel.deleteOne({
    id: params.requirementId,
    builderId: params.builderId,
  });
  if (!res.deletedCount) {
    return { ok: false, status: 404, error: 'ردیف نیاز مصالح یافت نشد.' };
  }
  return { ok: true, status: 200 };
}
