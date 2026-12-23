import { addDaysToJalali, diffJalaliDays, parseJalaliDate, toPersianDigits } from './jalali';
import type { WorkflowActivity } from './executiveAssistant';

export type MaterialRequirementStatus =
  | 'needed'
  | 'partially_allocated'
  | 'allocated'
  | 'ordered'
  | 'consumed'
  | 'cancelled';

export type MaterialSource = 'manual' | 'ai';

export type MaterialAlarmSeverity = 'overdue' | 'urgent' | 'soon' | 'ok';

export interface WarehouseMaterialLike {
  id: number;
  name: string;
  category: string;
  unit: string;
  totalQuantity: number;
  location: string;
  unitEstimatedPrice: number | null;
  notes: string;
  source: MaterialSource;
}

export interface ProjectMaterialRequirementLike {
  id: number;
  projectId: number;
  projectName: string;
  materialId: number | null;
  materialName: string;
  category: string;
  unit: string;
  requiredQuantity: number;
  allocatedQuantity: number;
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
}

export interface MaterialAllocationBreakdown {
  requirementId: number;
  projectId: number;
  projectName: string;
  processStepTitle: string;
  allocatedQuantity: number;
  neededByDateJalali: string;
  status: MaterialRequirementStatus;
}

export interface MaterialAvailabilityResult {
  totalQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  allocations: MaterialAllocationBreakdown[];
}

export interface RequirementAlarmEvaluation {
  shortageQuantity: number;
  alarmDateJalali: string;
  daysUntilNeeded: number | null;
  daysUntilAlarm: number | null;
  isAlarmDue: boolean;
  severity: MaterialAlarmSeverity;
  headline: string;
}

export interface SuggestedMaterialPlan {
  materialName: string;
  category: string;
  unit: string;
  requiredQuantity: number;
  processStepKey: string;
  processStepTitle: string;
  neededByDateJalali: string;
  alarmLeadDays: number;
  alarmDateJalali: string;
  aiSuggestionNote: string;
  matchedMaterialId: number | null;
}

export const MATERIAL_CATEGORIES = [
  'آهن‌آلات',
  'مصالح پایه (سیمان، شن، ماسه)',
  'بلوک و دیوارچینی',
  'تأسیسات مکانیکی و لوله‌کشی',
  'تأسیسات برقی و روشنایی',
  'عایق و قیرگونی',
  'نازک‌کاری، گچ و سیمانکاری',
  'کاشی، سرامیک و سنگ',
  'درب، پنجره و یراق‌آلات',
  'رنگ و پوشش نهایی',
  'سایر مصالح',
] as const;

export const MATERIAL_UNITS = [
  'کیلوگرم',
  'تن',
  'کیسه',
  'عدد',
  'متر',
  'متر مربع',
  'متر مکعب',
  'شاخه',
  'بسته',
  'لیتر',
  'ست',
] as const;

export const DEFAULT_ALARM_LEAD_DAYS = 5;

export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

export function normalizeMaterialKey(raw: string): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\u200c/g, ' ')
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/\s+/g, ' ');
}

export function isActiveReservationStatus(status: MaterialRequirementStatus): boolean {
  return status !== 'cancelled' && status !== 'consumed';
}

export function computeAlarmDateJalali(
  neededByDateJalali: string,
  alarmLeadDays: number
): string {
  const parsed = parseJalaliDate(neededByDateJalali);
  if (!parsed.valid || !parsed.normalized) return '';
  const lead = Math.max(0, Math.min(180, Math.trunc(Number(alarmLeadDays) || 0)));
  return addDaysToJalali(parsed.normalized, -lead) ?? parsed.normalized;
}

export function deriveRequirementStatus(params: {
  requiredQuantity: number;
  allocatedQuantity: number;
  currentStatus?: MaterialRequirementStatus;
}): MaterialRequirementStatus {
  const curr = params.currentStatus;
  if (curr === 'consumed' || curr === 'cancelled') {
    return curr;
  }
  const req = Math.max(0, Number(params.requiredQuantity) || 0);
  const alloc = Math.max(0, Number(params.allocatedQuantity) || 0);

  if (req > 0 && alloc >= req) {
    return 'allocated';
  }
  if (curr === 'ordered') {
    return 'ordered';
  }
  if (alloc > 0) {
    return 'partially_allocated';
  }
  return 'needed';
}

