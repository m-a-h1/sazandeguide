import type { CategoryNode } from '../types/app';

export interface SeedCategoryNodeSpec {
  name: string;
  children?: SeedCategoryNodeSpec[];
}

export interface DefaultCategoryTemplateItem {
  name: string;
  sortOrder: number;
  subcategories: string[];
  children: CategoryNode[];
}

const RAW_DEFAULT_5_GROUP_SPECS: Array<{
  name: string;
  sortOrder: number;
  children: SeedCategoryNodeSpec[];
}> = [
  {
    name: 'مصالح پایه و سازه',
    sortOrder: 1,
    children: [
      {
        name: 'مصالح',
        children: [
          { name: 'سیمان' },
          { name: 'گچ و خاک' },
          { name: 'گچ سفید' },
          { name: 'سیمان سفید' },
          { name: 'پودر سنگ' },
        ],
      },
      {
        name: 'ماسه',
        children: [
          { name: 'ماسه' },
          { name: 'گراویه' },
          { name: 'ماسه بادی' },
        ],
      },
      {
        name: 'میلگرد',
        children: [
          { name: 'میلگرد بالای 14' },
          { name: 'میلگرد 12' },
          { name: 'میلگرد 10' },
          { name: 'میلگرد 8' },
          { name: 'حرارتی' },
          { name: 'خاموت' },
          { name: 'سنجاقکی' },
          { name: 'ورق' },
        ],
      },
      {
        name: 'بتن',
        children: [{ name: 'بتن' }],
      },
      {
        name: 'تیرچه',
        children: [{ name: 'تیرچه' }],
      },
      {
        name: 'یونولیت',
        children: [
          { name: 'یونولیت سقفی' },
          { name: 'ورق سقفی' },
          { name: 'ورق وال پستی' },
        ],
      },
      {
        name: 'بلوک',
        children: [
          { name: 'بلوک 13' },
          { name: 'بلوک 15' },
          { name: 'بلوک 10' },
          { name: 'سفال' },
          { name: 'گری' },
        ],
      },
      {
        name: 'میلگرد بستر',
        children: [
          { name: 'میلگرد بستر' },
          { name: 'گیره و قلاب' },
          { name: 'پیچ و رول پلاک' },
        ],
      },
      {
        name: 'پروفیل',
        children: [
          { name: 'قوطی' },
          { name: 'نبشی 4' },
          { name: 'نبشی 3' },
          { name: 'میلگرد 8' },
          { name: 'ورق' },
          { name: 'ناودانی' },
        ],
      },
    ],
  },
  {
    name: 'نازک‌کاری و اجزای معماری',
    sortOrder: 2,
    children: [
      {
        name: 'سنگ',
        children: [
          { name: 'سنگ نمای پشت' },
          { name: 'سنگ نما اصلی' },
          { name: 'سنگ بدنه پارکینگ' },
          { name: 'سنگ بدنه راه پله' },
          { name: 'سنگ کف پله' },
          { name: 'سنگ پاگرد' },
          { name: 'سنگ درپوش' },
          { name: 'سنگ دور آسانسور' },
        ],
      },
      {
        name: 'سرامیک',
        children: [
          { name: 'سرامیک کف' },
          { name: 'سرامیک پشت کابینتی' },
          { name: 'سرامیک بین کابینتی' },
          { name: 'سرامیک بدنه توالت' },
          { name: 'سرامیک بدنه حمام و مستر' },
          { name: 'سرامیک کف سرویس ها' },
          { name: 'سرامیک بدنه تراس' },
          { name: 'سرامیک کف تراس' },
          { name: 'سرامیک بدنه پله' },
          { name: 'سرامیک دور آسانسور' },
        ],
      },
      {
        name: 'درب',
        children: [
          {
            name: 'درب اتاقی',
            children: [
              { name: 'چارچوب' },
              { name: 'لت (چوبی)' },
              { name: 'دستگیره' },
              { name: 'لولا' },
            ],
          },
          {
            name: 'درب انباری و خرپشته و آسانسور',
            children: [
              { name: 'پروفیل' },
              { name: 'ورق' },
              { name: 'تسمه' },
              { name: 'لولا' },
              { name: 'قفل کشویی' },
              { name: 'قفل حیاطی' },
              { name: 'ورق پانچ' },
            ],
          },
          {
            name: 'درب نفر رو و ماشین رو',
            children: [
              { name: 'قوطی' },
              { name: 'ورق' },
              { name: 'تسمه' },
              { name: 'ریل' },
              { name: 'ناودانی' },
              { name: 'جک' },
              { name: 'قفل برقی' },
              { name: 'دستگیره هوشمند' },
              { name: 'لولا' },
            ],
          },
          {
            name: 'درب ضد سرقت',
            children: [{ name: 'درب' }, { name: 'دستگیره هوشمند' }],
          },
          {
            name: 'درب ضد حریق',
            children: [{ name: 'درب' }, { name: 'آرام بند' }],
          },
          {
            name: 'درب مستر',
            children: [
              { name: 'شیشه سکوریت' },
              { name: 'پروفیل' },
              { name: 'لولا' },
              { name: 'یراق' },
            ],
          },
          {
            name: 'درب کرکره ای',
            children: [
              { name: 'شاسی' },
              { name: 'موتور و شفت' },
              { name: 'پروفیل' },
            ],
          },
        ],
      },
      {
        name: 'پنجره پی وی سی',
        children: [
          {
            name: 'درب و پنجره',
            children: [
              { name: 'پروفیل پی وی سی' },
              { name: 'پروفیل ترمال' },
              { name: 'شیشه' },
              { name: 'لمینت' },
              { name: 'یراق' },
            ],
          },
          {
            name: 'درب موتورخانه',
            children: [{ name: 'پروفیل' }, { name: 'یراق' }],
          },
        ],
      },
      {
        name: 'کناف',
        children: [
          {
            name: 'کناف',
            children: [{ name: 'ورق ام آر' }, { name: 'ورق معمولی' }],
          },
        ],
      },
      {
        name: 'نرده',
        children: [
          { name: 'نرده استیل پله' },
          { name: 'نرده آهنی پله' },
          { name: 'نرده آهنی نما' },
          { name: 'نرده استیل نما' },
        ],
      },
      {
        name: 'ایزوگام',
        children: [
          { name: 'ایزوگام بدون فویل' },
          { name: 'ایزوگام فویل دار' },
        ],
      },
      {
        name: 'دکوراسیون داخلی',
        children: [
          {
            name: 'کابینت',
            children: [
              { name: 'کابینت' },
              { name: 'کمد' },
              { name: 'سینک' },
              { name: 'هود' },
              { name: 'گاز' },
              { name: 'شیر سینک' },
              { name: 'آب چکان' },
              { name: 'سایر' },
            ],
          },
          {
            name: 'کاغذ و نقاشی',
            children: [
              { name: 'کاغذ' },
              { name: 'نقاشی' },
              { name: 'تی وی وال' },
              { name: 'سایر' },
            ],
          },
          {
            name: 'سایر',
            children: [
              { name: 'قرنیز' },
              { name: 'روشویی' },
              { name: 'شیر روشویی' },
            ],
          },
        ],
      },
    ],
  },
  {
    name: 'تأسیسات و تجهیزات ساختمان',
    sortOrder: 3,
    children: [
      {
        name: 'تاسیسات برق',
        children: [{ name: 'سیم' }, { name: 'نصبیجات' }, { name: 'فاز 1' }],
      },
      {
        name: 'تاسیسات گاز',
        children: [{ name: 'لوله 3 سپاهان' }],
      },
      {
        name: 'تاسیسات آتش نشانی',
        children: [
          {
            name: 'اطفا حریق',
            children: [
              { name: 'لوله 3 سپاهان (فاز 1)' },
              { name: 'مخزن گالوانیزه' },
              { name: 'پمپ و نصب و راه اندازی' },
              { name: 'جعبه آتش نشانی' },
            ],
          },
        ],
      },
      {
        name: 'تاسیسات مکانیکی',
        children: [
          {
            name: 'آب (فاز 1)',
            children: [
              { name: 'لوله 16' },
              { name: 'زانو 16*1/2' },
              { name: 'کلکتور' },
              { name: 'فوم 16' },
              { name: 'فوم گرمایش' },
              { name: 'استراکچر وال هنگ' },
            ],
          },
          {
            name: 'آب (نصب)',
            children: [
              { name: 'فلاش تانک' },
              { name: 'سنگ وال هنگ' },
              { name: 'شیر آفتابه' },
              { name: 'شیر دوش' },
              { name: 'سنگ ایرانی' },
            ],
          },
          {
            name: 'فاضلاب',
            children: [{ name: 'لوله 110 قوی' }],
          },
          { name: 'کانال فشار مثبت' },
          { name: 'فن فشار مثبت' },
          { name: 'دریچه' },
        ],
      },
      {
        name: 'گرمایش از کف',
        children: [
          {
            name: 'گرمایش',
            children: [
              { name: 'لوله 16' },
              { name: 'زانو 16*1/2' },
              { name: 'کلکتور' },
              { name: 'بست خاردار' },
              { name: 'فوم گرمایش' },
              { name: 'ملات' },
            ],
          },
        ],
      },
      {
        name: 'اسپیلت',
        children: [
          {
            name: 'لوله مسی و کابل',
            children: [{ name: 'اسپیلت 24' }, { name: 'اسپیلت 9' }],
          },
        ],
      },
      {
        name: 'آسانسور',
        children: [
          {
            name: 'اسکلت',
            children: [
              { name: 'ناودانی 12' },
              { name: 'ناودانی 10' },
              { name: 'ناودانی 8' },
              { name: 'ورق پانچ' },
              { name: 'قوطی' },
              { name: 'تیرآهن' },
              { name: 'ورق' },
            ],
          },
          {
            name: 'ریل',
            children: [{ name: 'سپری اصلی' }, { name: 'سپری وزنه' }],
          },
          {
            name: 'درب',
            children: [{ name: 'درب معمولی' }, { name: 'درب استیل' }],
          },
          {
            name: 'راه اندازی',
            children: [
              { name: 'تابلو' },
              { name: 'موتور' },
              { name: 'کابل اصلی' },
              { name: 'سایر' },
            ],
          },
        ],
      },
      {
        name: 'پکیج و رادیات',
        children: [
          {
            name: 'پکیج',
            children: [{ name: 'پکیج 28' }, { name: 'پکیج 24' }],
          },
          {
            name: 'رادیات',
            children: [{ name: 'رادیات' }, { name: 'حوله خشک کن' }],
          },
        ],
      },
      {
        name: 'امتیازات',
        children: [
          { name: 'گاز' },
          { name: 'آب' },
          { name: 'فاضلاب' },
          { name: 'برق' },
          { name: 'تلفن' },
        ],
      },
    ],
  },
  {
    name: 'پیمان، دستمزد و ابزار کار',
    sortOrder: 4,
    children: [
      {
        name: 'ابزار آلات',
        children: [
          { name: 'سیم میهن' },
          { name: 'استیل بر' },
          { name: 'سیم جوش' },
          { name: 'چسب 123' },
          { name: 'صفحه برش های سنگ و سرامیک' },
          { name: 'سایر' },
        ],
      },
      {
        name: 'هزینه های پیمان و دستمزد',
        children: [
          {
            name: 'پیمان',
            children: [
              { name: 'خاکبرداری و تسطیح' },
              { name: 'آرماتوربندی' },
              { name: 'دیوار چینی' },
              { name: 'جوشکاری وال پست' },
              { name: 'جوشکاری شاسی آسانسور' },
              { name: 'جوشکاری درب و پنجره و فریم' },
              { name: 'جوشکاری رابیتس کاری' },
              { name: 'جوشکاری نرده' },
              { name: 'جوشکاری خورده' },
              { name: 'تاسسیات گازی' },
              { name: 'تاسیسات آتش نشانی' },
              { name: 'راه اندازی موتورخانه' },
              { name: 'تاسیسات مکانیکی' },
              { name: 'تاسیسات برقی' },
              { name: 'تاسیسات اسپیلت' },
              { name: 'گچ کاری' },
              { name: 'کاشی کاری' },
              { name: 'سنگ کاری' },
              { name: 'سیمانکاری' },
              { name: 'چاه کنی' },
              { name: 'نقاشی' },
              { name: 'قرنیز' },
              { name: 'کاغذ' },
              { name: 'فوم بتن' },
              { name: 'آزمایشگاه خاک و بتن' },
              { name: 'جرثقیل' },
            ],
          },
          {
            name: 'روزمزدی',
            children: [{ name: 'کارگری' }, { name: 'بنایی' }],
          },
          {
            name: 'اجاره',
            children: [
              { name: 'داربست' },
              { name: 'کرایه حمل (وانت مانت)' },
              { name: 'ابزار' },
            ],
          },
          {
            name: 'متفرقه',
            children: [
              { name: 'تجهیز کارگاه' },
              { name: 'سایر' },
              { name: 'ایاب ذهاب سوخت انعام' },
            ],
          },
        ],
      },
      {
        name: 'حقوق',
        children: [
          { name: 'حقوق و دستمزد' },
          { name: 'عیدی و پاداش' },
          { name: 'بیمه تامین اجتماعی' },
        ],
      },
    ],
  },
  {
    name: 'هزینه‌های اداری، مجوز، مالی و فروش',
    sortOrder: 5,
    children: [
      {
        name: 'هزینه های پروانه',
        children: [
          { name: 'هزینه های شهرداری و اداری و محضری و ثبتی و کارشناسی و حقوقی' },
          { name: 'هزینه طراحی نقشه کشی و نظام مهندسی' },
          { name: 'هزینه بیمه مسئولیت و بیمه تامین اجتماعی' },
        ],
      },
      {
        name: 'هزینه های فروش',
        children: [
          { name: 'کمیسیون املاک' },
          { name: 'تبلیغات و آگهی' },
          { name: 'ویزیتوری' },
          { name: 'سایت و ...' },
        ],
      },
      {
        name: 'هزینه های مالی',
        children: [{ name: 'کارمزدهای بانکی' }, { name: 'بهره پرداختی' }],
      },
      {
        name: 'هزینه های اداری و تشکیلاتی',
        children: [
          { name: 'اجاره دفتر' },
          { name: 'قبوض' },
          { name: 'صبحانه و نهار' },
          { name: 'تجهیزات مصرفی' },
          { name: 'تعمیر و نگهداری' },
          { name: 'جاری' },
          { name: 'مالیات' },
        ],
      },
    ],
  },
];

