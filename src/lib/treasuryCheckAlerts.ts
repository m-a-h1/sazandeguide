import { connectToDatabase } from './mongodb';
import {
  deliverAssistantInboxItem,
} from './executiveAssistantEngine';
import { updateTreasuryCheck } from '../db/treasuryRepo';
import { AssistantInboxMessageModel } from '../models/AssistantInboxMessage';
import { BankAccountModel } from '../models/BankAccount';
import { ProjectShareOrderModel } from '../models/ProjectShareOrder';
import { TeamRoleModel } from '../models/TeamRole';
import { TeamUserModel } from '../models/TeamUser';
import { TreasuryCheckModel } from '../models/TreasuryCheck';
import type { AppSection, TreasuryCheck } from '../types/app';
import { getTodayJalali, toPersianDigits } from '../utils/jalali';
import { computeOrderPaymentSummaryFromSteps } from '../utils/projectSales';
import { isActorAdminOrAccountant, resolveEffectiveSections } from '../utils/rbac';
import {
  computeCheckAlarmStatus,
  getCheckDirectionLabel,
  resolveCheckAlarmDaysBefore,
} from '../utils/treasury';

export interface CheckAlertRecipient {
  actorType: 'builder_admin' | 'team_user';
  actorId: number;
}

const lastCheckAlarmSyncByBuilder = new Map<number, number>();
const MIN_SYNC_INTERVAL_MS = 60_000;

export async function listCheckConfirmationRecipients(
  builderId: number
): Promise<CheckAlertRecipient[]> {
  await connectToDatabase();
  const recipients: CheckAlertRecipient[] = [
    { actorType: 'builder_admin', actorId: builderId },
  ];

  const [teamUsers, teamRoles] = await Promise.all([
    TeamUserModel.find({ builderId, isActive: true }).lean(),
    TeamRoleModel.find({ builderId }).lean(),
  ]);

  const roleMap = new Map(teamRoles.map((r) => [r.id, r]));

  for (const user of teamUsers) {
    const role = user.roleId ? roleMap.get(user.roleId) ?? null : null;
    const effectiveSections: AppSection[] = resolveEffectiveSections({
      isWorkspaceAdmin: false,
      useRolePermissions: user.useRolePermissions,
      roleSections: role?.allowedSections ?? null,
      customSections: user.customSections ?? [],
    });

    if (
      isActorAdminOrAccountant({
        actorType: 'team_user',
        isWorkspaceAdmin: false,
        allowedSections: effectiveSections,
        roleName: role?.name || user.roleName || '',
      })
    ) {
      recipients.push({ actorType: 'team_user', actorId: user.id });
    }
  }

  return recipients;
}

export async function syncLinkedSaleStepCheckStatus(params: {
  builderId: number;
  check: Pick<
    TreasuryCheck,
    'id' | 'status' | 'linkedOrderId' | 'linkedStepId' | 'settlementDateJalali' | 'amount'
  >;
}): Promise<void> {
  const { linkedOrderId, linkedStepId } = params.check;
  if (!linkedOrderId || !linkedStepId) return;

  await connectToDatabase();
  const order = await ProjectShareOrderModel.findOne({
    builderId: params.builderId,
    id: linkedOrderId,
  }).lean();

  if (!order || order.status === 'canceled') return;
  const steps = Array.isArray(order.paymentSteps) ? order.paymentSteps : [];
  let changed = false;

  const nextSteps = steps.map((step) => {
    if (step.id !== linkedStepId && step.linkedCheckId !== params.check.id) {
      return step;
    }
    const shouldBePaid = params.check.status === 'cleared';
    const nextStatus = shouldBePaid ? ('paid' as const) : ('pending' as const);
    const nextPaidDate = shouldBePaid
      ? params.check.settlementDateJalali || step.paidDateJalali || getTodayJalali()
      : '';
    const nextPaidAmount = shouldBePaid ? step.amount || params.check.amount : 0;

    if (
      step.status !== nextStatus ||
      step.paidDateJalali !== nextPaidDate ||
      step.paidAmount !== nextPaidAmount ||
      step.linkedCheckId !== params.check.id
    ) {
      changed = true;
      return {
        ...step,
        status: nextStatus,
        paidDateJalali: nextPaidDate,
        paidAmount: nextPaidAmount,
        linkedCheckId: params.check.id,
      };
    }
    return step;
  });

  if (!changed) return;

  const summary = computeOrderPaymentSummaryFromSteps(nextSteps, order.totalAmount);
  await ProjectShareOrderModel.updateOne(
    { builderId: params.builderId, id: linkedOrderId },
    {
      $set: {
        paymentSteps: nextSteps,
        paidAmount: summary.paidAmount,
        paymentStatus: summary.paymentStatus,
      },
    }
  );
}