export function computeMaterialAvailability(
  material: Pick<WarehouseMaterialLike, 'id' | 'totalQuantity'>,
  allRequirements: ProjectMaterialRequirementLike[]
): MaterialAvailabilityResult {
  const totalQuantity = Math.max(0, roundQty(material.totalQuantity));
  const allocations: MaterialAllocationBreakdown[] = [];
  let reservedRaw = 0;

  for (const req of allRequirements) {
    if (req.materialId !== material.id) continue;
    if (!isActiveReservationStatus(req.status)) continue;
    const qty = Math.max(0, roundQty(req.allocatedQuantity));
    if (qty <= 0) continue;
    reservedRaw += qty;
    allocations.push({
      requirementId: req.id,
      projectId: req.projectId,
      projectName: req.projectName,
      processStepTitle: req.processStepTitle,
      allocatedQuantity: qty,
      neededByDateJalali: req.neededByDateJalali,
      status: req.status,
    });
  }

  const reservedQuantity = roundQty(reservedRaw);
  const availableQuantity = Math.max(0, roundQty(totalQuantity - reservedQuantity));

  return {
    totalQuantity,
    reservedQuantity,
    availableQuantity,
    allocations,
  };
}

export function validateAllocationAmount(params: {
  materialTotalQuantity: number;
  materialId: number;
  allRequirements: ProjectMaterialRequirementLike[];
  excludeRequirementId?: number | null;
  requiredQuantity: number;
  nextAllocatedQuantity: number;
}): {
  valid: boolean;
  availableBeforeThis: number;
  clampedAllocation?: number;
  error?: string;
} {
  const reqQty = roundQty(params.requiredQuantity);
  const nextAlloc = roundQty(params.nextAllocatedQuantity);

  if (nextAlloc < 0) {
    return {
      valid: false,
      availableBeforeThis: 0,
      error: 'مقدار تخصیص‌یافته نمی‌تواند منفی باشد.',
    };
  }

  let reservedByOthers = 0;
  for (const req of params.allRequirements) {
    if (req.materialId !== params.materialId) continue;
    if (!isActiveReservationStatus(req.status)) continue;
    if (
      params.excludeRequirementId &&
      req.id === params.excludeRequirementId
    ) {
      continue;
    }
    reservedByOthers += Math.max(0, roundQty(req.allocatedQuantity));
  }

  const totalQty = Math.max(0, roundQty(params.materialTotalQuantity));
  const availableBeforeThis = Math.max(0, roundQty(totalQty - reservedByOthers));

  if (nextAlloc > reqQty && reqQty > 0) {
    return {
      valid: false,
      availableBeforeThis,
      error: `مقدار تخصیص (${toPersianDigits(nextAlloc)}) نمی‌تواند بیشتر از مقدار نیاز پروژه (${toPersianDigits(reqQty)}) باشد.`,
    };
  }

  if (nextAlloc > availableBeforeThis) {
    return {
      valid: false,
      availableBeforeThis,
      error: `موجودی آزاد انبار کافی نیست. کل موجودی ${toPersianDigits(totalQty)} و مقدار رزروشده برای پروژه‌های دیگر ${toPersianDigits(roundQty(reservedByOthers))} است (آزاد: ${toPersianDigits(availableBeforeThis)}).`,
    };
  }

  return {
    valid: true,
    availableBeforeThis,
    clampedAllocation: nextAlloc,
  };
}

