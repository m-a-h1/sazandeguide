export type InboxResolutionStatus =
  | 'open'
  | 'answered'
  | 'dismissed'
  | 'auto_closed';

export type InboxResolutionSource =
  | ''
  | 'inline_reply'
  | 'inline_cancel'
  | 'chat_message'
  | 'workflow_update'
  | 'approval';

export interface InboxResolutionCandidate {
  id: number;
  projectId: number | null;
  kind: string;
  title: string;
  body: string;
  basisSummary?: string;
  dedupeKey?: string;
  activityKey?: string;
  approvalStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  resolutionStatus?: InboxResolutionStatus | string | null;
}

export interface AutoCloseEvent {
  source: 'workflow_update' | 'chat_message' | 'approval';
  projectId: number | null;
  activityKey?: string | null;
  updatedFields?: string[];
  linkedReportId?: number | null;
  messageText?: string;
  includeUnlinkedQuestions?: boolean;
  excludeMessageId?: number | null;
}

const RESPONSE_AWAITING_KINDS = new Set([
  'question',
  'conflict',
  'reminder',
  'stale_status',
]);

const GENERIC_PERSIAN_TOKENS = new Set([
  'پروژه',
  'گزارش',
  'نیاز',
  'پاسخ',
  'تکمیل',
  'اطلاعات',
  'وضعیت',
  'بررسی',
  'شماره',
  'مرحله',
  'فعالیت',
  'تاریخ',
  'زمان',
  'یادآوری',
  'تعارض',
  'ثبت',
  'مشخص',
  'کردن',
  'لطفاً',
  'لطفا',
  'برای',
  'است',
  'شد',
  'شود',
  'دارد',
  'ندارد',
  'این',
  'آن',
  'که',
  'را',
  'به',
  'از',
  'در',
  'با',
  'روی',
  'هم',
  'یا',
  'و',
  'کارگاه',
  'نقشه',
  'ساخت',
]);

export function normalizeResolutionStatus(
  status?: string | null
): InboxResolutionStatus {
  if (
    status === 'answered' ||
    status === 'dismissed' ||
    status === 'auto_closed'
  ) {
    return status;
  }
  return 'open';
}

export function getResolutionLabelFa(status?: string | null): string {
  const norm = normalizeResolutionStatus(status);
  switch (norm) {
    case 'answered':
      return 'پاسخ داده شد';
    case 'dismissed':
      return 'لغو / رد شد';
    case 'auto_closed':
      return 'به‌صورت خودکار بسته شد';
    default:
      return '';
  }
}

export function isMessageAwaitingResponse(
  msg: Pick<InboxResolutionCandidate, 'kind' | 'resolutionStatus' | 'approvalStatus'>
): boolean {
  if (normalizeResolutionStatus(msg.resolutionStatus) !== 'open') return false;
  // Approval requests have their own dedicated Approve/Reject workflow
  if (msg.kind === 'approval_request') return false;
  return RESPONSE_AWAITING_KINDS.has(msg.kind);
}

