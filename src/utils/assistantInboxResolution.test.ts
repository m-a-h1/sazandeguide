import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  findAutoClosableInboxMessageIds,
  getResolutionLabelFa,
  isMessageAwaitingResponse,
  normalizeResolutionStatus,
  type InboxResolutionCandidate,
} from './assistantInboxResolution';

describe('assistantInboxResolution', () => {
  it('identifies open messages awaiting response while excluding approvals and informational items', () => {
    assert.equal(
      isMessageAwaitingResponse({ kind: 'question', resolutionStatus: undefined }),
      true
    );
    assert.equal(
      isMessageAwaitingResponse({ kind: 'conflict', resolutionStatus: 'open' }),
      true
    );
    assert.equal(
      isMessageAwaitingResponse({ kind: 'reminder', resolutionStatus: 'open' }),
      true
    );
    assert.equal(
      isMessageAwaitingResponse({ kind: 'question', resolutionStatus: 'answered' }),
      false
    );
    assert.equal(
      isMessageAwaitingResponse({ kind: 'question', resolutionStatus: 'dismissed' }),
      false
    );
    assert.equal(
      isMessageAwaitingResponse({
        kind: 'approval_request',
        resolutionStatus: 'open',
        approvalStatus: 'pending',
      }),
      false
    );
    assert.equal(
      isMessageAwaitingResponse({
        kind: 'activity_added',
        resolutionStatus: 'open',
      }),
      false
    );
    assert.equal(
      isMessageAwaitingResponse({ kind: 'daily_brief', resolutionStatus: 'open' }),
      false
    );
  });

  it('normalizes legacy missing status to open and returns Persian labels', () => {
    assert.equal(normalizeResolutionStatus(null), 'open');
    assert.equal(normalizeResolutionStatus(undefined), 'open');
    assert.equal(normalizeResolutionStatus('answered'), 'answered');
    assert.equal(getResolutionLabelFa('answered'), 'پاسخ داده شد');
    assert.equal(getResolutionLabelFa('dismissed'), 'لغو / رد شد');
    assert.equal(getResolutionLabelFa('auto_closed'), 'به‌صورت خودکار بسته شد');
    assert.equal(getResolutionLabelFa('open'), '');
  });

  it('auto-closes exact project + activity matches on workflow update without touching other steps or approvals', () => {
    const messages: InboxResolutionCandidate[] = [
      {
        id: 1,
        projectId: 10,
        kind: 'question',
        title: 'وضعیت فونداسیون چیست؟',
        body: 'گزارش جدیدی ثبت نشده.',
        activityKey: 'foundation',
        resolutionStatus: 'open',
      },
      {
        id: 2,
        projectId: 10,
        kind: 'reminder',
        title: 'یادآوری پایان فونداسیون',
        body: 'دو روز مانده است.',
        activityKey: 'foundation',
        resolutionStatus: 'open',
      },
      {
        id: 3,
        projectId: 10,
        kind: 'approval_request',
        title: 'تأیید ایمنی فونداسیون',
        body: 'نیاز به تأیید صریح',
        activityKey: 'foundation',
        approvalStatus: 'pending',
        resolutionStatus: 'open',
      },
      {
        id: 4,
        projectId: 10,
        kind: 'question',
        title: 'وضعیت سقف اول؟',
        body: 'به‌روزرسانی نشده',
        activityKey: 'slab_1',
        resolutionStatus: 'open',
      },
      {
        id: 5,
        projectId: 20,
        kind: 'question',
        title: 'فونداسیون پروژه دیگر',
        body: '...',
        activityKey: 'foundation',
        resolutionStatus: 'open',
      },
    ];

    const closed = findAutoClosableInboxMessageIds(messages, {
      source: 'workflow_update',
      projectId: 10,
      activityKey: 'foundation',
      updatedFields: ['status'],
    });

    assert.deepEqual(closed, [1, 2]);
  });

  it('auto-closes contractor reservation conflicts when workflow context is updated', () => {
    const messages: InboxResolutionCandidate[] = [
      {
        id: 11,
        projectId: 7,
        kind: 'conflict',
        title: 'تعارض تاریخ رزرو پیمانکار گودبرداری',
        body: 'تاریخ رزرو جلوتر از پایان تخریب است.',
        resolutionStatus: 'open',
      },
      {
        id: 12,
        projectId: 7,
        kind: 'reminder',
        title: 'یادآوری خرید سیمان',
        body: 'در انبار موجود نیست.',
        resolutionStatus: 'open',
      },
    ];

    const closed = findAutoClosableInboxMessageIds(messages, {
      source: 'workflow_update',
      projectId: 7,
      updatedFields: ['excavationContractorReservedDateJalali'],
    });

    assert.deepEqual(closed, [11]);
  });

  it('auto-closes unlinked project questions and matching topic questions from chat messages', () => {
    const messages: InboxResolutionCandidate[] = [
      {
        id: 21,
        projectId: null,
        kind: 'question',
        title: 'نیاز به مشخص کردن پروژه گزارش «بتن‌ریزی»',
        body: 'این گزارش برای کدام پروژه است؟',
        dedupeKey: 'report_missing_project:44',
        basisSummary: 'بررسی گزارش شماره 44',
        resolutionStatus: 'open',
      },
      {
        id: 22,
        projectId: 5,
        kind: 'question',
        title: 'وضعیت بتن‌ریزی ستون طبقه اول',
        body: 'آیا بتن‌ریزی انجام شده؟',
        resolutionStatus: 'open',
      },
      {
        id: 23,
        projectId: 5,
        kind: 'question',
        title: 'زمان نصب آسانسور',
        body: 'چند روز دیگر نصب می‌شود؟',
        resolutionStatus: 'open',
      },
    ];

    const closed = findAutoClosableInboxMessageIds(messages, {
      source: 'chat_message',
      projectId: 5,
      linkedReportId: 44,
      includeUnlinkedQuestions: true,
      messageText: 'بتن‌ریزی ستون طبقه اول تمام شد',
    });

    assert.deepEqual(closed, [21, 22]);
  });

  it('respects excludeMessageId and skips already resolved items', () => {
    const messages: InboxResolutionCandidate[] = [
      {
        id: 31,
        projectId: 5,
        kind: 'question',
        title: 'سؤال فونداسیون',
        body: 'وضعیت؟',
        activityKey: 'foundation',
        resolutionStatus: 'open',
      },
      {
        id: 32,
        projectId: 5,
        kind: 'question',
        title: 'سؤال تکراری فونداسیون',
        body: 'وضعیت؟',
        activityKey: 'foundation',
        resolutionStatus: 'open',
      },
      {
        id: 33,
        projectId: 5,
        kind: 'question',
        title: 'سؤال قدیمی فونداسیون',
        body: 'بسته شده',
        activityKey: 'foundation',
        resolutionStatus: 'dismissed',
      },
    ];

    const closed = findAutoClosableInboxMessageIds(messages, {
      source: 'chat_message',
      projectId: 5,
      activityKey: 'foundation',
      excludeMessageId: 31,
    });

    assert.deepEqual(closed, [32]);
  });
});