export function evaluateRequirementAlarm(
  req: Pick<
    ProjectMaterialRequirementLike,
    | 'materialName'
    | 'unit'
    | 'requiredQuantity'
    | 'allocatedQuantity'
    | 'neededByDateJalali'
    | 'alarmLeadDays'
    | 'alarmDateJalali'
    | 'status'
  >,
  todayJalali: string
): RequirementAlarmEvaluation {
  const shortageQuantity = Math.max(
    0,
    roundQty(req.requiredQuantity - req.allocatedQuantity)
  );
  const alarmDateJalali =
    req.alarmDateJalali ||
    computeAlarmDateJalali(req.neededByDateJalali, req.alarmLeadDays);

  if (
    req.status === 'cancelled' ||
    req.status === 'consumed' ||
    req.status === 'allocated' ||
    shortageQuantity <= 0
  ) {
    return {
      shortageQuantity: req.status === 'allocated' || req.status === 'consumed' ? 0 : shortageQuantity,
      alarmDateJalali,
      daysUntilNeeded: req.neededByDateJalali
        ? diffJalaliDays(todayJalali, req.neededByDateJalali)
        : null,
      daysUntilAlarm: alarmDateJalali
        ? diffJalaliDays(todayJalali, alarmDateJalali)
        : null,
      isAlarmDue: false,
      severity: 'ok',
      headline:
        req.status === 'consumed'
          ? 'مصرف‌شده'
          : req.status === 'cancelled'
            ? 'لغوشده'
            : 'تأمین‌شده و رزروشده',
    };
  }

  const daysUntilNeeded = req.neededByDateJalali
    ? diffJalaliDays(todayJalali, req.neededByDateJalali)
    : null;
  const daysUntilAlarm = alarmDateJalali
    ? diffJalaliDays(todayJalali, alarmDateJalali)
    : null;

  if (daysUntilNeeded !== null && daysUntilNeeded < 0) {
    return {
      shortageQuantity,
      alarmDateJalali,
      daysUntilNeeded,
      daysUntilAlarm,
      isAlarmDue: req.status !== 'ordered',
      severity: 'overdue',
      headline: `${toPersianDigits(Math.abs(daysUntilNeeded))} روز از موعد نیاز گذشته است`,
    };
  }

  if (daysUntilNeeded !== null && daysUntilNeeded <= 2) {
    return {
      shortageQuantity,
      alarmDateJalali,
      daysUntilNeeded,
      daysUntilAlarm,
      isAlarmDue: req.status !== 'ordered',
      severity: 'urgent',
      headline:
        daysUntilNeeded === 0
          ? 'امروز موعد نیاز به این مصالح است'
          : `تنها ${toPersianDigits(daysUntilNeeded)} روز تا موعد نیاز باقی است`,
    };
  }

  if (daysUntilAlarm !== null && daysUntilAlarm <= 0) {
    return {
      shortageQuantity,
      alarmDateJalali,
      daysUntilNeeded,
      daysUntilAlarm,
      isAlarmDue: req.status !== 'ordered',
      severity: 'soon',
      headline:
        daysUntilNeeded !== null
          ? `زمان هشدار تأمین رسیده (${toPersianDigits(daysUntilNeeded)} روز تا نیاز)`
          : 'زمان هشدار تأمین رسیده است',
    };
  }

  return {
    shortageQuantity,
    alarmDateJalali,
    daysUntilNeeded,
    daysUntilAlarm,
    isAlarmDue: false,
    severity: 'ok',
    headline:
      daysUntilNeeded !== null
        ? `${toPersianDigits(daysUntilNeeded)} روز تا موعد نیاز`
        : 'تاریخ نیاز ثبت نشده',
  };
}

