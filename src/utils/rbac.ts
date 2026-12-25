import type { AppSection } from '../types/app';

export interface SectionDefinition {
  id: AppSection;
  label: string;
  description: string;
  adminOnly?: boolean;
}

export const SECTION_DEFINITIONS: SectionDefinition[] = [
  {
    id: 'dashboard',
    label: 'داشبورد و گزارش‌ها',
    description: 'مشاهده شاخص‌های کلی پروژه، نمودار دسته‌ها و تحلیل هوشمند',
  },
  {
    id: 'detailed',
    label: 'ثبت و گزارش جزئیات',
    description: 'ثبت اقلام جزئی با متراژ، وزن، تعداد، برچسب‌ها، تصاویر و خروجی اکسل',
  },
  {
    id: 'expenses',
    label: 'هزینه‌ها و نرخ‌ها',
    description: 'مدیریت دفتر کل هزینه‌ها، ورود اکسل و تنظیم درصدهای افزایش نرخ',
  },
  {
    id: 'treasury',
    label: 'خزانه‌داری و جریان نقد',
    description: 'مدیریت چک‌ها، فاکتورها و پرداخت مرحله‌ای، حساب‌های بانکی و سررسیدها',
  },
  {
    id: 'counterparties',
    label: 'طرف‌حساب‌ها و همکاران',
    description: 'تعریف دسته‌بندی‌ها و مدیریت پیمانکاران، تأمین‌کنندگان، خریداران و افراد همکار',
  },
  {
    id: 'versions',
    label: 'نسخه‌های قیمت‌گذاری',
    description: 'ثبت، مقایسه و بررسی نسخه‌های تاریخی برآورد پروژه',
  },
  {
    id: 'categories',
    label: 'دسته‌بندی هزینه‌ها',
    description: 'ساخت، ویرایش، مرتب‌سازی و مدیریت دسته‌ها و زیردسته‌ها',
  },
  {
    id: 'media',
    label: 'فایل‌ها و رسانه',
    description: 'مدیریت فایل‌ها، تصاویر، PDF، اکسل و پوشه‌های مستندات پروژه',
  },
  {
    id: 'shared_folders',
    label: 'پوشه‌های اشتراکی',
    description: 'مشاهده، اشتراک‌گذاری و مدیریت هم‌زمان و زندهٔ پوشه‌های اشتراکی در پنجره فایل',
  },
  {
    id: 'projects',
    label: 'مدیریت پروژه‌ها',
    description: 'ایجاد، ویرایش مشخصات فنی/مالی و مدیریت پروژه‌های مجموعه',
  },
  {
    id: 'build_process',
    label: 'نقشه فرایند ساخت (۰ تا ۱۰۰)',
    description: 'نقشه درختی فرایند ساخت پروژه از صفر تا صد، مدیریت وابستگی‌ها، زمان‌بندی، یادآوری‌ها و دستیار اجرایی',
  },
  {
    id: 'warehousing',
    label: 'انبارداری و مصالح',
    description: 'مدیریت موجودی مصالح انبار، تخصیص اختصاصی به پروژه‌ها، اتصال به مراحل پیشرفت، پیشنهاد دوره‌ای هوشمند و هشدار زمان تأمین',
  },
  {
    id: 'project_sales',
    label: 'فروش پروژه و سهام',
    description: 'فروش سهمی و واحدی پروژه‌ها، قیمت‌گذاری طبقات، سهامداران و لیست انتظار',
  },
  {
    id: 'properties',
    label: 'املاک و دارایی‌ها',
    description: 'ثبت محرمانه زمین، ساختمان، واحد، ملک تجاری، طلا، دلار و گزارش ارزش کل (مخصوص ادمین)',
    adminOnly: true,
  },
  {
    id: 'decision_chat',
    label: 'مشاوره نقدینگی و تورم',
    description: 'تحلیل نیاز نقدی، زمان‌بندی فروش و تبدیل نقدینگی مازاد به مصالح و دارایی واقعی (مخصوص ادمین)',
    adminOnly: true,
  },
  {
    id: 'reports',
    label: 'گزارش روزانه',
    description: 'ثبت گزارش کار روزانه با متن یا ضبط صدا، پیاده‌سازی و خلاصه‌سازی هوشمند',
  },
  {
    id: 'admin_reports',
    label: 'گزارش‌های کاربران',
    description: 'مشاهده، بررسی و علامت‌گذاری گزارش‌های روزانه همه کاربران (مخصوص ادمین)',
    adminOnly: true,
  },
  {
    id: 'team',
    label: 'مدیریت کاربران و نقش‌ها',
    description: 'تعریف نقش‌های شغلی و ایجاد حساب کاربری برای اعضای تیم (مخصوص ادمین)',
    adminOnly: true,
  },
  {
    id: 'settings',
    label: 'تنظیمات',
    description: 'تنظیمات نمایش، اندازه فونت و ترجیحات کاربری برای هر دستگاه',
  },
];

