import { createProjectMaterialRequirement } from '../db/warehousingRepo';
import { getProjectWorkflow } from '../db/executiveAssistantRepo';
import { ProjectModel } from '../models/Project';
import {
  ProjectMaterialRequirementModel,
  type ProjectMaterialRequirementDoc,
} from '../models/ProjectMaterialRequirement';
import { TeamRoleModel } from '../models/TeamRole';
import { TeamUserModel } from '../models/TeamUser';
import {
  WarehouseMaterialModel,
  type WarehouseMaterialDoc,
} from '../models/WarehouseMaterial';
import { getTodayJalali, toPersianDigits } from '../utils/jalali';
import { resolveEffectiveSections } from '../utils/rbac';
import {
  buildDeterministicMaterialSuggestions,
  evaluateRequirementAlarm,
  sanitizeAiMaterialSuggestions,
  type SuggestedMaterialPlan,
} from '../utils/warehousing';
import { getActiveAiClient } from './aiClient';
import { deliverAssistantInboxItem } from './executiveAssistantEngine';
import { connectToDatabase } from './mongodb';

const lastAutoWarehouseSyncByBuilder = new Map<number, string>();
const activeWarehouseLocks = new Set<number>();

async function getWarehousingRecipients(builderId: number): Promise<
  Array<{ actorType: 'builder_admin' | 'team_user'; actorId: number }>
> {
  const recipients: Array<{ actorType: 'builder_admin' | 'team_user'; actorId: number }> = [
    { actorType: 'builder_admin', actorId: builderId },
  ];

  const [users, roles] = await Promise.all([
    TeamUserModel.find({ builderId, isActive: true }).lean(),
    TeamRoleModel.find({ builderId }).lean(),
  ]);
  const roleSectionsById = new Map(roles.map((r) => [r.id, r.allowedSections]));

  for (const user of users) {
    const sections = resolveEffectiveSections({
      isWorkspaceAdmin: false,
      useRolePermissions: user.useRolePermissions,
      roleSections: user.roleId ? roleSectionsById.get(user.roleId) ?? null : null,
      customSections: user.customSections,
    });
    if (sections.includes('warehousing')) {
      recipients.push({ actorType: 'team_user', actorId: user.id });
    }
  }
  return recipients;
}

async function generateAiMaterialSuggestions(params: {
  projectName: string;
  areaSqm: number | null;
  activities: Array<{
    key: string;
    title: string;
    phaseLabel?: string;
    status: string;
    plannedStartDateJalali: string;
    reverted?: boolean;
  }>;
  existingRequirements: ProjectMaterialRequirementDoc[];
  stockMaterials: WarehouseMaterialDoc[];
  todayJalali: string;
}): Promise<SuggestedMaterialPlan[] | null> {
  try {
    const activeAi = await getActiveAiClient('executiveAssistant');
    if (!activeAi) return null;

    const upcoming = params.activities
      .filter((a) => !a.reverted && a.status !== 'completed' && a.status !== 'skipped')
      .slice(0, 12)
      .map((a) => ({
        key: a.key,
        title: a.title,
        phase: a.phaseLabel ?? '',
        status: a.status,
        plannedStart: a.plannedStartDateJalali,
      }));
    if (upcoming.length === 0) return null;

    const existingList = params.existingRequirements
      .filter((r) => r.status !== 'cancelled')
      .slice(0, 30)
      .map((r) => `${r.materialName} (step: ${r.processStepKey ?? ''})`);

    const prompt = [
      `شما مهندس تدارکات و انبارداری ساختمان هستید. امروز ${params.todayJalali} شمسی است.`,
      `پروژه: «${params.projectName}»، زیربنا: ${params.areaSqm ?? 'نامشخص'} مترمربع.`,
      `مراحل پیش‌رو:\n${JSON.stringify(upcoming)}`,
      `مصالح ثبت‌شده فعلی (تکراری پیشنهاد نده):\n${JSON.stringify(existingList)}`,
      `فقط حداکثر ۶ قلم مصالح ضروری و غیرتکراری برای نزدیک‌ترین مراحل پیش‌رو پیشنهاد بده.`,
      `پاسخ را فقط به‌صورت یک آرایه JSON معتبر بدون متن اضافی با فیلدهای زیر برگردان:`,
      `[{"materialName":"نام","category":"دسته","unit":"واحد","requiredQuantity":10,"processStepKey":"key","neededByDateJalali":"YYYY/MM/DD","alarmLeadDays":5,"reason":"دلیل کوتاه"}]`,
    ].join('\n');

    const interaction = await activeAi.client.interactions.create({
      model: activeAi.model,
      store: false,
      input: prompt,
    });
    const text =
      typeof interaction.output_text === 'string'
        ? interaction.output_text.trim()
        : '';
    if (!text) return null;

    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    const sanitized = sanitizeAiMaterialSuggestions({
      rawItems: parsed,
      activities: params.activities as never,
      existingRequirements: params.existingRequirements.map((r) => ({
        materialName: r.materialName,
        processStepKey: r.processStepKey,
        status: r.status,
      })),
      stockMaterials: params.stockMaterials.map((s) => ({ id: s.id, name: s.name })),
      todayJalali: params.todayJalali,
      maxNewItems: 6,
    });
    return sanitized.length > 0 ? sanitized : null;
  } catch {
    return null;
  }
}