const STEP_MATERIAL_BLUEPRINTS: Array<{
  keywords: string[];
  materials: Array<{
    name: string;
    category: string;
    unit: string;
    qtyPerSqm?: number;
    defaultQty: number;
    leadDays: number;
    note: string;
  }>;
}> = [
  {
    keywords: ['گودبرداری', 'تجهیز کارگاه', 'تخریب', 'حصار'],
    materials: [
      {
        name: 'ورق گالوانیزه و تخته برای حصار کارگاه',
        category: 'سایر مصالح',
        unit: 'شاخه',
        defaultQty: 30,
        leadDays: 5,
        note: 'برای ایمن‌سازی و حصارکشی اطراف کارگاه پیش از شروع عملیات',
      },
      {
        name: 'سیم آرماتوربندی و گچ علامت‌گذاری',
        category: 'مصالح پایه (سیمان، شن، ماسه)',
        unit: 'کیسه',
        defaultQty: 15,
        leadDays: 4,
        note: 'برای خط‌کشی و آماده‌سازی پیاده‌سازی نقشه',
      },
    ],
  },
  {
    keywords: ['فونداسیون', 'پی', 'بتن‌ریزی', 'مگر', 'آرماتور', 'سازه'],
    materials: [
      {
        name: 'میلگرد آجدار (سایز ۱۴ تا ۱۸)',
        category: 'آهن‌آلات',
        unit: 'تن',
        qtyPerSqm: 0.035,
        defaultQty: 6,
        leadDays: 7,
        note: 'برآورد اولیه آرماتوربندی فونداسیون و سازه (بر اساس متراژ پروژه)',
      },
      {
        name: 'بتن آماده (عیار ۳۵۰)',
        category: 'مصالح پایه (سیمان، شن، ماسه)',
        unit: 'متر مکعب',
        qtyPerSqm: 0.22,
        defaultQty: 45,
        leadDays: 5,
        note: 'هماهنگی بچینگ و رزرو پمپ بتن پیش از روز بتن‌ریزی',
      },
      {
        name: 'سیمان تیپ ۲',
        category: 'مصالح پایه (سیمان، شن، ماسه)',
        unit: 'کیسه',
        defaultQty: 120,
        leadDays: 5,
        note: 'سیمان مورد نیاز برای بتن مگر و کارهای تکمیلی پی',
      },
    ],
  },
  {
    keywords: ['اسکلت', 'ستون', 'سقف', 'تیرچه', 'یونولیت'],
    materials: [
      {
        name: 'تیرچه و بلوک سقفی / یونولیت',
        category: 'بلوک و دیوارچینی',
        unit: 'عدد',
        defaultQty: 450,
        leadDays: 7,
        note: 'مصالح اجرای سقف طبقات اسکلت',
      },
      {
        name: 'میلگرد حرارتی و خاموت',
        category: 'آهن‌آلات',
        unit: 'کیلوگرم',
        defaultQty: 1200,
        leadDays: 6,
        note: 'برای اجرای سقف و تقویت اتصالات سازه‌ای',
      },
    ],
  },
  {
    keywords: ['دیوارچینی', 'تیغه', 'سفت‌کاری', 'بلوک', 'آجر'],
    materials: [
      {
        name: 'بلوک سبک هبلکس / سفال دیواری',
        category: 'بلوک و دیوارچینی',
        unit: 'عدد',
        qtyPerSqm: 9,
        defaultQty: 2500,
        leadDays: 6,
        note: 'برای اجرای دیوارهای پیرامونی و تیغه‌های داخلی',
      },
      {
        name: 'ماسه شسته و سیمان تیپ ۲',
        category: 'مصالح پایه (سیمان، شن، ماسه)',
        unit: 'کیسه',
        defaultQty: 180,
        leadDays: 5,
        note: 'ملات مورد نیاز برای دیوارچینی و سفت‌کاری',
      },
    ],
  },
  {
    keywords: ['تأسیسات', 'مکانیکی', 'لوله‌کشی', 'آب و فاضلاب', 'گرمایش'],
    materials: [
      {
        name: 'لوله و اتصالات آب و فاضلاب (پلی‌پروپیلن / پوش‌فیت)',
        category: 'تأسیسات مکانیکی و لوله‌کشی',
        unit: 'بسته',
        defaultQty: 40,
        leadDays: 6,
        note: 'مجموعه لوله و اتصالات اصلی برای زیرکار تأسیسات مکانیکی',
      },
      {
        name: 'کلکتور و شیرآلات زیرکار',
        category: 'تأسیسات مکانیکی و لوله‌کشی',
        unit: 'ست',
        defaultQty: 10,
        leadDays: 7,
        note: 'تجهیزات تقسیم آب و گرمایش پیش از کف‌سازی',
      },
    ],
  },
  {
    keywords: ['برق', 'سیم‌کشی', 'تابلو', 'برق‌کشی'],
    materials: [
      {
        name: 'لوله برق خرطومی و قوطی کلید و پریز',
        category: 'تأسیسات برقی و روشنایی',
        unit: 'بسته',
        defaultQty: 25,
        leadDays: 5,
        note: 'لوله‌گذاری زیرکار برق قبل از گچ‌کاری',
      },
      {
        name: 'سیم و کابل افشان (۱.۵ و ۲.۵)',
        category: 'تأسیسات برقی و روشنایی',
        unit: 'بسته',
        defaultQty: 30,
        leadDays: 6,
        note: 'سیم‌کشی روشنایی و پریز طبقات',
      },
    ],
  },
  {
    keywords: ['عایق', 'ایزوگام', 'قیرگونی', 'بام'],
    materials: [
      {
        name: 'رول ایزوگام فویل‌دار و پرایمر',
        category: 'عایق و قیرگونی',
        unit: 'عدد',
        defaultQty: 45,
        leadDays: 5,
        note: 'عایق‌کاری رطوبتی سرویس‌ها و پشت‌بام',
      },
    ],
  },
  {
    keywords: ['گچ', 'نازک‌کاری', 'پلاستر', 'سفیدکاری'],
    materials: [
      {
        name: 'گچ خاک و گچ سفید (پرداخت)',
        category: 'نازک‌کاری، گچ و سیمانکاری',
        unit: 'کیسه',
        defaultQty: 220,
        leadDays: 5,
        note: 'برای اجرای آستر و رویه گچ‌کاری واحدها',
      },
    ],
  },
  {
    keywords: ['کاشی', 'سرامیک', 'سنگ', 'کف‌سازی', 'نما'],
    materials: [
      {
        name: 'کاشی و سرامیک کف و سرویس‌ها',
        category: 'کاشی، سرامیک و سنگ',
        unit: 'متر مربع',
        qtyPerSqm: 0.9,
        defaultQty: 180,
        leadDays: 8,
        note: 'سفارش زودتر به‌علت نیاز به انتخاب طرح و زمان تحویل کارخانه',
      },
      {
        name: 'چسب کاشی و پودر بندکشی',
        category: 'کاشی، سرامیک و سنگ',
        unit: 'کیسه',
        defaultQty: 60,
        leadDays: 5,
        note: 'مصالح نصب سرامیک و سنگ',
      },
    ],
  },
  {
    keywords: ['درب', 'پنجره', 'upvc', 'آلومینیوم', 'کابینت'],
    materials: [
      {
        name: 'چهارچوب و پروفیل پنجره دوجداره',
        category: 'درب، پنجره و یراق‌آلات',
        unit: 'عدد',
        defaultQty: 24,
        leadDays: 10,
        note: 'زمان ساخت کارگاهی و سفارش پنجره نیازمند هشدار زودهنگام است',
      },
    ],
  },
  {
    keywords: ['نقاشی', 'رنگ', 'تحویل'],
    materials: [
      {
        name: 'رنگ پلاستیک / آکریلیک و بتونه',
        category: 'رنگ و پوشش نهایی',
        unit: 'لیتر',
        defaultQty: 120,
        leadDays: 5,
        note: 'آماده‌سازی و رنگ‌آمیزی نهایی واحدها و مشاعات',
      },
    ],
  },
];

