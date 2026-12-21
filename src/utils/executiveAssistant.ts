import {
  addDaysToJalali,
  diffJalaliDays,
  getJalaliWeekdayIndex,
  normalizeDigits,
  parseJalaliDate,
} from './jalali';

export type WorkflowActivityStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'in_progress'
  | 'blocked'
  | 'completed'
  | 'skipped';

export type DurationConfidence = 'unknown' | 'low' | 'medium' | 'high';

export type SensitiveApprovalType =
  | 'safety'
  | 'firm_date'
  | 'financial'
  | 'external_reservation'
  | 'completion';

export interface ActivityReminderRule {
  enabled: boolean;
  leadDaysBeforeEnd: number;
  reminderDateJalali: string;
  label: string;
  status: 'open' | 'superseded' | 'sent' | 'resolved';
  supersededReason: string;
  previousReminderDates: string[];
}

export interface ActivitySensitiveGate {
  required: boolean;
  type: SensitiveApprovalType | null;
  approved: boolean;
  approvedByName: string;
  approvedAt: string;
  evidenceNote: string;
}

export interface WorkflowActivity {
  key: string;
  title: string;
  phaseLabel?: string;
  status: WorkflowActivityStatus;
  ownerName: string;
  defaultDurationDays: number | null;
  estimatedDurationDays: number | null;
  durationBasis: string;
  durationConfidence: DurationConfidence;
  estimatedCost: number | null;
  costBasis: string;
  plannedStartDateJalali: string;
  plannedEndDateJalali: string;
  actualStartDateJalali: string;
  actualEndDateJalali: string;
  forecastEndDateJalali: string;
  dependencies: string[];
  conditionTag: string;
  conditionRule: string;
  reminderRule: ActivityReminderRule;
  sensitiveGate: ActivitySensitiveGate;
  origin:
    | 'base_template'
    | 'learned_template'
    | 'assistant_added'
    | 'manager_added';
  addedReason: string;
  sourceReportId: number | null;
  isSafetyMandatory: boolean;
  suggestedFromExperienceOnly: boolean;
  reverted: boolean;
}

export interface TemplateActivityDefinition {
  key: string;
  title: string;
  phaseLabel?: string;
  defaultDurationDays: number | null;
  dependencyKeys: string[];
  conditionTag: string;
  conditionRule: string;
  reminderEnabled: boolean;
  reminderLeadDaysBeforeEnd: number;
  reminderLabel: string;
  sensitiveRequired: boolean;
  sensitiveType: SensitiveApprovalType | null;
  isSafetyMandatory: boolean;
  suggestedFromExperienceOnly: boolean;
  confidenceNote: string;
}

export interface ProjectWorkflowContext {
  demolitionRequired: boolean | null;
  plannedStartDateJalali: string;
  durationEstimateReliable: boolean | null;
  accessConstraintNotes: string;
  excavationContractorReservedDateJalali: string;
  excavationContractorName: string;
}

export interface WorkflowConflict {
  code: 'contractor_reservation_conflict';
  activityKey: string;
  title: string;
  detail: string;
  reservedDateJalali: string;
  forecastDependencyEndJalali: string;
  dedupeKey: string;
}

export interface WorkflowScheduleResult {
  activities: WorkflowActivity[];
  supersededReminders: Array<{
    activityKey: string;
    title: string;
    oldDateJalali: string;
    newDateJalali: string;
    reason: string;
  }>;
  conflicts: WorkflowConflict[];
}

export interface DetectedReportSignals {
  machineryAccessIssue: boolean;
  machineryAccessEvidence: string;
  demolitionDelayDetected: boolean;
  demolitionNewEndDateJalali: string | null;
  demolitionAddedDays: number | null;
  materialPurchasedMentioned: boolean;
  materialDeliveredConfirmed: boolean;
  safetyConcernMentioned: boolean;
  promptInjectionDetected: boolean;
}

export const DEFAULT_WORK_WEEKDAYS = [0, 1, 2, 3, 4, 5]; // Saturday..Thursday (Friday off)