export const ALL_BUILDER_SECTIONS: AppSection[] = SECTION_DEFINITIONS.map(
  (s) => s.id
);

export const ASSIGNABLE_SECTIONS: SectionDefinition[] =
  SECTION_DEFINITIONS.filter((s) => !s.adminOnly);

export const ASSIGNABLE_SECTION_IDS: AppSection[] = ASSIGNABLE_SECTIONS.map(
  (s) => s.id
);

const ASSIGNABLE_SET = new Set<AppSection>(ASSIGNABLE_SECTION_IDS);
const ALL_SECTION_SET = new Set<AppSection>(ALL_BUILDER_SECTIONS);

export interface RolePresetTemplate {
  name: string;
  description: string;
  allowedSections: AppSection[];
}

export const ROLE_PRESET_TEMPLATES: RolePresetTemplate[] = [
  {
    name: 'حسابدار و خزانه‌دار',
    description: 'دسترسی کامل به خزانه‌داری، طرف‌حساب‌ها، چک‌ها، فاکتورها، هزینه‌ها و گزارش روزانه',
    allowedSections: ['dashboard', 'treasury', 'counterparties', 'expenses', 'reports'],
  },
  {
    name: 'سرپرست کارگاه',
    description: 'ثبت هزینه‌های جزئی روزانه، انبارداری و مصالح، فایل‌ها و مستندات پروژه، پوشه‌های اشتراکی، گزارش کار روزانه و دسته‌بندی‌ها',
    allowedSections: ['detailed', 'categories', 'warehousing', 'media', 'shared_folders', 'reports'],
  },
  {
    name: 'مهندس دفتر فنی و برآورد',
    description: 'مدیریت اقلام جزئی، انبارداری، نرخ‌های تعدیل، نسخه‌های قیمت‌گذاری، فایل‌ها و پوشه‌های اشتراکی',
    allowedSections: ['dashboard', 'detailed', 'expenses', 'versions', 'categories', 'warehousing', 'media', 'shared_folders', 'reports'],
  },
  {
    name: 'مدیر پروژه',
    description: 'دسترسی عملیاتی کامل به پروژه‌ها، انبارداری، فروش پروژه و سهام، فایل‌ها، پوشه‌های اشتراکی، طرف‌حساب‌ها، خزانه‌داری و گزارش روزانه (به‌جز مدیریت کاربران)',
    allowedSections: [
      'dashboard',
      'detailed',
      'expenses',
      'treasury',
      'counterparties',
      'versions',
      'categories',
      'media',
      'shared_folders',
      'projects',
      'build_process',
      'warehousing',
      'project_sales',
      'reports',
    ],
  },
];

export function sanitizeAllowedSections(
  input: unknown,
  options: { allowAdminSections?: boolean } = {}
): AppSection[] {
  if (!Array.isArray(input)) return [];
  const validSet = options.allowAdminSections ? ALL_SECTION_SET : ASSIGNABLE_SET;
  const orderIndex = new Map(ALL_BUILDER_SECTIONS.map((s, idx) => [s, idx]));
  const seen = new Set<AppSection>();

  for (const raw of input) {
    if (typeof raw === 'string' && validSet.has(raw as AppSection)) {
      seen.add(raw as AppSection);
    }
  }

  return Array.from(seen).sort(
    (a, b) => (orderIndex.get(a) ?? 99) - (orderIndex.get(b) ?? 99)
  );
}