function matchStockMaterialId(
  name: string,
  stockMaterials: Array<{ id: number; name: string }>
): number | null {
  const norm = normalizeMaterialKey(name);
  if (!norm) return null;
  for (const s of stockMaterials) {
    const sn = normalizeMaterialKey(s.name);
    if (sn === norm) return s.id;
  }
  const firstToken = norm.split(' ')[0];
  if (firstToken && firstToken.length >= 4) {
    for (const s of stockMaterials) {
      const sn = normalizeMaterialKey(s.name);
      if (sn.includes(firstToken) || norm.includes(sn)) return s.id;
    }
  }
  return null;
}

export function buildDeterministicMaterialSuggestions(params: {
  areaSqm: number | null;
  activities: WorkflowActivity[];
  existingRequirements: Array<{
    materialName: string;
    processStepKey: string | null;
    status: MaterialRequirementStatus;
  }>;
  stockMaterials: Array<{ id: number; name: string }>;
  todayJalali: string;
  maxNewItems?: number;
}): SuggestedMaterialPlan[] {
  const maxNewItems = params.maxNewItems ?? 8;
  const existingPairs = new Set<string>();
  for (const req of params.existingRequirements) {
    if (req.status === 'cancelled') continue;
    existingPairs.add(
      `${req.processStepKey ?? ''}::${normalizeMaterialKey(req.materialName)}`
    );
  }

  const upcomingActivities = params.activities
    .filter(
      (a) =>
        !a.reverted &&
        a.status !== 'completed' &&
        a.status !== 'skipped'
    )
    .sort((a, b) => {
      const aDate = a.plannedStartDateJalali || '9999/99/99';
      const bDate = b.plannedStartDateJalali || '9999/99/99';
      return aDate.localeCompare(bDate);
    });

  const results: SuggestedMaterialPlan[] = [];
  let fallbackOffsetDays = 7;

  for (const act of upcomingActivities) {
    if (results.length >= maxNewItems) break;
    const stepText = `${act.title} ${act.phaseLabel ?? ''}`.toLowerCase();

    for (const bp of STEP_MATERIAL_BLUEPRINTS) {
      if (!bp.keywords.some((kw) => stepText.includes(kw.toLowerCase()))) {
        continue;
      }

      for (const mat of bp.materials) {
        if (results.length >= maxNewItems) break;
        const pairKey = `${act.key}::${normalizeMaterialKey(mat.name)}`;
        if (existingPairs.has(pairKey)) continue;

        const baseDateParsed = parseJalaliDate(act.plannedStartDateJalali || '');
        const neededByDateJalali =
          baseDateParsed.valid && baseDateParsed.normalized
            ? baseDateParsed.normalized
            : addDaysToJalali(params.todayJalali, fallbackOffsetDays) ??
              params.todayJalali;
        if (!baseDateParsed.valid) {
          fallbackOffsetDays += 5;
        }

        const alarmLeadDays = mat.leadDays;
        const alarmDateJalali = computeAlarmDateJalali(
          neededByDateJalali,
          alarmLeadDays
        );

        const computedQty =
          params.areaSqm && params.areaSqm > 0 && mat.qtyPerSqm
            ? Math.max(1, Math.ceil(params.areaSqm * mat.qtyPerSqm))
            : mat.defaultQty;

        results.push({
          materialName: mat.name,
          category: mat.category,
          unit: mat.unit,
          requiredQuantity: roundQty(computedQty),
          processStepKey: act.key,
          processStepTitle: act.title,
          neededByDateJalali,
          alarmLeadDays,
          alarmDateJalali,
          aiSuggestionNote: mat.note,
          matchedMaterialId: matchStockMaterialId(
            mat.name,
            params.stockMaterials
          ),
        });
        existingPairs.add(pairKey);
      }
      break;
    }
  }

  return results;
}

