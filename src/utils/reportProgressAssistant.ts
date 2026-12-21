import type { WorkflowActivity, WorkflowActivityStatus } from './executiveAssistant';

export interface WorkspaceProjectRef {
  id: number;
  name: string;
}

export type ReportProgressOutcome =
  | 'update_progress'
  | 'missing_project'
  | 'missing_workflow'
  | 'missing_step'
  | 'inconsistency';

export interface ReportProgressAnalysisResult {
  outcome: ReportProgressOutcome;
  matchedActivityKey?: string;
  matchedActivityTitle?: string;
  previousStatus?: WorkflowActivityStatus;
  nextStatus?: WorkflowActivityStatus;
  suggestedProjectId?: number | null;
  suggestedProjectName?: string;
  conflictingProjectId?: number | null;
  conflictingProjectName?: string;
  unmetDependencyTitles?: string[];
  questionMessage?: string;
  confirmationMessage?: string;
  reason?: string;
}

const PERSIAN_STOP_WORDS = new Set([
  'اجرای',
  'اجرا',
  'بررسی',
  'اخذ',
  'و',
  'در',
  'از',
  'با',
  'برای',
  'های',
  'ها',
  'به',
  'تا',
  'روی',
  'یا',
  'که',
  'است',
  'شد',
  'بود',
  'کار',
  'فاز',
  'پروژه',
  'مرحله',
  'هماهنگی',
  'کنترل',
  'نصب',
  'تامین',
  'تهیه',
  'ثبت',
  'انجام',
  'تکمیل',
  'شروع',
  'پایان',
  'امروز',
  'دیروز',
  'فردا',
  'همه',
  'کل',
  'قسمت',
  'بخش',
  'مورد',
  'مربوط',
  'دارد',
  'شدن',
  'کردن',
  'شود',
  'باید',
  'این',
  'آن',
  'یک',
  'دو',
  'سه',
  'ساختمانی',
  'ساخت',
  'کامل',
  'نهایی',
  'اولیه',
  'سفارش',
  'تحویل',
  'تایید',
  'بازرسی',
  'آماده',
  'سازی',
]);

const STATUS_LABELS_FA: Record<WorkflowActivityStatus, string> = {
  pending: 'در انتظار',
  awaiting_approval: 'نیازمند تأیید',
  in_progress: 'در حال اجرا',
  blocked: 'مسدود',
  completed: 'تکمیل‌شده',
  skipped: 'غیرمشمول',
};