export async function syncPeriodicWarehouseMaterialsAndAlarms(params: {
  builderId: number;
  projectId?: number | null;
  trigger: 'auto' | 'manual';
  useAiModel?: boolean;
}): Promise<{
  projectsChecked: number;
  insertedCount: number;
  alarmsSentCount: number;
  usedAiModel: boolean;
}> {
  await connectToDatabase();
  const todayJalali = getTodayJalali();

  const projectQuery: Record<string, unknown> = {
    userId: params.builderId,
    status: 'در حال ساخت',
  };
  if (params.projectId) {
    projectQuery.id = params.projectId;
  }

  const [projects, stockMaterials, allExistingReqs] = await Promise.all([
    ProjectModel.find(projectQuery)
      .select({ id: 1, name: 1, areaSqm: 1 })
      .lean<Array<{ id: number; name: string; areaSqm: number | null }>>(),
    WarehouseMaterialModel.find({ builderId: params.builderId }).lean<
      WarehouseMaterialDoc[]
    >(),
    ProjectMaterialRequirementModel.find({ builderId: params.builderId }).lean<
      ProjectMaterialRequirementDoc[]
    >(),
  ]);

  let insertedCount = 0;
  let usedAiModel = false;

  for (const project of projects) {
    const wf = await getProjectWorkflow(params.builderId, project.id);
    if (!wf || !Array.isArray(wf.activities) || wf.activities.length === 0) {
      continue;
    }
    const projectReqs = allExistingReqs.filter((r) => r.projectId === project.id);

    let suggestions: SuggestedMaterialPlan[] | null = null;
    if (params.useAiModel !== false && params.trigger === 'manual') {
      suggestions = await generateAiMaterialSuggestions({
        projectName: project.name,
        areaSqm: project.areaSqm ?? null,
        activities: wf.activities,
        existingRequirements: projectReqs,
        stockMaterials,
        todayJalali,
      });
      if (suggestions && suggestions.length > 0) {
        usedAiModel = true;
      }
    }

    if (!suggestions || suggestions.length === 0) {
      suggestions = buildDeterministicMaterialSuggestions({
        areaSqm: project.areaSqm ?? null,
        activities: wf.activities,
        existingRequirements: projectReqs.map((r) => ({
          materialName: r.materialName,
          processStepKey: r.processStepKey,
          status: r.status,
        })),
        stockMaterials: stockMaterials.map((s) => ({ id: s.id, name: s.name })),
        todayJalali,
        maxNewItems: params.trigger === 'manual' ? 6 : 4,
      });
    }

    for (const plan of suggestions) {
      const res = await createProjectMaterialRequirement({
        builderId: params.builderId,
        projectId: project.id,
        materialId: plan.matchedMaterialId,
        materialName: plan.materialName,
        category: plan.category,
        unit: plan.unit,
        requiredQuantity: plan.requiredQuantity,
        allocatedQuantity: 0,
        processStepKey: plan.processStepKey,
        processStepTitle: plan.processStepTitle,
        neededByDateJalali: plan.neededByDateJalali,
        alarmLeadDays: plan.alarmLeadDays,
        source: 'ai',
        aiSuggestionNote: plan.aiSuggestionNote,
        createdByName: 'دستیار هوشمند انبارداری',
      });
      if (res.ok) {
        insertedCount += 1;
      }
    }
  }

  // Evaluate ALL short / non-existing requirements whose alarm time has arrived
  const updatedReqs = await ProjectMaterialRequirementModel.find({
    builderId: params.builderId,
    ...(params.projectId ? { projectId: params.projectId } : {}),
    status: { $in: ['needed', 'partially_allocated'] },
  }).lean<ProjectMaterialRequirementDoc[]>();

  const dueReqs = updatedReqs.filter((req) => {
    if (req.lastAlarmSentDateJalali === todayJalali && params.trigger === 'auto') {
      return false;
    }
    const alarm = evaluateRequirementAlarm(req, todayJalali);
    return alarm.isAlarmDue;
  });

  let alarmsSentCount = 0;
  if (dueReqs.length > 0) {
    const recipients = await getWarehousingRecipients(params.builderId);

    for (const req of dueReqs) {
      const alarm = evaluateRequirementAlarm(req, todayJalali);
      const severityLabel =
        alarm.severity === 'overdue'
          ? 'فوری (عقب‌افتاده)'
          : alarm.severity === 'urgent'
            ? 'بسیار نزدیک'
            : 'هشدار تأمین';

      const stepInfo = req.processStepTitle
        ? ` — مرحله: «${req.processStepTitle}»`
        : '';
      const title = `${severityLabel}: کمبود ${req.materialName} (${req.projectName})`;
      const body = `${alarm.headline}. مقدار کسری/تأمین‌نشده: ${toPersianDigits(
        alarm.shortageQuantity
      )} ${req.unit}${stepInfo}. موعد نیاز: ${req.neededByDateJalali || 'نامشخص'}.`;

      let createdForAny = false;
      for (const rcp of recipients) {
        const res = await deliverAssistantInboxItem({
          builderId: params.builderId,
          recipientActorType: rcp.actorType,
          recipientActorId: rcp.actorId,
          projectId: req.projectId,
          projectName: req.projectName,
          kind: 'reminder',
          title,
          body,
          basisSummary: `هشدار انبارداری (یادآوری ${toPersianDigits(
            req.alarmLeadDays
          )} روز قبل از موعد نیاز)`,
          dueDateJalali: req.neededByDateJalali || todayJalali,
          dedupeKey: `warehouse_alarm:${req.id}:${todayJalali}`,
          activityKey: req.processStepKey ?? '',
          tab: 'inbox',
        });
        if (res.created) createdForAny = true;
      }

      if (createdForAny) {
        alarmsSentCount += 1;
        await ProjectMaterialRequirementModel.updateOne(
          { id: req.id, builderId: params.builderId },
          { $set: { lastAlarmSentDateJalali: todayJalali } }
        );
      }
    }
  }

  return {
    projectsChecked: projects.length,
    insertedCount,
    alarmsSentCount,
    usedAiModel,
  };
}

export async function ensurePeriodicWarehouseSyncOncePerDay(
  builderId: number
): Promise<void> {
  const today = getTodayJalali();
  if (lastAutoWarehouseSyncByBuilder.get(builderId) === today) return;
  if (activeWarehouseLocks.has(builderId)) return;

  activeWarehouseLocks.add(builderId);
  try {
    await syncPeriodicWarehouseMaterialsAndAlarms({
      builderId,
      trigger: 'auto',
      useAiModel: false,
    });
    lastAutoWarehouseSyncByBuilder.set(builderId, today);
  } catch {
    // Non-blocking background periodic check
  } finally {
    activeWarehouseLocks.delete(builderId);
  }
}