export function resolveEffectiveSections(params: {
  isWorkspaceAdmin: boolean;
  useRolePermissions?: boolean;
  roleSections?: AppSection[] | null;
  customSections?: AppSection[] | null;
}): AppSection[] {
  if (params.isWorkspaceAdmin) {
    return [...ALL_BUILDER_SECTIONS];
  }
  if (params.useRolePermissions !== false && Array.isArray(params.roleSections)) {
    return sanitizeAllowedSections(params.roleSections, {
      allowAdminSections: false,
    });
  }
  return sanitizeAllowedSections(params.customSections ?? [], {
    allowAdminSections: false,
  });
}

export function hasAnySectionAccess(
  allowedSections: AppSection[],
  requiredAnyOf: AppSection[]
): boolean {
  if (requiredAnyOf.length === 0) return allowedSections.length > 0;
  return requiredAnyOf.some((sec) => allowedSections.includes(sec));
}

const ACCOUNTANT_ROLE_PATTERN = /(حسابدار|حسابداری|خزانه‌دار|خزانه دار|مالی|accountant|accounting|finance|treasurer)/i;

export function isActorAdminOrAccountant(params: {
  actorType?: string;
  isWorkspaceAdmin?: boolean;
  allowedSections?: AppSection[];
  roleName?: string;
  jobTitle?: string;
}): boolean {
  if (params.isWorkspaceAdmin || params.actorType === 'builder_admin') {
    return true;
  }
  if (params.actorType === 'superadmin') {
    return false;
  }
  const sections = params.allowedSections ?? [];
  if (sections.includes('treasury')) {
    return true;
  }
  const label = `${params.roleName ?? ''} ${params.jobTitle ?? ''}`.trim();
  return Boolean(label && ACCOUNTANT_ROLE_PATTERN.test(label));
}

export function getDefaultLandingSection(
  allowedSections: AppSection[],
  preferred?: AppSection
): AppSection | null {
  if (preferred && allowedSections.includes(preferred)) {
    return preferred;
  }
  if (allowedSections.includes('dashboard')) {
    return 'dashboard';
  }
  return allowedSections[0] ?? null;
}

export function getSectionLabel(section: AppSection): string {
  return SECTION_DEFINITIONS.find((s) => s.id === section)?.label ?? section;
}

export function normalizeAccountUsername(raw: string): string {
  return String(raw ?? '').trim().toLowerCase();
}

export function validateUsernameFormat(raw: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const normalized = normalizeAccountUsername(raw);
  if (!normalized || normalized.length < 3 || normalized.length > 64) {
    return {
      valid: false,
      error: 'نام کاربری باید بین ۳ تا ۶۴ کاراکتر باشد.',
    };
  }
  if (/\s/.test(normalized) || /[$\\\/"']/.test(normalized)) {
    return {
      valid: false,
      error: 'نام کاربری نباید شامل فاصله یا کاراکترهای غیرمجاز باشد.',
    };
  }
  return { valid: true, normalized };
}

export function validateRoleInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    name: string;
    description: string;
    allowedSections: AppSection[];
  };
  error?: string;
} {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 2 || name.length > 80) {
    return {
      valid: false,
      error: 'نام نقش شغلی باید بین ۲ تا ۸۰ کاراکتر باشد.',
    };
  }

  const description =
    typeof raw.description === 'string'
      ? raw.description.trim().slice(0, 300)
      : '';

  const allowedSections = sanitizeAllowedSections(raw.allowedSections, {
    allowAdminSections: false,
  });

  if (allowedSections.length === 0) {
    return {
      valid: false,
      error: 'حداقل یک بخش یا منوی مجاز برای این نقش انتخاب کنید.',
    };
  }

  return {
    valid: true,
    data: {
      name,
      description,
      allowedSections,
    },
  };
}