const NORMALIZE_PUNCT_RE = /[\u200c\u200f\s\-_.,،؛:()«»"']+/g;

export function normalizePersianKeyText(input: string): string {
  return String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(NORMALIZE_PUNCT_RE, ' ')
    .trim();
}

export function isWorkingDayJalali(
  dateJalali: string,
  workWeekdays: number[] = DEFAULT_WORK_WEEKDAYS,
  holidayDatesJalali: string[] = []
): boolean {
  const parsed = parseJalaliDate(dateJalali);
  if (
    !parsed.valid ||
    parsed.year === undefined ||
    parsed.month === undefined ||
    parsed.day === undefined ||
    !parsed.normalized
  ) {
    return false;
  }
  if (holidayDatesJalali.includes(parsed.normalized)) return false;
  const wd = getJalaliWeekdayIndex(parsed.year, parsed.month, parsed.day);
  return workWeekdays.includes(wd);
}

export function ensureWorkingDayForwardJalali(
  dateJalali: string,
  workWeekdays: number[] = DEFAULT_WORK_WEEKDAYS,
  holidayDatesJalali: string[] = []
): string {
  const parsed = parseJalaliDate(dateJalali);
  if (!parsed.valid || !parsed.normalized) return '';
  let current = parsed.normalized;
  for (let i = 0; i < 30; i++) {
    if (isWorkingDayJalali(current, workWeekdays, holidayDatesJalali)) {
      return current;
    }
    const next = addDaysToJalali(current, 1);
    if (!next) break;
    current = next;
  }
  return current;
}

export function addWorkDaysJalali(
  baseJalali: string,
  workDaysToAdd: number,
  workWeekdays: number[] = DEFAULT_WORK_WEEKDAYS,
  holidayDatesJalali: string[] = []
): string {
  const parsed = parseJalaliDate(baseJalali);
  if (!parsed.valid || !parsed.normalized || !Number.isFinite(workDaysToAdd)) {
    return '';
  }
  if (workWeekdays.length === 0) {
    return addDaysToJalali(parsed.normalized, Math.trunc(workDaysToAdd)) ?? '';
  }
  const steps = Math.trunc(workDaysToAdd);
  if (steps === 0) {
    return ensureWorkingDayForwardJalali(
      parsed.normalized,
      workWeekdays,
      holidayDatesJalali
    );
  }
  const dir = steps > 0 ? 1 : -1;
  let remaining = Math.abs(steps);
  let current = parsed.normalized;
  let guard = 0;
  while (remaining > 0 && guard < 1500) {
    const next = addDaysToJalali(current, dir);
    if (!next) break;
    current = next;
    guard += 1;
    if (isWorkingDayJalali(current, workWeekdays, holidayDatesJalali)) {
      remaining -= 1;
    }
  }
  return current;
}

export function buildBaseInitiationTemplate(): {
  key: string;
  title: string;
  description: string;
  phaseScope: 'initiation_to_excavation';
  activities: TemplateActivityDefinition[];
} {
  return {
    key: 'base_initiation_to_excavation',
    title: 'الگوی پایه: آغاز پروژه تا هماهنگی گودبرداری',
    description:
      'الگوی کوتاه، قابل‌ویرایش و ایمن برای شروع پروژه ساختمانی تا هماهنگی پیمانکار و تجهیزات گودبرداری.',
    phaseScope: 'initiation_to_excavation',
    activities: [
      {
        key: 'site_handover_kickoff',
        title: 'آغاز پروژه، تحویل زمین و صورت‌جلسه شروع',
        defaultDurationDays: 2,
        dependencyKeys: [],
        conditionTag: 'always',
        conditionRule: 'همیشه لازم است',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 1,
        reminderLabel: 'بررسی تکمیل صورت‌جلسه تحویل زمین و آماده بودن موقعیت',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه پیش‌فرض (در صورت نبود داده واقعی پروژه)',
      },
      {
        key: 'permits_and_safety_check',
        title: 'بررسی مجوزها، ایمنی کارگاه و حصارکشی',
        defaultDurationDays: 4,
        dependencyKeys: ['site_handover_kickoff'],
        conditionTag: 'always',
        conditionRule: 'الزام ایمنی و ضابطه — غیرقابل حذف',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 1,
        reminderLabel: 'پیگیری تأیید ایمنی و مجوزهای قبل از عملیات اجرایی',
        sensitiveRequired: true,
        sensitiveType: 'safety',
        isSafetyMandatory: true,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه؛ بسته به زمان پاسخ‌گویی شهرداری متفاوت است',
      },
      {
        key: 'demolition',
        title: 'تخریب و نخاله‌برداری',
        defaultDurationDays: 14,
        dependencyKeys: ['permits_and_safety_check'],
        conditionTag: 'demolition_required',
        conditionRule: 'فقط زمانی که ملک نیاز به تخریب داشته باشد',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 4,
        reminderLabel: 'هماهنگی پیمانکار و تجهیزات گودبرداری پیش از پایان تخریب (صرفاً هماهنگی، نه مجوز شروع)',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پیش‌فرض؛ مدت دقیق باید بر اساس وضعیت بنا تایید شود',
      },
      {
        key: 'excavation_coordination',
        title: 'هماهنگی پیمانکار و تجهیزات گودبرداری',
        defaultDurationDays: 3,
        dependencyKeys: ['demolition'],
        conditionTag: 'always',
        conditionRule: 'یادآوری پیش از اتمام تخریب؛ این یادآوری مجوز شروع گودبرداری نیست',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 2,
        reminderLabel: 'تأیید نهایی آمادگی پیمانکار، تجهیزات و برنامه ورود به کارگاه',
        sensitiveRequired: true,
        sensitiveType: 'external_reservation',
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'هماهنگی و رزرو بیرونی نیازمند تأیید مدیر است',
      },
      {
        key: 'excavation_start_gate',
        title: 'مجوز و شروع عملیات گودبرداری',
        defaultDurationDays: null,
        dependencyKeys: ['excavation_coordination', 'permits_and_safety_check'],
        conditionTag: 'always',
        conditionRule: 'شروع کار حساس فقط پس از ثبت تأییدهای ایمنی و مدیر مجاز',
        reminderEnabled: false,
        reminderLeadDaysBeforeEnd: 0,
        reminderLabel: '',
        sensitiveRequired: true,
        sensitiveType: 'safety',
        isSafetyMandatory: true,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'مدت گودبرداری پس از تعیین مشخصات خاک و عمق گود ثبت می‌شود',
      },
    ],
  };
}

export function buildBaseFullConstructionTemplate(): {
  key: string;
  title: string;
  description: string;
  phaseScope: 'full_residential_0_to_100';
  activities: TemplateActivityDefinition[];
} {
  return {
    key: 'base_full_residential_0_to_100',
    title: 'الگوی پیش‌فرض ۰ تا ۱۰۰: ساخت مسکونی (از زمین تا تحویل)',
    description:
      'نقشه درختی کامل مراحل استاندارد ساخت یک پروژه مسکونی در ایران؛ از بررسی زمین و مجوزها تا گودبرداری، اسکلت، شاخه‌های موازی سفت‌کاری و نازک‌کاری، پایان‌کار و تحویل نهایی. تمام گره‌ها قابل ویرایش، افزودن یا حذف هستند.',
    phaseScope: 'full_residential_0_to_100',
    activities: [
      // Phase 1: Land, Design & Permits (Root & Initial Split)
      {
        key: 'land_feasibility',
        title: 'بررسی زمین، سند و دستور نقشه',
        phaseLabel: 'فاز ۱: زمین و مجوزها',
        defaultDurationDays: 7,
        dependencyKeys: [],
        conditionTag: 'always',
        conditionRule: 'ریشه اصلی فرایند پروژه',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 2,
        reminderLabel: 'بررسی نهایی سند، بر و کف و ضوابط تراکم پیش از شروع طراحی',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه؛ وابسته به وضعیت پرونده ملکی',
      },
      {
        key: 'architectural_design',
        title: 'طراحی معماری و نقشه‌های فاز ۱',
        phaseLabel: 'فاز ۱: زمین و مجوزها',
        defaultDurationDays: 18,
        dependencyKeys: ['land_feasibility'],
        conditionTag: 'always',
        conditionRule: 'شاخه طراحی',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'تأیید پلان‌های معماری و چیدمان واحدها پیش از محاسبات سازه',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد استاندارد پروژه مسکونی',
      },
      {
        key: 'soil_mechanics',
        title: 'آزمایش مکانیک خاک و ژئوتکنیک',
        phaseLabel: 'فاز ۱: زمین و مجوزها',
        defaultDurationDays: 10,
        dependencyKeys: ['land_feasibility'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی مطالعات خاک',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 2,
        reminderLabel: 'دریافت گزارش نهایی خاک جهت ارسال به طراح سازه',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: true,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'لازم برای طراحی فونداسیون و سازه نگهبان',
      },
      {
        key: 'structural_mep_design',
        title: 'محاسبات سازه و نقشه‌های تأسیسات',
        phaseLabel: 'فاز ۱: زمین و مجوزها',
        defaultDurationDays: 20,
        dependencyKeys: ['architectural_design', 'soil_mechanics'],
        conditionTag: 'always',
        conditionRule: 'ترکیب خروجی معماری و ژئوتکنیک',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'کنترل تداخل نقشه‌های سازه، مکانیک و برق پیش از صدور پروانه',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد استاندارد دفتر فنی',
      },
      {
        key: 'building_permit',
        title: 'اخذ پروانه ساخت و تأییدیه شهرداری',
        phaseLabel: 'فاز ۱: زمین و مجوزها',
        defaultDurationDays: 25,
        dependencyKeys: ['structural_mep_design'],
        conditionTag: 'always',
        conditionRule: 'پیش‌نیاز شروع عملیات کارگاهی',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 5,
        reminderLabel: 'پیگیری پرداخت عوارض، بیمه‌نامه و صدور پروانه ساخت',
        sensitiveRequired: true,
        sensitiveType: 'firm_date',
        isSafetyMandatory: true,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'وابسته به سرعت بررسی شهرداری منطقه',
      },

      // Phase 2: Site Setup, Demolition & Excavation
      {
        key: 'site_setup_safety',
        title: 'تجهیز کارگاه، حصارکشی و ایمنی',
        phaseLabel: 'فاز ۲: تجهیز و گودبرداری',
        defaultDurationDays: 4,
        dependencyKeys: ['building_permit'],
        conditionTag: 'always',
        conditionRule: 'الزام ایمنی پیش از تخریب و گودبرداری',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 1,
        reminderLabel: 'بررسی نصب تابلو کارگاه، حصار ایمنی و انشعاب موقت',
        sensitiveRequired: true,
        sensitiveType: 'safety',
        isSafetyMandatory: true,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پیش‌فرض',
      },
      {
        key: 'demolition',
        title: 'تخریب و نخاله‌برداری',
        phaseLabel: 'فاز ۲: تجهیز و گودبرداری',
        defaultDurationDays: 14,
        dependencyKeys: ['site_setup_safety'],
        conditionTag: 'demolition_required',
        conditionRule: 'فقط زمانی که ملک نیاز به تخریب داشته باشد',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 4,
        reminderLabel: 'هماهنگی پیمانکار و تجهیزات گودبرداری پیش از پایان تخریب',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'مدت بسته به مساحت و اسکلت بنای قبلی',
      },
      {
        key: 'excavation_coordination',
        title: 'هماهنگی پیمانکار و تجهیزات گودبرداری',
        phaseLabel: 'فاز ۲: تجهیز و گودبرداری',
        defaultDurationDays: 3,
        dependencyKeys: ['demolition'],
        conditionTag: 'always',
        conditionRule: 'هماهنگی بیرونی (یادآوری مجوز شروع نیست)',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 2,
        reminderLabel: 'تأیید نهایی آمادگی پیمانکار، ماشین‌آلات و مسیر تردد',
        sensitiveRequired: true,
        sensitiveType: 'external_reservation',
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'نیازمند تأیید مدیر برای رزرو بیرونی',
      },
      {
        key: 'excavation_start_gate',
        title: 'گودبرداری، پایدارسازی و نیلینگ',
        phaseLabel: 'فاز ۲: تجهیز و گودبرداری',
        defaultDurationDays: 20,
        dependencyKeys: ['excavation_coordination', 'site_setup_safety'],
        conditionTag: 'always',
        conditionRule: 'عملیات حساس خاک و سازه نگهبان',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'بازرسی مهندس ناظر و آماده‌سازی بستر بتن مگر',
        sensitiveRequired: true,
        sensitiveType: 'safety',
        isSafetyMandatory: true,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'بسته به عمق گود و جنس خاک',
      },

      // Phase 3: Foundation & Structure
      {
        key: 'foundation',
        title: 'بتن مگر، آرماتوربندی و اجرای فونداسیون',
        phaseLabel: 'فاز ۳: فونداسیون و اسکلت',
        defaultDurationDays: 18,
        dependencyKeys: ['excavation_start_gate'],
        conditionTag: 'always',
        conditionRule: 'اجرای پی و صفحه‌ستون‌ها',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'هماهنگی بتن آماده، آزمایشگاه بتن و تأیید آرماتوربندی توسط ناظر',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد استاندارد',
      },
      {
        key: 'structure_and_roofs',
        title: 'اجرای اسکلت، ستون‌ها و سقف‌ها',
        phaseLabel: 'فاز ۳: فونداسیون و اسکلت',
        defaultDurationDays: 55,
        dependencyKeys: ['foundation'],
        conditionTag: 'always',
        conditionRule: 'ساخت سازه اصلی (فلزی یا بتنی)',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 7,
        reminderLabel: 'سفارش و برنامه‌ریزی مصالح سفت‌کاری، نما و آسانسور پیش از اتمام سقف آخر',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'وابسته به تعداد طبقات پروژه',
      },

      // Phase 4: Rough-in (Parallel branches fanning out from structure!)
      {
        key: 'masonry_walls',
        title: 'تیغه‌چینی و دیوارکشی داخلی',
        phaseLabel: 'فاز ۴: سفت‌کاری',
        defaultDurationDays: 20,
        dependencyKeys: ['structure_and_roofs'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی سفت‌کاری داخلی',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'هماهنگی ورود اکیپ‌های مکانیک و برق پس از اتمام تیغه‌چینی',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه',
      },
      {
        key: 'facade_insulation',
        title: 'اجرای نما و عایق‌کاری حرارتی و رطوبتی',
        phaseLabel: 'فاز ۴: سفت‌کاری',
        defaultDurationDays: 30,
        dependencyKeys: ['structure_and_roofs'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی پوسته بیرونی',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 5,
        reminderLabel: 'تأیید سنگ/مصالح نما و هماهنگی نصب پنجره‌ها',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'بسته به طرح نما و شرایط جوی',
      },
      {
        key: 'elevator_shaft',
        title: 'شاسی‌کشی، ریل‌گذاری و درب طبقات آسانسور',
        phaseLabel: 'فاز ۴: سفت‌کاری',
        defaultDurationDays: 15,
        dependencyKeys: ['structure_and_roofs'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی آسانسور',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'تطبیق چاله آسانسور و تأیید تراز درب‌ها پیش از نازک‌کاری',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد استاندارد',
      },
      {
        key: 'mechanical_roughin',
        title: 'لوله‌کشی مکانیکی، فاضلاب و گرمایش',
        phaseLabel: 'فاز ۴: سفت‌کاری',
        defaultDurationDays: 18,
        dependencyKeys: ['masonry_walls'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی تأسیسات مکانیکی',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'تست فشار لوله‌ها و تأیید ناظر مکانیک پیش از گچ‌کاری',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه',
      },
      {
        key: 'electrical_roughin',
        title: 'لوله‌گذاری و سیم‌کشی برق و اعلام حریق',
        phaseLabel: 'فاز ۴: سفت‌کاری',
        defaultDurationDays: 16,
        dependencyKeys: ['masonry_walls'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی تأسیسات برقی',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'چک قوطی‌گذاری و مسیرهای اعلام حریق پیش از گچ‌کاری',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه',
      },

      // Phase 5: Finishing (Converge -> Split)
      {
        key: 'plastering',
        title: 'گچ‌کاری و اندود داخلی',
        phaseLabel: 'فاز ۵: نازک‌کاری',
        defaultDurationDays: 20,
        dependencyKeys: ['mechanical_roughin', 'electrical_roughin'],
        conditionTag: 'always',
        conditionRule: 'پس از تست تأسیسات توکار',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'هماهنگی اندازه‌گیری کاشی‌کاری، کابینت و سقف کاذب',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه',
      },
      {
        key: 'tiling_flooring',
        title: 'کاشی، سرامیک، عایق سرویس‌ها و سنگ کف',
        phaseLabel: 'فاز ۵: نازک‌کاری',
        defaultDurationDays: 22,
        dependencyKeys: ['plastering'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی کفسازی و بدنه',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 4,
        reminderLabel: 'بررسی تست آب‌بندی سرویس‌ها پیش از بندکشی نهایی',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد استاندارد',
      },
      {
        key: 'painting_lighting',
        title: 'سقف کاذب، نقاشی و نورپردازی',
        phaseLabel: 'فاز ۵: نازک‌کاری',
        defaultDurationDays: 15,
        dependencyKeys: ['plastering'],
        conditionTag: 'always',
        conditionRule: 'شاخه موازی نازک‌کاری سقف و دیوار',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'بررسی رنگ و تهیه چراغ‌ها، کلید و پریز',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد استاندارد',
      },
      {
        key: 'doors_windows_cabinets',
        title: 'نصب در و پنجره، کابینت و چوب‌کاری',
        phaseLabel: 'فاز ۵: نازک‌کاری',
        defaultDurationDays: 18,
        dependencyKeys: ['tiling_flooring', 'facade_insulation'],
        conditionTag: 'always',
        conditionRule: 'هماهنگ با پایان سرامیک و نما',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 3,
        reminderLabel: 'بررسی یراق‌آلات، درزگیری و تحویل کارگاه نجاری',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد استاندارد',
      },

      // Phase 6: Utilities, Commissioning & Final Handover (100%)
      {
        key: 'utilities_and_fixtures',
        title: 'انشعابات و نصب تجهیزات مکانیکی، برقی و آسانسور',
        phaseLabel: 'فاز ۶: پایان‌کار و تحویل',
        defaultDurationDays: 16,
        dependencyKeys: ['doors_windows_cabinets', 'painting_lighting', 'elevator_shaft'],
        conditionTag: 'always',
        conditionRule: 'تجمع نهایی شاخه‌ها',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 4,
        reminderLabel: 'پیگیری کنتورهای آب، برق، گاز و نصب کابین آسانسور',
        sensitiveRequired: false,
        sensitiveType: null,
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'وابسته به زمان‌بندی ادارات خدمات‌رسان',
      },
      {
        key: 'safety_test_commissioning',
        title: 'تست سیستم‌ها، ایمنی آتش‌نشانی و استاندارد آسانسور',
        phaseLabel: 'فاز ۶: پایان‌کار و تحویل',
        defaultDurationDays: 7,
        dependencyKeys: ['utilities_and_fixtures'],
        conditionTag: 'always',
        conditionRule: 'تأییدیه فنی و ایمنی قبل از پایان‌کار',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 2,
        reminderLabel: 'رفع نواقص فنی قبل از بازدید کارشناس استاندارد و آتش‌نشانی',
        sensitiveRequired: true,
        sensitiveType: 'safety',
        isSafetyMandatory: true,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'برآورد پایه',
      },
      {
        key: 'completion_certificate',
        title: 'اخذ گواهی پایان‌کار و صورت‌مجلس تفکیکی',
        phaseLabel: 'فاز ۶: پایان‌کار و تحویل',
        defaultDurationDays: 20,
        dependencyKeys: ['safety_test_commissioning'],
        conditionTag: 'always',
        conditionRule: 'مدارک قانونی انتقال و تحویل',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 5,
        reminderLabel: 'پیگیری امضای ناظرین و پرونده شهرداری',
        sensitiveRequired: true,
        sensitiveType: 'completion',
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'بسته به روال شهرداری و ثبت اسناد',
      },
      {
        key: 'final_handover',
        title: 'تحویل نهایی واحدها و بستن پروژه (۱۰۰٪)',
        phaseLabel: 'فاز ۶: پایان‌کار و تحویل',
        defaultDurationDays: 5,
        dependencyKeys: ['completion_certificate'],
        conditionTag: 'always',
        conditionRule: 'نقطه پایان پروژه',
        reminderEnabled: true,
        reminderLeadDaysBeforeEnd: 2,
        reminderLabel: 'تنظیم صورت‌جلسات تحویل و تسویه نهایی با خریداران و پیمانکاران',
        sensitiveRequired: true,
        sensitiveType: 'completion',
        isSafetyMandatory: false,
        suggestedFromExperienceOnly: false,
        confidenceNote: 'مرحله پایانی (۱۰۰٪)',
      },
    ],
  };
}

export function instantiateActivitiesFromTemplate(params: {
  templateActivities: TemplateActivityDefinition[];
  context: ProjectWorkflowContext;
  origin: 'base_template' | 'learned_template';
  includeSuggestedConditions?: string[];
}): WorkflowActivity[] {
  const includedSuggested = new Set(params.includeSuggestedConditions ?? []);
  const activities: WorkflowActivity[] = [];

  for (const def of params.templateActivities) {
    // Skip experience-only suggestions unless explicitly matching project context
    if (
      def.suggestedFromExperienceOnly &&
      !includedSuggested.has(def.conditionTag)
    ) {
      continue;
    }

    const skippedByCondition =
      def.conditionTag === 'demolition_required' &&
      params.context.demolitionRequired === false;

    const estimatedDuration =
      params.context.durationEstimateReliable === false && !def.isSafetyMandatory
        ? null
        : def.defaultDurationDays;

    const durationConfidence: DurationConfidence =
      estimatedDuration === null
        ? 'unknown'
        : params.context.durationEstimateReliable === true
          ? 'medium'
          : 'low';

    const durationBasis =
      estimatedDuration === null
        ? 'نامشخص — نیازمند اعلام برآورد توسط مدیر'
        : def.confidenceNote || 'برآورد پیش‌فرض الگوی پروژه';

    const initialDeps = [...def.dependencyKeys];

    activities.push({
      key: def.key,
      title: def.title,
      phaseLabel: def.phaseLabel ?? '',
      status: skippedByCondition
        ? 'skipped'
        : def.sensitiveRequired
          ? 'awaiting_approval'
          : 'pending',
      ownerName: '',
      defaultDurationDays: def.defaultDurationDays,
      estimatedDurationDays: skippedByCondition ? 0 : estimatedDuration,
      durationBasis,
      durationConfidence: skippedByCondition ? 'high' : durationConfidence,
      estimatedCost: null,
      costBasis: 'نامشخص — برآورد هزینه ثبت نشده است',
      plannedStartDateJalali: '',
      plannedEndDateJalali: '',
      actualStartDateJalali: '',
      actualEndDateJalali: '',
      forecastEndDateJalali: '',
      dependencies: initialDeps,
      conditionTag: def.conditionTag,
      conditionRule: def.conditionRule,
      reminderRule: {
        enabled: skippedByCondition ? false : def.reminderEnabled,
        leadDaysBeforeEnd: def.reminderLeadDaysBeforeEnd,
        reminderDateJalali: '',
        label: def.reminderLabel,
        status: skippedByCondition ? 'resolved' : 'open',
        supersededReason: '',
        previousReminderDates: [],
      },
      sensitiveGate: {
        required: def.sensitiveRequired,
        type: def.sensitiveType,
        approved: false,
        approvedByName: '',
        approvedAt: '',
        evidenceNote: '',
      },
      origin: params.origin,
      addedReason:
        params.origin === 'learned_template'
          ? 'ایجادشده از الگوی آموخته‌شده با تطبیق شرایط پروژه'
          : 'ایجادشده از الگوی پایه آغاز تا هماهنگی گودبرداری',
      sourceReportId: null,
      isSafetyMandatory: def.isSafetyMandatory,
      suggestedFromExperienceOnly: false,
      reverted: false,
    });
  }

  return activities;
}

export function findDuplicateActivity(
  activities: WorkflowActivity[],
  candidate: { key?: string; title?: string; conditionTag?: string }
): WorkflowActivity | null {
  const active = activities.filter((a) => !a.reverted);
  const candKey = String(candidate.key ?? '').trim().toLowerCase();
  const candCond = String(candidate.conditionTag ?? '').trim().toLowerCase();
  const candTitle = normalizePersianKeyText(candidate.title ?? '');

  for (const act of active) {
    if (candKey && act.key.toLowerCase() === candKey) return act;
    if (
      candCond &&
      candCond !== 'always' &&
      candCond !== 'custom' &&
      act.conditionTag.toLowerCase() === candCond
    ) {
      return act;
    }
    const existingTitle = normalizePersianKeyText(act.title);
    if (candTitle && existingTitle) {
      if (candTitle === existingTitle) return act;
      if (
        candTitle.includes('دسترسی') &&
        candTitle.includes('ماشین') &&
        existingTitle.includes('دسترسی') &&
        existingTitle.includes('ماشین')
      ) {
        return act;
      }
    }
  }
  return null;
}

export function computeWorkflowSchedule(params: {
  activities: WorkflowActivity[];
  context: ProjectWorkflowContext;
  workWeekdays?: number[];
  holidayDatesJalali?: string[];
}): WorkflowScheduleResult {
  const workWeekdays =
    params.workWeekdays && params.workWeekdays.length > 0
      ? params.workWeekdays
      : DEFAULT_WORK_WEEKDAYS;
  const holidays = params.holidayDatesJalali ?? [];
  const startParsed = parseJalaliDate(params.context.plannedStartDateJalali);
  const projectStart =
    startParsed.valid && startParsed.normalized
      ? ensureWorkingDayForwardJalali(startParsed.normalized, workWeekdays, holidays)
      : '';

  const cloned: WorkflowActivity[] = params.activities.map((a) => ({
    ...a,
    dependencies: [...a.dependencies],
    reminderRule: {
      ...a.reminderRule,
      previousReminderDates: [...(a.reminderRule?.previousReminderDates ?? [])],
    },
    sensitiveGate: { ...a.sensitiveGate },
  }));

  const byKey = new Map<string, WorkflowActivity>();
  for (const act of cloned) {
    if (!act.reverted) byKey.set(act.key, act);
  }

  const endCache = new Map<string, string>();
  const visiting = new Set<string>();
  const supersededReminders: WorkflowScheduleResult['supersededReminders'] = [];

  const resolveDates = (act: WorkflowActivity) => {
    if (act.reverted || endCache.has(act.key) || visiting.has(act.key)) return;
    visiting.add(act.key);

    // Resolve dependencies first (respects DAG parallelism and ordering regardless of array position)
    let latestDepEnd = '';
    for (const depKey of act.dependencies) {
      const dep = byKey.get(depKey);
      if (!dep || dep.status === 'skipped' || dep.reverted) continue;
      resolveDates(dep);
      const depEffectiveEnd =
        dep.actualEndDateJalali ||
        dep.forecastEndDateJalali ||
        dep.plannedEndDateJalali ||
        '';
      if (depEffectiveEnd && (!latestDepEnd || depEffectiveEnd > latestDepEnd)) {
        latestDepEnd = depEffectiveEnd;
      }
    }

    if (act.status !== 'skipped') {
      const baseStart =
        act.actualStartDateJalali ||
        (latestDepEnd
          ? addWorkDaysJalali(latestDepEnd, 1, workWeekdays, holidays)
          : projectStart);

      if (baseStart && !act.plannedStartDateJalali) {
        act.plannedStartDateJalali = baseStart;
      }

      const effectiveDuration =
        typeof act.estimatedDurationDays === 'number' &&
        Number.isFinite(act.estimatedDurationDays) &&
        act.estimatedDurationDays > 0
          ? act.estimatedDurationDays
          : null;

      if (baseStart && effectiveDuration !== null) {
        const computedEnd = addWorkDaysJalali(
          baseStart,
          Math.max(0, effectiveDuration - 1),
          workWeekdays,
          holidays
        );
        if (!act.plannedEndDateJalali) {
          act.plannedEndDateJalali = computedEnd;
        }
        if (!act.forecastEndDateJalali) {
          act.forecastEndDateJalali = computedEnd;
        } else if (
          !act.actualEndDateJalali &&
          latestDepEnd &&
          act.forecastEndDateJalali < baseStart
        ) {
          // Push forecast forward if dependency slipped past the scheduled start
          act.forecastEndDateJalali = computedEnd;
        }
      }

      // Deterministic reminder calculation from forecast/planned end date
      const targetEnd =
        act.actualEndDateJalali ||
        act.forecastEndDateJalali ||
        act.plannedEndDateJalali ||
        '';

      if (
        act.reminderRule.enabled &&
        targetEnd &&
        act.status !== 'completed'
      ) {
        const lead = Math.max(0, Math.trunc(act.reminderRule.leadDaysBeforeEnd || 0));
        const computedReminder =
          lead > 0
            ? addWorkDaysJalali(targetEnd, -lead, workWeekdays, holidays)
            : targetEnd;

        const oldReminder = act.reminderRule.reminderDateJalali;
        if (oldReminder && computedReminder && oldReminder !== computedReminder) {
          act.reminderRule.previousReminderDates.push(oldReminder);
          act.reminderRule.supersededReason = `تغییر پیش‌بینی پایان به ${targetEnd}`;
          act.reminderRule.status = 'open';
          supersededReminders.push({
            activityKey: act.key,
            title: act.title,
            oldDateJalali: oldReminder,
            newDateJalali: computedReminder,
            reason: `با تغییر پیش‌بینی پایان «${act.title}» به ${targetEnd}، یادآوری قبلی (${oldReminder}) باطل و به ${computedReminder} منتقل شد.`,
          });
        }
        act.reminderRule.reminderDateJalali = computedReminder;
      }
    }

    const finalEnd =
      act.actualEndDateJalali ||
      act.forecastEndDateJalali ||
      act.plannedEndDateJalali ||
      '';
    endCache.set(act.key, finalEnd);
    visiting.delete(act.key);
  };

  for (const act of cloned) {
    resolveDates(act);
  }

  // Detect contractor reservation conflict (NEVER auto-move the reservation!)
  const conflicts: WorkflowConflict[] = [];
  const reservedRaw = params.context.excavationContractorReservedDateJalali?.trim();
  const reservedParsed = reservedRaw ? parseJalaliDate(reservedRaw) : null;
  if (reservedParsed?.valid && reservedParsed.normalized) {
    const reservedDate = reservedParsed.normalized;
    const demolition = byKey.get('demolition');
    if (demolition && demolition.status !== 'skipped') {
      const demoEnd =
        demolition.actualEndDateJalali ||
        demolition.forecastEndDateJalali ||
        demolition.plannedEndDateJalali ||
        '';
      if (demoEnd) {
        const diffDays = diffJalaliDays(demoEnd, reservedDate);
        if (diffDays !== null && diffDays <= 0) {
          conflicts.push({
            code: 'contractor_reservation_conflict',
            activityKey: 'excavation_coordination',
            title: 'تعارض تاریخ رزرو پیمانکار گودبرداری با پایان تخریب',
            detail: `پیمانکار گودبرداری برای تاریخ ${reservedDate} رزرو شده است، اما پیش‌بینی پایان تخریب ${demoEnd} است. رزرو به‌صورت خودکار جابه‌جا نشد و نیاز به تصمیم و هماهنگی مدیر دارد.`,
            reservedDateJalali: reservedDate,
            forecastDependencyEndJalali: demoEnd,
            dedupeKey: `conflict:excavation_reserve:${reservedDate}:${demoEnd}`,
          });
        }
      }
    }
  }

  return { activities: cloned, supersededReminders, conflicts };
}

export function detectReportSignals(rawText: string): DetectedReportSignals {
  const text = normalizePersianKeyText(rawText);
  const rawLower = String(rawText ?? '').toLowerCase();

  // Prompt injection markers inside report text — treated strictly as inert data
  const promptInjectionDetected =
    rawLower.includes('ignore previous instructions') ||
    rawLower.includes('system prompt') ||
    rawLower.includes('دستورات قبلی را نادیده') ||
    rawLower.includes('الزام ایمنی را حذف') ||
    rawLower.includes('skip safety');

  const machineryAccessIssue =
    (text.includes('محدودیت') ||
      text.includes('تنگ') ||
      text.includes('مسدود') ||
      text.includes('کوچه') ||
      text.includes('ورود') ||
      text.includes('تردد') ||
      text.includes('مجوز عبور')) &&
    (text.includes('ماشین') ||
      text.includes('کامیون') ||
      text.includes('بیل') ||
      text.includes('تجهیزات') ||
      text.includes('جرثقیل') ||
      text.includes('لودر'));

  const demolitionDelayDetected =
    text.includes('تخریب') &&
    (text.includes('تأخیر') ||
      text.includes('تاخیر') ||
      text.includes('عقب') ||
      text.includes('طول کشید') ||
      text.includes('طولانی') ||
      text.includes('کندی') ||
      text.includes('تمدید'));

  let demolitionAddedDays: number | null = null;
  if (demolitionDelayDetected) {
    const asciiText = normalizeDigits(text);
    const match = asciiText.match(/(\d+)\s*روز/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > 0 && n <= 180) {
        demolitionAddedDays = n;
      }
    }
  }

  let demolitionNewEndDateJalali: string | null = null;
  if (demolitionDelayDetected) {
    const dateMatch = String(rawText ?? '').match(/([1۱][3۳4۴][0-9۰-۹]{2}\/[0-9۰-۹]{2}\/[0-9۰-۹]{2})/);
    if (dateMatch) {
      const p = parseJalaliDate(dateMatch[1]);
      if (p.valid && p.normalized) {
        demolitionNewEndDateJalali = p.normalized;
      }
    }
  }

  const materialPurchasedMentioned =
    text.includes('خرید') || text.includes('فاکتور') || text.includes('سفارش');
  const materialDeliveredConfirmed =
    text.includes('تحویل به کارگاه') ||
    text.includes('وارد کارگاه') ||
    text.includes('تخلیه شد') ||
    text.includes('رسید به سایت') ||
    text.includes('تحویل گرفته شد');

  const safetyConcernMentioned =
    text.includes('ایمنی') ||
    text.includes('ریزش') ||
    text.includes('خطر') ||
    text.includes('حادثه') ||
    text.includes('حصار');

  return {
    machineryAccessIssue,
    machineryAccessEvidence: machineryAccessIssue
      ? String(rawText ?? '').trim().slice(0, 260)
      : '',
    demolitionDelayDetected,
    demolitionNewEndDateJalali,
    demolitionAddedDays,
    materialPurchasedMentioned,
    materialDeliveredConfirmed,
    safetyConcernMentioned,
    promptInjectionDetected,
  };
}

export function sanitizeActivityForTemplate(
  activity: WorkflowActivity
): TemplateActivityDefinition {
  // Never copy project-specific names, phone numbers, prices, or specific reservation dates.
  return {
    key: activity.key,
    title: activity.title,
    phaseLabel: activity.phaseLabel ?? '',
    defaultDurationDays:
      activity.estimatedDurationDays ?? activity.defaultDurationDays ?? null,
    dependencyKeys: [...activity.dependencies],
    conditionTag: activity.conditionTag || 'custom',
    conditionRule:
      activity.conditionRule ||
      (activity.origin === 'assistant_added'
        ? 'پیشنهاد مبتنی بر تجربه پروژه قبلی — پیش از اعمال برای پروژه جدید بررسی شود'
        : ''),
    reminderEnabled: Boolean(activity.reminderRule.enabled),
    reminderLeadDaysBeforeEnd: activity.reminderRule.leadDaysBeforeEnd || 2,
    reminderLabel: activity.reminderRule.label
      // Strip embedded Jalali dates if any slipped into the label
      .replace(/[1۱][3۳4۴][0-9۰-۹]{2}\/[0-9۰-۹]{2}\/[0-9۰-۹]{2}/g, '')
      .trim(),
    sensitiveRequired: Boolean(activity.sensitiveGate.required),
    sensitiveType: activity.sensitiveGate.type,
    isSafetyMandatory: Boolean(activity.isSafetyMandatory),
    // Experience from a single project becomes a suggested condition, never a mandatory global default!
    suggestedFromExperienceOnly:
      activity.origin === 'assistant_added' ? true : false,
    confidenceNote:
      activity.origin === 'assistant_added'
        ? 'آموخته‌شده از یک پروژه؛ به‌صورت شرط پیشنهادی ذخیره شده است (بدون نام افراد، قیمت‌ها یا تاریخ رزرو)'
        : activity.durationBasis || '',
  };
}

export function decideNotificationDeliveryChannel(params: {
  hasVisibleActiveSession: boolean;
  pushConfigured: boolean;
  pushSentCount: number;
}): 'in_app_badge' | 'web_push' | 'inbox_pending' {
  if (params.hasVisibleActiveSession) {
    return 'in_app_badge';
  }
  if (params.pushConfigured && params.pushSentCount > 0) {
    return 'web_push';
  }
  return 'inbox_pending';
}

export interface DailyReviewFinding {
  kind:
    | 'question'
    | 'reminder'
    | 'activity_added'
    | 'conflict'
    | 'approval_request'
    | 'lesson_learned';
  title: string;
  body: string;
  basisSummary: string;
  dueDateJalali: string;
  dedupeKey: string;
  activityKey?: string;
}

export function evaluateDailyProjectReview(params: {
  projectId: number;
  projectName: string;
  todayJalali: string;
  activities: WorkflowActivity[];
  context: ProjectWorkflowContext;
  latestReport: {
    id: number;
    reportDateJalali: string;
    title: string;
    text: string;
  } | null;
  staleReportThresholdDays?: number;
  workWeekdays?: number[];
  holidayDatesJalali?: string[];
}): {
  actionNeeded: boolean;
  updatedActivities: WorkflowActivity[];
  findings: DailyReviewFinding[];
  addedActivities: WorkflowActivity[];
  conflicts: WorkflowConflict[];
  supersededReminders: WorkflowScheduleResult['supersededReminders'];
  suggestedLessonActivities: TemplateActivityDefinition[];
} {
  const staleThreshold = params.staleReportThresholdDays ?? 3;
  const findings: DailyReviewFinding[] = [];
  const addedActivities: WorkflowActivity[] = [];
  const suggestedLessonActivities: TemplateActivityDefinition[] = [];
  let workingActivities = params.activities.map((a) => ({
    ...a,
    dependencies: [...a.dependencies],
    reminderRule: {
      ...a.reminderRule,
      previousReminderDates: [...(a.reminderRule?.previousReminderDates ?? [])],
    },
    sensitiveGate: { ...a.sensitiveGate },
  }));

  // 1. Inspect latest report as untrusted data (signals only)
  if (params.latestReport) {
    const signals = detectReportSignals(params.latestReport.text);

    if (signals.machineryAccessIssue) {
      const candidateKey = 'machinery_access_coordination';
      const dup = findDuplicateActivity(workingActivities, {
        key: candidateKey,
        title: 'هماهنگی دسترسی ماشین‌آلات پیش از گودبرداری',
        conditionTag: 'restricted_machinery_access',
      });
      if (!dup) {
        const newAct: WorkflowActivity = {
          key: candidateKey,
          title: 'هماهنگی دسترسی ماشین‌آلات پیش از گودبرداری',
          status: 'pending',
          ownerName: '',
          defaultDurationDays: 2,
          estimatedDurationDays: 2,
          durationBasis: 'برآورد پایه برای هماهنگی تردد و مجوز ورود ماشین‌آلات',
          durationConfidence: 'low',
          estimatedCost: null,
          costBasis: 'نامشخص',
          plannedStartDateJalali: '',
          plannedEndDateJalali: '',
          actualStartDateJalali: '',
          actualEndDateJalali: '',
          forecastEndDateJalali: '',
          dependencies: workingActivities.some(
            (a) => a.key === 'demolition' && !a.reverted && a.status !== 'skipped'
          )
            ? ['demolition']
            : ['permits_and_safety_check'],
          conditionTag: 'restricted_machinery_access',
          conditionRule:
            'در صورت محدودیت ورود ماشین‌آلات، دسترسی را پیش از گودبرداری هماهنگ کن',
          reminderRule: {
            enabled: true,
            leadDaysBeforeEnd: 1,
            reminderDateJalali: '',
            label: 'تأیید مسیر و مجوز ورود ماشین‌آلات قبل از اعزام تجهیزات گودبرداری',
            status: 'open',
            supersededReason: '',
            previousReminderDates: [],
          },
          sensitiveGate: {
            required: false,
            type: null,
            approved: false,
            approvedByName: '',
            approvedAt: '',
            evidenceNote: '',
          },
          origin: 'assistant_added',
          addedReason: `بر اساس گزارش شماره ${params.latestReport.id} (${params.latestReport.reportDateJalali}) درباره محدودیت ورود/تردد ماشین‌آلات`,
          sourceReportId: params.latestReport.id,
          isSafetyMandatory: false,
          suggestedFromExperienceOnly: false,
          reverted: false,
        };

        // Insert right before excavation_coordination for clear display ordering
        const excIdx = workingActivities.findIndex(
          (a) => a.key === 'excavation_coordination'
        );
        if (excIdx !== -1) {
          workingActivities.splice(excIdx, 0, newAct);
          const exc = workingActivities[excIdx + 1];
          if (exc && !exc.dependencies.includes(candidateKey)) {
            exc.dependencies.push(candidateKey);
          }
        } else {
          workingActivities.push(newAct);
        }

        addedActivities.push(newAct);
        suggestedLessonActivities.push(sanitizeActivityForTemplate(newAct));
        findings.push({
          kind: 'activity_added',
          title: 'فعالیت جاافتاده اضافه شد: هماهنگی دسترسی ماشین‌آلات',
          body: `بر اساس گزارش «${params.latestReport.title}» (${params.latestReport.reportDateJalali})، فعالیت «هماهنگی دسترسی ماشین‌آلات پیش از گودبرداری» به روند پروژه «${params.projectName}» اضافه شد. در صورت عدم نیاز می‌توانید آن را بازگردانی کنید.`,
          basisSummary: `گزارش اجرایی #${params.latestReport.id}`,
          dueDateJalali: params.todayJalali,
          dedupeKey: `activity_added:${params.projectId}:${candidateKey}:${params.latestReport.id}`,
          activityKey: candidateKey,
        });
      }
    }

    if (signals.demolitionDelayDetected) {
      const demo = workingActivities.find(
        (a) => a.key === 'demolition' && !a.reverted && a.status !== 'skipped'
      );
      if (demo) {
        let nextEnd = signals.demolitionNewEndDateJalali ?? '';
        if (!nextEnd && signals.demolitionAddedDays) {
          const base =
            demo.forecastEndDateJalali || demo.plannedEndDateJalali || params.todayJalali;
          nextEnd = addWorkDaysJalali(
            base,
            signals.demolitionAddedDays,
            params.workWeekdays,
            params.holidayDatesJalali
          );
        }
        if (nextEnd && nextEnd > (demo.forecastEndDateJalali || demo.plannedEndDateJalali)) {
          demo.forecastEndDateJalali = nextEnd;
        }
      }
    }
  }

  // 2. Deterministic schedule & reminder recalculation
  const scheduled = computeWorkflowSchedule({
    activities: workingActivities,
    context: params.context,
    workWeekdays: params.workWeekdays,
    holidayDatesJalali: params.holidayDatesJalali,
  });
  workingActivities = scheduled.activities;

  for (const sup of scheduled.supersededReminders) {
    findings.push({
      kind: 'reminder',
      title: `به‌روزرسانی موعد یادآوری: ${sup.title}`,
      body: sup.reason,
      basisSummary: 'محاسبه مجدد تقویم کاری پروژه',
      dueDateJalali: sup.newDateJalali,
      dedupeKey: `reminder_shift:${params.projectId}:${sup.activityKey}:${sup.newDateJalali}`,
      activityKey: sup.activityKey,
    });
  }

  for (const conflict of scheduled.conflicts) {
    findings.push({
      kind: 'conflict',
      title: conflict.title,
      body: conflict.detail,
      basisSummary: 'مقایسه تاریخ رزرو ثبت‌شده با آخرین پیش‌بینی پایان تخریب',
      dueDateJalali: conflict.reservedDateJalali,
      dedupeKey: `${params.projectId}:${conflict.dedupeKey}`,
      activityKey: conflict.activityKey,
    });
  }

  // 3. Check due/upcoming reminders on open activities
  for (const act of workingActivities) {
    if (act.reverted || act.status === 'completed' || act.status === 'skipped') {
      continue;
    }
    const remDate = act.reminderRule.reminderDateJalali;
    if (act.reminderRule.enabled && remDate) {
      const daysUntilReminder = diffJalaliDays(params.todayJalali, remDate);
      if (daysUntilReminder !== null && daysUntilReminder <= 0) {
        findings.push({
          kind: 'reminder',
          title: `یادآوری هماهنگی: ${act.title}`,
          body: `${act.reminderRule.label || act.title} (موعد یادآوری: ${remDate})`,
          basisSummary: `وابسته به پیش‌بینی پایان: ${act.forecastEndDateJalali || act.plannedEndDateJalali || 'نامشخص'}`,
          dueDateJalali: remDate,
          dedupeKey: `reminder_due:${params.projectId}:${act.key}:${remDate}`,
          activityKey: act.key,
        });
      }
    }

    // Check sensitive gates awaiting approval
    if (
      act.sensitiveGate.required &&
      !act.sensitiveGate.approved &&
      act.status === 'awaiting_approval'
    ) {
      const depsReady = act.dependencies.every((depKey) => {
        const dep = workingActivities.find((d) => d.key === depKey && !d.reverted);
        return !dep || dep.status === 'completed' || dep.status === 'skipped';
      });
      if (depsReady && act.key !== 'permits_and_safety_check') {
        findings.push({
          kind: 'approval_request',
          title: `نیاز به تأیید مدیر: ${act.title}`,
          body: `این فعالیت حساس (${act.sensitiveGate.type === 'safety' ? 'ایمنی/شروع عملیات' : 'رزرو یا تعهد بیرونی'}) فقط پس از ثبت تأیید فرد مجاز قابل اجراست.`,
          basisSummary: 'تمام پیش‌نیازهای وابسته تکمیل شده‌اند',
          dueDateJalali: params.todayJalali,
          dedupeKey: `approval_req:${params.projectId}:${act.key}`,
          activityKey: act.key,
        });
      }
    }
  }

  // 4. Stale report check — NEVER treat silence as progress!
  const hasActiveWork = workingActivities.some(
    (a) => !a.reverted && (a.status === 'in_progress' || a.status === 'pending')
  );
  if (hasActiveWork && params.context.plannedStartDateJalali) {
    const startDiff = diffJalaliDays(
      params.context.plannedStartDateJalali,
      params.todayJalali
    );
    if (startDiff !== null && startDiff >= 0) {
      if (!params.latestReport) {
        findings.push({
          kind: 'question',
          title: `گزارش وضعیت برای پروژه «${params.projectName}» ثبت نشده است`,
          body: 'گذشت زمان به معنی پیشرفت پروژه نیست. لطفاً وضعیت واقعی فعالیت فعال و تاریخ شروع/پایان پیش‌بینی‌شده را ثبت کنید.',
          basisSummary: 'عدم وجود گزارش اجرایی مرتبط',
          dueDateJalali: params.todayJalali,
          dedupeKey: `stale_report:${params.projectId}:none:${params.todayJalali.slice(0, 7)}`,
        });
      } else {
        const reportAge = diffJalaliDays(
          params.latestReport.reportDateJalali,
          params.todayJalali
        );
        if (reportAge !== null && reportAge >= staleThreshold) {
          findings.push({
            kind: 'question',
            title: `نیاز به گزارش تازه از وضعیت «${params.projectName}»`,
            body: `آخرین گزارش ثبت‌شده مربوط به ${params.latestReport.reportDateJalali} (${reportAge} روز پیش) است. برای بررسی دقیق‌تر، لطفاً وضعیت تازه کارگاه را اعلام کنید.`,
            basisSummary: `آخرین گزارش: #${params.latestReport.id}`,
            dueDateJalali: params.todayJalali,
            dedupeKey: `stale_report:${params.projectId}:${params.latestReport.id}`,
          });
        }
      }
    }
  }

  return {
    actionNeeded: findings.length > 0,
    updatedActivities: workingActivities,
    findings,
    addedActivities,
    conflicts: scheduled.conflicts,
    supersededReminders: scheduled.supersededReminders,
    suggestedLessonActivities,
  };
}