export function normalizeFaText(input: string): string {
  return String(input || '')
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function tokenizeKeywords(text: string): string[] {
  const normalized = normalizeFaText(text);
  if (!normalized) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of normalized.split(' ')) {
    const token = raw.trim();
    if (token.length < 3) continue;
    if (PERSIAN_STOP_WORDS.has(token)) continue;
    if (!seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

export function findMentionedProjects(
  text: string,
  workspaceProjects: ReadonlyArray<WorkspaceProjectRef>
): WorkspaceProjectRef[] {
  const normText = ` ${normalizeFaText(text)} `;
  if (normText.trim().length === 0) return [];
  const sorted = [...workspaceProjects].sort(
    (a, b) => normalizeFaText(b.name).length - normalizeFaText(a.name).length
  );
  const found: WorkspaceProjectRef[] = [];
  const foundIds = new Set<number>();

  for (const p of sorted) {
    const normName = normalizeFaText(p.name);
    if (normName.length < 2) continue;
    if (normText.includes(` ${normName} `) || (normName.length >= 4 && normText.includes(normName))) {
      if (!foundIds.has(p.id)) {
        foundIds.add(p.id);
        found.push(p);
      }
    }
  }
  return found;
}

export function detectReportStatusIntent(text: string): WorkflowActivityStatus | null {
  const norm = normalizeFaText(text);
  if (!norm) return null;

  // Check explicit negative/pending phrases BEFORE in_progress/completed so
  // "هنوز شروع نشده" or "تکمیل نشده" are not misclassified.
  if (
    /هنوز شروع نشده|شروع نشده|انجام نشده|تکمیل نشده|در انتظار/.test(norm)
  ) {
    return 'pending';
  }

  if (
    /متوقف|مسدود|تعطیل|تاخیر|مشکل جدی|لغو شد|امکان اجرا نیست|گیر کرده|قطع شد/.test(
      norm
    )
  ) {
    return 'blocked';
  }

  if (
    /تمام شد|تموم شد|تکمیل شد|به پایان رسید|پایان یافت|انجام شد|نهایی شد|صادر شد|گرفته شد|بسته شد|اتمام یافت|تحویل داده شد|تحویل گرفته شد|تایید شد|اجرا شد|انجام گرفت/.test(
      norm
    )
  ) {
    return 'completed';
  }

  if (
    /شروع شد|اغاز شد|در حال انجام|در حال اجرا|ادامه دارد|مشغول|در دست اقدام|استارت خورد|پیش می رود|ادامه یافت/.test(
      norm
    )
  ) {
    return 'in_progress';
  }

  return null;
}

interface ScoredActivity {
  activity: WorkflowActivity;
  score: number;
  matchedTokens: string[];
}

export function matchActivityFromReportText(
  text: string,
  activities: ReadonlyArray<WorkflowActivity>
): { best: WorkflowActivity | null; ambiguous: WorkflowActivity[] } {
  const normText = normalizeFaText(text);
  if (!normText) return { best: null, ambiguous: [] };

  const textWords = new Set(normText.split(' '));
  const candidates = activities.filter(
    (a) => !a.reverted && a.status !== 'skipped'
  );
  const scored: ScoredActivity[] = [];

  for (const act of candidates) {
    const normTitle = normalizeFaText(act.title);
    const titleKeywords = tokenizeKeywords(act.title);
    let score = 0;
    const matchedTokens: string[] = [];

    if (normTitle.length >= 4 && normText.includes(normTitle)) {
      score += 6;
    }

    for (const kw of titleKeywords) {
      if (textWords.has(kw)) {
        score += kw.length >= 6 ? 2.5 : 2;
        matchedTokens.push(kw);
      } else if (kw.length >= 5 && normText.includes(kw)) {
        score += 1.5;
        matchedTokens.push(kw);
      }
    }

    if (score >= 2) {
      scored.push({ activity: act, score, matchedTokens });
    }
  }

  if (scored.length === 0) {
    return { best: null, ambiguous: [] };
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const closeContenders = scored.filter(
    (s) => s.activity.key !== top.activity.key && top.score - s.score <= 0.6
  );

  if (closeContenders.length > 0 && top.score < 6) {
    return {
      best: null,
      ambiguous: [top.activity, ...closeContenders.map((c) => c.activity)].slice(
        0,
        3
      ),
    };
  }

  return { best: top.activity, ambiguous: [] };
}

export function getStatusLabelFa(status: WorkflowActivityStatus): string {
  return STATUS_LABELS_FA[status] ?? status;
}

export function analyzeReportForBuildProgress(params: {
  reportTitle: string;
  reportText: string;
  reportDateJalali?: string;
  selectedProjectId: number | null;
  selectedProjectName?: string;
  workspaceProjects: ReadonlyArray<WorkspaceProjectRef>;
  activities: ReadonlyArray<WorkflowActivity>;
}): ReportProgressAnalysisResult {
  const combinedText = [params.reportTitle, params.reportText]
    .filter(Boolean)
    .join('\n')
    .trim();

  const mentionedProjects = findMentionedProjects(
    combinedText,
    params.workspaceProjects
  );
  const reportLabel = params.reportTitle
    ? `«${params.reportTitle}»`
    : 'گزارش جدید شما';

  // 1. Missing project on report
  if (!params.selectedProjectId) {
    const suggested = mentionedProjects[0] ?? null;
    const projectListSample = params.workspaceProjects
      .slice(0, 5)
      .map((p) => `«${p.name}»`)
      .join('، ');

    const questionMessage = suggested
      ? `گزارش ${reportLabel} بدون انتخاب پروژه ثبت شده است. در متن به پروژه «${suggested.name}» اشاره شده؛ آیا این گزارش مربوط به همین پروژه است؟ همچنین لطفاً مشخص کنید کدام مرحله از نقشه ساخت و چه وضعیتی (شروع‌شده، تکمیل‌شده یا متوقف) ثبت شود.`
      : `گزارش ${reportLabel} بدون انتخاب پروژه ثبت شده است و نمی‌توانم پیشرفت نقشه ساخت را خودکار به‌روزرسانی کنم. لطفاً نام پروژه${
          projectListSample ? ` (مثل ${projectListSample})` : ''
        }، نام مرحله و وضعیت آن را در همین گفت‌وگو بنویسید.`;

    return {
      outcome: 'missing_project',
      suggestedProjectId: suggested?.id ?? null,
      suggestedProjectName: suggested?.name ?? '',
      questionMessage,
      reason: 'گزارش بدون پروژه ثبت شده است.',
    };
  }

  // 2. Project name inconsistency (mentions a different workspace project than selectedProjectId)
  const selectedMatches = mentionedProjects.some(
    (p) => p.id === params.selectedProjectId
  );
  const otherMentioned = mentionedProjects.find(
    (p) => p.id !== params.selectedProjectId
  );
  if (otherMentioned && !selectedMatches) {
    const currentName = params.selectedProjectName || `پروژه شماره ${params.selectedProjectId}`;
    return {
      outcome: 'inconsistency',
      conflictingProjectId: otherMentioned.id,
      conflictingProjectName: otherMentioned.name,
      questionMessage: `در گزارش ${reportLabel} که زیرمجموعه پروژه «${currentName}» ثبت شده، نام پروژه «${otherMentioned.name}» دیده می‌شود. برای جلوگیری از خطا پیشرفتی تغییر نکرد؛ لطفاً تأیید کنید این گزارش دقیقاً مربوط به کدام پروژه است و کدام مرحله باید به‌روز شود؟`,
      reason: `مغایرت نام پروژه بین گزارش (${otherMentioned.name}) و پروژه انتخاب‌شده (${currentName}).`,
    };
  }

  const activeActivities = params.activities.filter((a) => !a.reverted);

  // 3. Project has no initialized workflow map yet
  if (activeActivities.length === 0) {
    const currentName = params.selectedProjectName || 'پروژه';
    return {
      outcome: 'missing_workflow',
      questionMessage: `گزارش ${reportLabel} برای پروژه «${currentName}» دریافت شد، اما نقشه درختی ۰ تا ۱۰۰ این پروژه هنوز ساخته نشده است. ابتدا از صفحه «نقشه فرایند ساخت» الگوی پروژه را ایجاد کنید تا پیشرفت گزارش‌ها خودکار اعمال شود.`,
      reason: 'نقشه فرایند پروژه هنوز ایجاد نشده است.',
    };
  }

  // 4. Match activity & status intent
  const { best, ambiguous } = matchActivityFromReportText(
    combinedText,
    activeActivities
  );
  const intent = detectReportStatusIntent(combinedText);

  if (ambiguous.length > 0) {
    const names = ambiguous.map((a) => `«${a.title}»`).join('، ');
    return {
      outcome: 'missing_step',
      questionMessage: `در گزارش ${reportLabel} چند مرحله مشابه تشخیص داده شد: ${names}. لطفاً مشخص کنید دقیقاً کدام مرحله و به چه وضعیتی (در حال اجرا، تکمیل‌شده یا مسدود) به‌روزرسانی شود؟`,
      reason: 'تطابق مبهم بین متن گزارش و چند مرحله نقشه.',
    };
  }

  if (!best) {
    const currentName = params.selectedProjectName || 'پروژه';
    return {
      outcome: 'missing_step',
      questionMessage: `گزارش ${reportLabel} برای پروژه «${currentName}» بررسی شد، اما مشخص نیست کدام مرحله از نقشه ساخت را به‌روزرسانی کنم. لطفاً نام مرحله و وضعیت فعلی آن (مثلاً «فونداسیون تکمیل شد» یا «تیغه‌چینی شروع شد») را بنویسید.`,
      reason: 'مرحله متناظر در متن گزارش پیدا نشد.',
    };
  }

  if (!intent) {
    return {
      outcome: 'missing_step',
      matchedActivityKey: best.key,
      matchedActivityTitle: best.title,
      previousStatus: best.status,
      questionMessage: `گزارش ${reportLabel} به مرحله «${best.title}» مرتبط است، اما وضعیت دقیق آن (در انتظار، در حال اجرا، تکمیل‌شده یا مسدود) در متن روشن نیست. لطفاً وضعیت این مرحله را اعلام کنید تا روی نقشه ثبت شود.`,
      reason: 'وضعیت دقیق مرحله در متن گزارش مشخص نیست.',
    };
  }

  // 5. Check data inconsistencies against current tree state & dependencies
  if (
    best.status === 'completed' &&
    (intent === 'in_progress' || intent === 'pending')
  ) {
    return {
      outcome: 'inconsistency',
      matchedActivityKey: best.key,
      matchedActivityTitle: best.title,
      previousStatus: best.status,
      nextStatus: intent,
      questionMessage: `تعارض اطلاعاتی: مرحله «${best.title}» در نقشه قبلاً «تکمیل‌شده» ثبت شده است، اما گزارش ${reportLabel} آن را «${getStatusLabelFa(
        intent
      )}» نشان می‌دهد. فعلاً تغییری اعمال نشد؛ آیا باید این مرحله مجدداً باز شود یا گزارش مربوط به مرحله دیگری است؟`,
      reason: `تعارض بازگشت وضعیت برای مرحله تکمیل‌شده «${best.title}».`,
    };
  }

  if (intent === 'completed' || intent === 'in_progress') {
    const byKey = new Map(activeActivities.map((a) => [a.key, a]));
    const unmetDeps = best.dependencies
      .map((depKey) => byKey.get(depKey))
      .filter(
        (dep): dep is WorkflowActivity =>
          Boolean(dep) &&
          dep!.status !== 'completed' &&
          dep!.status !== 'skipped' &&
          !(intent === 'in_progress' && dep!.status === 'in_progress')
      );

    if (unmetDeps.length > 0) {
      const titles = unmetDeps.map((d) => `«${d.title}»`).join('، ');
      return {
        outcome: 'inconsistency',
        matchedActivityKey: best.key,
        matchedActivityTitle: best.title,
        previousStatus: best.status,
        nextStatus: intent,
        unmetDependencyTitles: unmetDeps.map((d) => d.title),
        questionMessage: `تعارض پیش‌نیاز در نقشه: گزارش ${reportLabel} وضعیت «${best.title}» را «${getStatusLabelFa(
          intent
        )}» اعلام کرده، ولی پیش‌نیاز ${titles} هنوز تکمیل نشده است. برای حفظ دقت نقشه فعلاً تغییری ثبت نشد؛ آیا پیش‌نیازها هم تکمیل شده‌اند یا نیاز به اصلاح داده است؟`,
        reason: `پیش‌نیازهای ${titles} هنوز تکمیل نشده‌اند.`,
      };
    }
  }

  // 6. Clean match!
  const currentName = params.selectedProjectName || 'پروژه';
  const sameStatus = best.status === intent;
  const confirmationMessage = sameStatus
    ? `گزارش ${reportLabel} بررسی شد؛ مرحله «${best.title}» در نقشه پروژه «${currentName}» از قبل در وضعیت «${getStatusLabelFa(
        intent
      )}» ثبت شده است.`
    : `بر اساس گزارش ${reportLabel}، وضعیت مرحله «${best.title}» در نقشه پروژه «${currentName}» از «${getStatusLabelFa(
        best.status
      )}» به «${getStatusLabelFa(intent)}» به‌روزرسانی شد.`;

  return {
    outcome: 'update_progress',
    matchedActivityKey: best.key,
    matchedActivityTitle: best.title,
    previousStatus: best.status,
    nextStatus: intent,
    confirmationMessage,
    reason: `به‌روزرسانی خودکار از روی گزارش ${reportLabel}`,
  };
}