function buildSeedNodes(
  specs: SeedCategoryNodeSpec[],
  prefix: string
): CategoryNode[] {
  return specs.map((spec, idx) => {
    const id = `${prefix}-${idx + 1}`;
    return {
      id,
      name: spec.name.replace(/\s+/g, ' ').trim(),
      children: spec.children ? buildSeedNodes(spec.children, id) : [],
    };
  });
}

function cloneNodes(nodes: CategoryNode[]): CategoryNode[] {
  return nodes.map((n) => ({
    id: n.id,
    name: n.name,
    children: cloneNodes(n.children),
  }));
}

export const DEFAULT_5_GROUP_CATEGORIES_TEMPLATE: DefaultCategoryTemplateItem[] =
  RAW_DEFAULT_5_GROUP_SPECS.map((group) => {
    const children = buildSeedNodes(group.children, `g${group.sortOrder}`);
    return {
      name: group.name,
      sortOrder: group.sortOrder,
      subcategories: children.map((c) => c.name),
      children,
    };
  });

export function cloneDefault5GroupCategories(): DefaultCategoryTemplateItem[] {
  return DEFAULT_5_GROUP_CATEGORIES_TEMPLATE.map((g) => ({
    name: g.name,
    sortOrder: g.sortOrder,
    subcategories: [...g.subcategories],
    children: cloneNodes(g.children),
  }));
}