function normalizeFaText(raw: string): string {
  return raw
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/[«»"'`.,;:!?()[\]{}<>،؛؟\-_/\\|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractDistinctiveTokens(raw: string): string[] {
  const norm = normalizeFaText(raw);
  if (!norm) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of norm.split(' ')) {
    if (token.length < 3) continue;
    if (/^\d+$/.test(token)) continue;
    if (GENERIC_PERSIAN_TOKENS.has(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

function matchesContextField(
  msg: InboxResolutionCandidate,
  updatedFields: string[]
): boolean {
  const haystack = normalizeFaText(
    [msg.title, msg.body, msg.basisSummary ?? '', msg.dedupeKey ?? ''].join(' ')
  );
  if (updatedFields.includes('excavationContractorReservedDateJalali')) {
    if (haystack.includes('رزرو') || haystack.includes('پیمانکار')) {
      return true;
    }
  }
  if (updatedFields.includes('excavationContractorName')) {
    if (haystack.includes('پیمانکار')) return true;
  }
  if (updatedFields.includes('accessConstraintNotes')) {
    if (haystack.includes('دسترسی') || haystack.includes('محدودیت')) {
      return true;
    }
  }
  return false;
}

function isUnlinkedReportQuestion(msg: InboxResolutionCandidate): boolean {
  if (msg.kind !== 'question') return false;
  if (msg.projectId !== null) return false;
  const dedupe = (msg.dedupeKey ?? '').toLowerCase();
  const title = normalizeFaText(msg.title);
  return (
    dedupe.includes('missing_project') ||
    dedupe.includes('report_clarify') ||
    (title.includes('پروژه') && title.includes('گزارش'))
  );
}

export function findAutoClosableInboxMessageIds(
  messages: InboxResolutionCandidate[],
  event: AutoCloseEvent
): number[] {
  const ids: number[] = [];
  const actKey = (event.activityKey ?? '').trim();
  const updatedFields = event.updatedFields ?? [];
  const msgNorm = normalizeFaText(event.messageText ?? '');
  const msgTokens = new Set(extractDistinctiveTokens(event.messageText ?? ''));

  for (const msg of messages) {
    if (event.excludeMessageId && msg.id === event.excludeMessageId) continue;
    if (!isMessageAwaitingResponse(msg)) continue;

    // 1. Exact project + activity match across workflow update, chat progress update, or approval
    if (
      event.projectId !== null &&
      actKey &&
      msg.projectId === event.projectId &&
      (msg.activityKey ?? '').trim() === actKey
    ) {
      ids.push(msg.id);
      continue;
    }

    // 2. Context update (contractor reservation / access notes) on the same project
    if (
      event.source === 'workflow_update' &&
      event.projectId !== null &&
      updatedFields.length > 0 &&
      msg.projectId === event.projectId &&
      (msg.kind === 'question' || msg.kind === 'conflict') &&
      matchesContextField(msg, updatedFields)
    ) {
      ids.push(msg.id);
      continue;
    }

    // 3. Chat message providing missing info / linking an unlinked report
    if (event.source === 'chat_message') {
      if (event.includeUnlinkedQuestions && isUnlinkedReportQuestion(msg)) {
        if (!event.linkedReportId) {
          ids.push(msg.id);
          continue;
        }
        const reportTag = `report_${event.linkedReportId}`;
        const reportNumberText = String(event.linkedReportId);
        const dedupe = (msg.dedupeKey ?? '').toLowerCase();
        const basis = msg.basisSummary ?? '';
        if (
          dedupe.includes(reportTag) ||
          dedupe.includes(`:${event.linkedReportId}`) ||
          basis.includes(reportNumberText) ||
          dedupe.includes('missing_project')
        ) {
          ids.push(msg.id);
          continue;
        }
      }

      // Tight topic match ONLY on open 'question' items for the same project
      // (requires either matching report id mention or >= 2 distinctive tokens)
      if (
        event.projectId !== null &&
        msg.projectId === event.projectId &&
        msg.kind === 'question' &&
        msgNorm.length >= 2
      ) {
        if (
          event.linkedReportId &&
          ((msg.dedupeKey ?? '').includes(`report_${event.linkedReportId}`) ||
            (msg.basisSummary ?? '').includes(String(event.linkedReportId)))
        ) {
          ids.push(msg.id);
          continue;
        }

        const qTokens = extractDistinctiveTokens(msg.title);
        let overlap = 0;
        for (const qt of qTokens) {
          if (msgTokens.has(qt)) overlap += 1;
        }
        const threshold = qTokens.length === 1 ? 1 : 2;
        if (qTokens.length > 0 && overlap >= threshold) {
          ids.push(msg.id);
          continue;
        }
      }
    }
  }

  return ids;
}