export function validateTeamUserInput(
  raw: Record<string, unknown>,
  options: { isEdit: boolean }
): {
  valid: boolean;
  data?: {
    displayName: string;
    username: string;
    password?: string;
    roleId: number | null;
    roleName: string;
    useRolePermissions: boolean;
    customSections: AppSection[];
    isActive: boolean;
  };
  error?: string;
} {
  const displayName =
    typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  if (displayName.length < 2 || displayName.length > 100) {
    return {
      valid: false,
      error: 'نام و نام خانوادگی کاربر باید بین ۲ تا ۱۰۰ کاراکتر باشد.',
    };
  }

  const usernameCheck = validateUsernameFormat(
    typeof raw.username === 'string' ? raw.username : ''
  );
  if (!usernameCheck.valid || !usernameCheck.normalized) {
    return { valid: false, error: usernameCheck.error };
  }

  const password = typeof raw.password === 'string' ? raw.password : '';
  if (!options.isEdit) {
    if (password.length < 6) {
      return {
        valid: false,
        error: 'رمز عبور کاربر باید حداقل ۶ کاراکتر باشد.',
      };
    }
  } else if (password.length > 0 && password.length < 6) {
    return {
      valid: false,
      error: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.',
    };
  }

  let roleId: number | null = null;
  if (raw.roleId !== null && raw.roleId !== undefined && raw.roleId !== '') {
    const parsedRoleId = Number(raw.roleId);
    if (!Number.isInteger(parsedRoleId) || parsedRoleId <= 0) {
      return { valid: false, error: 'نقش انتخاب‌شده معتبر نیست.' };
    }
    roleId = parsedRoleId;
  }

  const useRolePermissions = Boolean(raw.useRolePermissions) && roleId !== null;
  const customSections = sanitizeAllowedSections(raw.customSections, {
    allowAdminSections: false,
  });

  if (!useRolePermissions && customSections.length === 0) {
    return {
      valid: false,
      error:
        'در حالت دسترسی سفارشی، حداقل یک بخش یا منو را برای کاربر انتخاب کنید یا نقش شغلی را برگزینید.',
    };
  }

  const roleName =
    typeof raw.roleName === 'string' ? raw.roleName.trim().slice(0, 80) : '';
  const isActive = raw.isActive === undefined ? true : Boolean(raw.isActive);

  return {
    valid: true,
    data: {
      displayName,
      username: usernameCheck.normalized,
      ...(password.length > 0 ? { password } : {}),
      roleId,
      roleName,
      useRolePermissions,
      customSections,
      isActive,
    },
  };
}

export function validatePasswordChangeInput(raw: Record<string, unknown>): {
  valid: boolean;
  data?: {
    currentPassword: string;
    newPassword: string;
  };
  error?: string;
} {
  const currentPassword =
    typeof raw.currentPassword === 'string' ? raw.currentPassword : '';
  const newPassword =
    typeof raw.newPassword === 'string' ? raw.newPassword : '';
  const confirmPassword =
    typeof raw.confirmPassword === 'string' ? raw.confirmPassword : undefined;

  if (!currentPassword) {
    return {
      valid: false,
      error: 'لطفاً رمز عبور فعلی خود را وارد کنید.',
    };
  }

  if (newPassword.length < 6 || newPassword.length > 128) {
    return {
      valid: false,
      error: 'رمز عبور جدید باید بین ۶ تا ۱۲۸ کاراکتر باشد.',
    };
  }

  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    return {
      valid: false,
      error: 'رمز عبور جدید و تکرار آن یکسان نیستند.',
    };
  }

  if (newPassword === currentPassword) {
    return {
      valid: false,
      error: 'رمز عبور جدید باید با رمز عبور فعلی متفاوت باشد.',
    };
  }

  return {
    valid: true,
    data: {
      currentPassword,
      newPassword,
    },
  };
}