export function sanitizeAiMaterialSuggestions(params: {
  rawItems: unknown;
  activities: WorkflowActivity[];
  existingRequirements: Array<{
    materialName: string;
    processStepKey: string | null;
    status: MaterialRequirementStatus;
  }>;
  stockMaterials: Array<{ id: number; name: string }>;
  todayJalali: string;
  maxNewItems?: number;
}): SuggestedMaterialPlan[] {
  if (!Array.isArray(params.rawItems)) return [];
  const maxNewItems = params.maxNewItems ?? 8;
  const activeStepMap = new Map<string, WorkflowActivity>();
  for (const act of params.activities) {
    if (!act.reverted && act.status !== 'completed' && act.status !== 'skipped') {
      activeStepMap.set(act.key, act);
    }
  }

  const existingPairs = new Set<string>();
  for (const req of params.existingRequirements) {
    if (req.status === 'cancelled') continue;
    existingPairs.add(
      `${req.processStepKey ?? ''}::${normalizeMaterialKey(req.materialName)}`
    );
  }

  const clean: SuggestedMaterialPlan[] = [];
  for (const entry of params.rawItems) {
    if (clean.length >= maxNewItems) break;
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const materialName = String(obj.materialName ?? '').trim().slice(0, 120);
    const stepKey = String(obj.processStepKey ?? '').trim();
    const qty = Number(obj.requiredQuantity);
    if (!materialName || !Number.isFinite(qty) || qty <= 0) continue;

    const act = activeStepMap.get(stepKey);
    if (!act) continue;

    const pairKey = `${act.key}::${normalizeMaterialKey(materialName)}`;
    if (existingPairs.has(pairKey)) continue;

    const rawDate = String(obj.neededByDateJalali ?? '').trim();
    const parsedDate = parseJalaliDate(rawDate);
    const actDate = parseJalaliDate(act.plannedStartDateJalali || '');
    const neededByDateJalali = parsedDate.valid && parsedDate.normalized
      ? parsedDate.normalized
      : actDate.valid && actDate.normalized
        ? actDate.normalized
        : addDaysToJalali(params.todayJalali, 10) ?? params.todayJalali;

    const leadRaw = Number(obj.alarmLeadDays);
    const alarmLeadDays = Number.isFinite(leadRaw)
      ? Math.max(1, Math.min(60, Math.trunc(leadRaw)))
      : DEFAULT_ALARM_LEAD_DAYS;

    const category =
      typeof obj.category === 'string' && obj.category.trim()
        ? obj.category.trim().slice(0, 60)
        : 'سایر مصالح';
    const unit =
      typeof obj.unit === 'string' && obj.unit.trim()
        ? obj.unit.trim().slice(0, 30)
        : 'عدد';
    const note =
      typeof obj.reason === 'string'
        ? obj.reason.trim().slice(0, 260)
        : 'پیشنهاد هوشمند بر اساس مرحله پیشرفت پروژه';

    clean.push({
      materialName,
      category,
      unit,
      requiredQuantity: roundQty(qty),
      processStepKey: act.key,
      processStepTitle: act.title,
      neededByDateJalali,
      alarmLeadDays,
      alarmDateJalali: computeAlarmDateJalali(neededByDateJalali, alarmLeadDays),
      aiSuggestionNote: note,
      matchedMaterialId: matchStockMaterialId(
        materialName,
        params.stockMaterials
      ),
    });
    existingPairs.add(pairKey);
  }

  return clean;
}