export async function closeCheckConfirmationMessagesForAll(params: {
  builderId: number;
  checkId: number;
  approvalStatus: 'approved' | 'rejected';
  resolutionStatus: 'answered' | 'dismissed' | 'auto_closed';
  note: string;
  actorName: string;
}): Promise<void> {
  await connectToDatabase();
  const dedupeKey = `treasury_check_confirm:${params.checkId}`;
  await AssistantInboxMessageModel.updateMany(
    {
      builderId: params.builderId,
      dedupeKey,
      approvalStatus: 'pending',
    },
    {
      $set: {
        approvalStatus: params.approvalStatus,
        resolutionStatus: params.resolutionStatus,
        resolutionNote: params.note,
        resolvedAt: new Date(),
        resolvedByName: params.actorName,
        resolvedBySource: 'approval',
        isRead: true,
        readAt: new Date(),
      },
    }
  );
}

export async function syncTreasuryCheckAlarmsForBuilder(
  builderId: number,
  options?: { force?: boolean; todayJalali?: string }
): Promise<{ confirmationsSent: number; remindersSent: number }> {
  const nowMs = Date.now();
  if (!options?.force) {
    const last = lastCheckAlarmSyncByBuilder.get(builderId) ?? 0;
    if (nowMs - last < MIN_SYNC_INTERVAL_MS) {
      return { confirmationsSent: 0, remindersSent: 0 };
    }
  }
  lastCheckAlarmSyncByBuilder.set(builderId, nowMs);

  await connectToDatabase();
  const today = options?.todayJalali?.trim() || getTodayJalali();
  const pendingChecks = await TreasuryCheckModel.find({
    userId: builderId,
    status: 'pending',
  }).lean();

  if (pendingChecks.length === 0) {
    return { confirmationsSent: 0, remindersSent: 0 };
  }

  const recipients = await listCheckConfirmationRecipients(builderId);
  let confirmationsSent = 0;
  let remindersSent = 0;

  for (const chk of pendingChecks) {
    const alarm = computeCheckAlarmStatus(
      {
        direction: chk.direction,
        status: chk.status,
        dueDateJalali: chk.dueDateJalali,
        alarmDaysBefore: resolveCheckAlarmDaysBefore(
          chk.direction,
          chk.alarmDaysBefore
        ),
      },
      today
    );

    if (!alarm.isAlarm) continue;

    const dirLabel = getCheckDirectionLabel(chk.direction);
    const amountFa = toPersianDigits(Math.round(chk.amount).toLocaleString('en-US'));
    const directionEffectText =
      chk.direction === 'received'
        ? 'به موجودی کل خزانه اضافه شود'
        : 'از موجودی کل خزانه کسر شود';

    if (alarm.needsConfirmation) {
      const title = `تأیید وصول چک ${dirLabel} #${chk.checkNumber}`;
      const body = [
        `سررسید چک ${dirLabel} شماره #${chk.checkNumber} (${chk.partyName}) به مبلغ ${amountFa} ${alarm.state === 'overdue' ? 'گذشته است' : 'امروز فرا رسیده است'}.`,
        `آیا این چک پاس شده تا مبلغ آن ${directionEffectText}؟`,
      ].join('\n');

      for (const recipient of recipients) {
        const res = await deliverAssistantInboxItem({
          builderId,
          recipientActorType: recipient.actorType,
          recipientActorId: recipient.actorId,
          projectId: chk.projectId ?? null,
          projectName: chk.projectName || 'خزانه‌داری و جریان نقد',
          kind: 'approval_request',
          title,
          body,
          basisSummary: `سررسید: ${toPersianDigits(chk.dueDateJalali)}`,
          dueDateJalali: chk.dueDateJalali,
          dedupeKey: `treasury_check_confirm:${chk.id}`,
          approvalStatus: 'pending',
          approvalPayload: {
            actionType: 'treasury_check_clear',
            checkId: chk.id,
            checkNumber: chk.checkNumber,
            direction: chk.direction,
            amount: chk.amount,
            partyName: chk.partyName,
            bankAccountId: chk.bankAccountId ?? null,
            dueDateJalali: chk.dueDateJalali,
          },
        });
        if (res.created) confirmationsSent += 1;
      }
    } else if (chk.direction === 'issued' && alarm.state === 'alarm') {
      const title = `هشدار نزدیک‌شدن سررسید چک خروجی #${chk.checkNumber}`;
      const body = `تا سررسید چک صادره #${chk.checkNumber} (${chk.partyName}) به مبلغ ${amountFa} در تاریخ ${toPersianDigits(chk.dueDateJalali)}، ${toPersianDigits(alarm.daysRemaining ?? 0)} روز باقی مانده است.`;

      for (const recipient of recipients) {
        const res = await deliverAssistantInboxItem({
          builderId,
          recipientActorType: recipient.actorType,
          recipientActorId: recipient.actorId,
          projectId: chk.projectId ?? null,
          projectName: chk.projectName || 'خزانه‌داری و جریان نقد',
          kind: 'reminder',
          title,
          body,
          basisSummary: `یادآوری ${toPersianDigits(alarm.alarmDaysBefore)} روز قبل از سررسید`,
          dueDateJalali: chk.dueDateJalali,
          dedupeKey: `treasury_check_alarm:${chk.id}:${chk.dueDateJalali}`,
        });
        if (res.created) remindersSent += 1;
      }
    }
  }

  return { confirmationsSent, remindersSent };
}

