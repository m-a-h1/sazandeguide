import { DEFAULT_5_GROUP_CATEGORIES_TEMPLATE } from '../data/defaultCategoryTree';
import type { CategoryNode } from '../types/app';
import { formatSubcategoryPathString, normalizeCategoryPath } from './categoryTree';

const MAIN_GROUP_NAMES = new Set(
  DEFAULT_5_GROUP_CATEGORIES_TEMPLATE.map((g) => g.name)
);

export function pathExistsInDefault5GroupTree(path: string[]): boolean {
  const cleaned = normalizeCategoryPath(path);
  if (cleaned.length === 0) return false;
  const root = DEFAULT_5_GROUP_CATEGORIES_TEMPLATE.find(
    (g) => g.name === cleaned[0]
  );
  if (!root) return false;
  let currentList: CategoryNode[] = root.children;
  for (let i = 1; i < cleaned.length; i += 1) {
    const found = currentList.find((n) => n.name === cleaned[i]);
    if (!found) return false;
    currentList = found.children;
  }
  return true;
}

export function mapLegacyExpenseTo5GroupPath(input: {
  title: string;
  categoryName: string;
  subcategory?: string;
  categoryPath?: string[];
}): string[] {
  const existingPath = normalizeCategoryPath(
    Array.isArray(input.categoryPath) && input.categoryPath.length > 0
      ? input.categoryPath
      : [input.categoryName, ...(input.subcategory ? [input.subcategory] : [])]
  );

  if (existingPath.length > 0 && MAIN_GROUP_NAMES.has(existingPath[0])) {
    return existingPath;
  }

  const root = (input.categoryName || '').trim();
  const sub = (input.subcategory || '').trim();
  const title = (input.title || '').trim();
  const text = `${title} ${sub}`.replace(/ي/g, 'ی').replace(/ك/g, 'ک');

  if (root === 'فروش و بازاریابی') {
    if (text.includes('تبلیغ') || text.includes('آگهی')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های فروش', 'تبلیغات و آگهی'];
    }
    if (text.includes('ویزیتور')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های فروش', 'ویزیتوری'];
    }
    if (text.includes('کمیسیون')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های فروش', 'کمیسیون املاک'];
    }
    return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های فروش'];
  }

  if (root === 'مالی و تسهیلات') {
    if (text.includes('کارمزد') || text.includes('بانک')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های مالی', 'کارمزدهای بانکی'];
    }
    if (text.includes('بهره')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های مالی', 'بهره پرداختی'];
    }
    return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های مالی'];
  }

  if (root === 'اداری و تشکیلاتی') {
    if (text.includes('اجاره')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی', 'اجاره دفتر'];
    }
    if (text.includes('قبوض') || text.includes('قبض')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی', 'قبوض'];
    }
    if (text.includes('صبحانه') || text.includes('نهار') || text.includes('پذیرایی')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی', 'صبحانه و نهار'];
    }
    if (text.includes('تجهیزات مصرفی') || text.includes('ملزومات')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی', 'تجهیزات مصرفی'];
    }
    if (text.includes('تعمیر')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی', 'تعمیر و نگهداری'];
    }
    if (text.includes('مالیات')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی', 'مالیات'];
    }
    if (text.includes('جاری')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی', 'جاری'];
    }
    return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های اداری و تشکیلاتی'];
  }

  if (root === 'حقوق و دستمزد') {
    if (text.includes('عیدی') || text.includes('پاداش')) {
      return ['پیمان، دستمزد و ابزار کار', 'حقوق', 'عیدی و پاداش'];
    }
    if (text.includes('بیمه')) {
      return ['پیمان، دستمزد و ابزار کار', 'حقوق', 'بیمه تامین اجتماعی'];
    }
    return ['پیمان، دستمزد و ابزار کار', 'حقوق', 'حقوق و دستمزد'];
  }

  if (root === 'پیمان و اجرا') {
    if (text.includes('کمیسیون')) {
      return ['هزینه‌های اداری، مجوز، مالی و فروش', 'هزینه های فروش', 'کمیسیون املاک'];
    }
    if (text.includes('شهرداری') || text.includes('محضری') || text.includes('ثبتی')) {
      return [
        'هزینه‌های اداری، مجوز، مالی و فروش',
        'هزینه های پروانه',
        'هزینه های شهرداری و اداری و محضری و ثبتی و کارشناسی و حقوقی',
      ];
    }
    if (text.includes('طراحی') || text.includes('نقشه') || text.includes('نظام مهندسی')) {
      return [
        'هزینه‌های اداری، مجوز، مالی و فروش',
        'هزینه های پروانه',
        'هزینه طراحی نقشه کشی و نظام مهندسی',
      ];
    }
    if (text.includes('بیمه')) {
      return [
        'هزینه‌های اداری، مجوز، مالی و فروش',
        'هزینه های پروانه',
        'هزینه بیمه مسئولیت و بیمه تامین اجتماعی',
      ];
    }
    if (text.includes('امتیاز') || text.includes('انشعاب')) {
      if (text.includes('فاضلاب')) {
        return ['تأسیسات و تجهیزات ساختمان', 'امتیازات', 'فاضلاب'];
      }
      if (text.includes('آب')) {
        return ['تأسیسات و تجهیزات ساختمان', 'امتیازات', 'آب'];
      }
      if (text.includes('گاز')) {
        return ['تأسیسات و تجهیزات ساختمان', 'امتیازات', 'گاز'];
      }
      if (text.includes('برق')) {
        return ['تأسیسات و تجهیزات ساختمان', 'امتیازات', 'برق'];
      }
      if (text.includes('تلفن')) {
        return ['تأسیسات و تجهیزات ساختمان', 'امتیازات', 'تلفن'];
      }
      return ['تأسیسات و تجهیزات ساختمان', 'امتیازات'];
    }
    if (text.includes('تخریب') || text.includes('گودبرداری') || text.includes('تسطیح')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'خاکبرداری و تسطیح'];
    }
    if (text.includes('آرماتور') || text.includes('ارماتور')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'آرماتوربندی'];
    }
    if (text.includes('تیغه') || text.includes('دیوار')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'دیوار چینی'];
    }
    if (text.includes('والپست') || text.includes('وال پست')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'جوشکاری وال پست'];
    }
    if (text.includes('جوشکاری')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'جوشکاری خورده'];
    }
    if (text.includes('مکانیکی')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'تاسیسات مکانیکی'];
    }
    if (text.includes('گازی')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'تاسسیات گازی'];
    }
    if (text.includes('آتش') || text.includes('اطفا')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'تاسیسات آتش نشانی'];
    }
    if (text.includes('آسانسور')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'جوشکاری شاسی آسانسور'];
    }
    if (text.includes('برق')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'تاسیسات برقی'];
    }
    if (text.includes('گچ')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'گچ کاری'];
    }
    if (text.includes('کاشی') || text.includes('سرامیک')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'کاشی کاری'];
    }
    if (text.includes('سنگ')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'سنگ کاری'];
    }
    if (text.includes('سیمان')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'سیمانکاری'];
    }
    if (text.includes('چاه')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'چاه کنی'];
    }
    if (text.includes('فوم')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'فوم بتن'];
    }
    if (text.includes('آزمایشگاه')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'آزمایشگاه خاک و بتن'];
    }
    if (text.includes('جرثقیل')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'جرثقیل'];
    }
    if (text.includes('نقاش') || text.includes('کاغذ')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'نقاشی'];
    }
    if (text.includes('قرنیز')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'قرنیز'];
    }
    if (text.includes('رابیتس') || text.includes('کناف')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان', 'جوشکاری رابیتس کاری'];
    }
    if (text.includes('روزمزد')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'روزمزدی', 'کارگری'];
    }
    if (text.includes('بنا')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'روزمزدی', 'بنایی'];
    }
    if (text.includes('داربست')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'اجاره', 'داربست'];
    }
    if (text.includes('کرایه حمل') || text.includes('حمل')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'اجاره', 'کرایه حمل (وانت مانت)'];
    }
    if (text.includes('اجاره ابزار')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'اجاره', 'ابزار'];
    }
    if (text.includes('تجهیز کارگاه')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'متفرقه', 'تجهیز کارگاه'];
    }
    if (text.includes('ایاب') || text.includes('سوخت')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'متفرقه', 'ایاب ذهاب سوخت انعام'];
    }
    if (text.includes('تجهیزات مصرفی')) {
      return ['پیمان، دستمزد و ابزار کار', 'ابزار آلات', 'سایر'];
    }
    if (text.includes('نظافت') || text.includes('حوادث')) {
      return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'متفرقه', 'سایر'];
    }
    return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'پیمان'];
  }

  if (root === 'مواد و مصالح') {
    if (text.includes('میلگرد بستر')) {
      return ['مصالح پایه و سازه', 'میلگرد بستر'];
    }
    if (text.includes('میلگرد') || text.includes('آهن پروفیل') === false && text.includes('آهن و میلگرد')) {
      return ['مصالح پایه و سازه', 'میلگرد'];
    }
    if (text.includes('پروفیل') || text.includes('قوطی') || text.includes('نبشی')) {
      return ['مصالح پایه و سازه', 'پروفیل'];
    }
    if (text.includes('سیمان') || text.includes('پودر سنگ')) {
      return ['مصالح پایه و سازه', 'مصالح'];
    }
    if (text.includes('ماسه') || text.includes('گراویه')) {
      return ['مصالح پایه و سازه', 'ماسه'];
    }
    if (text.includes('بتن')) {
      return ['مصالح پایه و سازه', 'بتن', 'بتن'];
    }
    if (text.includes('تیرچه')) {
      return ['مصالح پایه و سازه', 'تیرچه', 'تیرچه'];
    }
    if (text.includes('یونولیت')) {
      return ['مصالح پایه و سازه', 'یونولیت'];
    }
    if (text.includes('بلوک') || text.includes('آجر')) {
      return ['مصالح پایه و سازه', 'بلوک'];
    }
    if (text.includes('سنگ و قرنیز')) {
      return ['نازک‌کاری و اجزای معماری', 'سنگ'];
    }
    if (text.includes('قرنیز')) {
      return ['نازک‌کاری و اجزای معماری', 'دکوراسیون داخلی', 'سایر', 'قرنیز'];
    }
    if (text.includes('سرامیک') || text.includes('کاشی')) {
      return ['نازک‌کاری و اجزای معماری', 'سرامیک'];
    }
    if (text.includes('درب')) {
      return ['نازک‌کاری و اجزای معماری', 'درب'];
    }
    if (text.includes('پنجره')) {
      return ['نازک‌کاری و اجزای معماری', 'پنجره پی وی سی'];
    }
    if (text.includes('شیشه')) {
      return ['نازک‌کاری و اجزای معماری', 'پنجره پی وی سی', 'درب و پنجره', 'شیشه'];
    }
    if (text.includes('کناف')) {
      return ['نازک‌کاری و اجزای معماری', 'کناف', 'کناف'];
    }
    if (text.includes('نرده')) {
      return ['نازک‌کاری و اجزای معماری', 'نرده'];
    }
    if (text.includes('ایزوگام')) {
      return ['نازک‌کاری و اجزای معماری', 'ایزوگام'];
    }
    if (text.includes('کابینت')) {
      return ['نازک‌کاری و اجزای معماری', 'دکوراسیون داخلی', 'کابینت', 'کابینت'];
    }
    if (text.includes('هود') || text.includes('سینک')) {
      return ['نازک‌کاری و اجزای معماری', 'دکوراسیون داخلی', 'کابینت'];
    }
    if (text.includes('شیرآلات') || text.includes('روشویی')) {
      return ['نازک‌کاری و اجزای معماری', 'دکوراسیون داخلی', 'سایر'];
    }
    if (text.includes('نقاشی') || text.includes('کاغذ')) {
      return ['نازک‌کاری و اجزای معماری', 'دکوراسیون داخلی', 'کاغذ و نقاشی'];
    }
    if (text.includes('برقی')) {
      return ['تأسیسات و تجهیزات ساختمان', 'تاسیسات برق'];
    }
    if (text.includes('گازی')) {
      return ['تأسیسات و تجهیزات ساختمان', 'تاسیسات گاز'];
    }
    if (text.includes('آتش')) {
      return ['تأسیسات و تجهیزات ساختمان', 'تاسیسات آتش نشانی'];
    }
    if (text.includes('آسانسور')) {
      return ['تأسیسات و تجهیزات ساختمان', 'آسانسور'];
    }
    if (text.includes('مکانیکی')) {
      return ['تأسیسات و تجهیزات ساختمان', 'تاسیسات مکانیکی'];
    }
    if (text.includes('ابزار')) {
      return ['پیمان، دستمزد و ابزار کار', 'ابزار آلات'];
    }
    return ['مصالح پایه و سازه', 'مصالح'];
  }

  return ['پیمان، دستمزد و ابزار کار', 'هزینه های پیمان و دستمزد', 'متفرقه', 'سایر'];
}

export function formatMigratedFields(path: string[]): {
  categoryName: string;
  subcategory: string;
  categoryPath: string[];
} {
  const cleaned = normalizeCategoryPath(path);
  return {
    categoryName: cleaned[0] ?? 'مصالح پایه و سازه',
    subcategory: formatSubcategoryPathString(cleaned.slice(1)),
    categoryPath: cleaned,
  };
}