export async function applyTreasuryCheckClearDecision(params: {
  builderId: number;
  checkId: number;
  decision: 'approved' | 'rejected';
  actorName: string;
  evidenceNote?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  check?: TreasuryCheck;
  cashBalance?: number;
}> {
  await connectToDatabase();
  const existing = await TreasuryCheckModel.findOne({
    id: params.checkId,
    userId: params.builderId,
  }).lean();

  if (!existing) {
    await closeCheckConfirmationMessagesForAll({
      builderId: params.builderId,
      checkId: params.checkId,
      approvalStatus: params.decision,
      resolutionStatus: 'auto_closed',
      note: 'چک مرتبط یافت نشد یا حذف شده است.',
      actorName: params.actorName,
    });
    return { ok: false, error: 'چک مرتبط یافت نشد.' };
  }

  if (params.decision === 'rejected') {
    await closeCheckConfirmationMessagesForAll({
      builderId: params.builderId,
      checkId: existing.id,
      approvalStatus: 'rejected',
      resolutionStatus: 'dismissed',
      note: params.evidenceNote || 'تأیید وصول چک رد شد و تغییری در موجودی اعمال نگردید.',
      actorName: params.actorName,
    });
    return { ok: true };
  }

  // Already cleared — close remaining messages cleanly without double-counting balance
  if (existing.status === 'cleared') {
    await closeCheckConfirmationMessagesForAll({
      builderId: params.builderId,
      checkId: existing.id,
      approvalStatus: 'approved',
      resolutionStatus: 'answered',
      note: 'این چک قبلاً پاس شده و در موجودی اعمال شده است.',
      actorName: params.actorName,
    });
    return { ok: true };
  }

  let resolvedBankAccountId = existing.bankAccountId ?? null;
  let resolvedBankAccountName = existing.bankAccountName ?? '';
  if (!resolvedBankAccountId) {
    const defaultAcc = await BankAccountModel.findOne({ userId: params.builderId })
      .sort({ id: 1 })
      .lean();
    if (defaultAcc) {
      resolvedBankAccountId = defaultAcc.id;
      resolvedBankAccountName = defaultAcc.title || defaultAcc.bankName || '';
    }
  }

  const today = getTodayJalali();
  const result = await updateTreasuryCheck(params.builderId, existing.id, {
    direction: existing.direction,
    checkNumber: existing.checkNumber,
    sayadId: existing.sayadId ?? '',
    bankName: existing.bankName ?? '',
    branch: existing.branch ?? '',
    bankAccountId: resolvedBankAccountId,
    bankAccountName: resolvedBankAccountName,
    amount: existing.amount,
    issueDateJalali: existing.issueDateJalali,
    dueDateJalali: existing.dueDateJalali,
    settlementDateJalali: today,
    partyId: existing.partyId ?? null,
    partyName: existing.partyName,
    projectId: existing.projectId ?? null,
    categoryName: existing.categoryName ?? '',
    status: 'cleared',
    transferredTo: existing.transferredTo ?? '',
    description: existing.description ?? '',
    alarmDaysBefore: resolveCheckAlarmDaysBefore(
      existing.direction,
      existing.alarmDaysBefore
    ),
    linkedOrderId: existing.linkedOrderId ?? null,
    linkedStepId: existing.linkedStepId ?? null,
    sourceType:
      existing.sourceType === 'project_sale_step'
        ? 'project_sale_step'
        : 'manual',
  }, { actorName: params.actorName });

  await syncLinkedSaleStepCheckStatus({
    builderId: params.builderId,
    check: result.check,
  });

  await closeCheckConfirmationMessagesForAll({
    builderId: params.builderId,
    checkId: existing.id,
    approvalStatus: 'approved',
    resolutionStatus: 'answered',
    note:
      params.evidenceNote ||
      `تأیید‌شده توسط ${params.actorName} — چک پاس شده و در موجودی کل خزانه اعمال شد.`,
    actorName: params.actorName,
  });

  return {
    ok: true,
    check: result.check,
    cashBalance: result.cashBalance,
  };
}
