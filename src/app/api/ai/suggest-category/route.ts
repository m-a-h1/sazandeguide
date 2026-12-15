import { Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { getActiveAiClient, isActiveAiConfigured } from '../../../../lib/aiClient';
import { requireAuth } from '../../../../lib/serverAuth';
import { stripMarkdownCodeFence } from '../../../../utils/aiConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { response: authError } = await requireAuth(request, {
    anyOfSections: ['detailed', 'expenses'],
  });
  if (authError) return authError;

  try {
    const active = await getActiveAiClient('suggestCategory');
    if (!active) {
      const status = await isActiveAiConfigured();
      return NextResponse.json(
        { error: status.missingMessage || 'کلید سرویس هوش مصنوعی تنظیم نشده است.' },
        { status: 500 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { title, categoriesList, pathsList } = body ?? {};
    if (!title || typeof title !== 'string' || !Array.isArray(categoriesList)) {
      return NextResponse.json(
        { error: 'نام هزینه و فهرست دسته‌ها الزامی است.' },
        { status: 400 }
      );
    }

    const formattedTree = Array.isArray(pathsList) && pathsList.length > 0
      ? (pathsList as string[][])
          .map((p) => `- ${Array.isArray(p) ? p.join(' > ') : ''}`)
          .join('\n')
      : categoriesList
          .map(
            (c: { name: string; subcategories?: string[] }) =>
              `- ${c.name}: [${(c.subcategories ?? []).join('، ')}]`
          )
          .join('\n');

    const prompt = `نام هزینه: «${title.trim()}»
مسیرهای دسته‌بندی درختی موجود در پروژه (با جداکننده >):
${formattedTree}

دقیق‌ترین مسیر (دسته اصلی و زیردسته‌های تودرتو) مناسب این هزینه را از فهرست بالا به صورت آرایه categoryPath برگردان (اولین عنصر باید حتماً یکی از دسته‌های اصلی موجود باشد).`;

    const response = await active.client.models.generateContent({
      model: active.model,
      contents: prompt,
      config: {
        systemInstruction:
          'فقط به فارسی پاسخ بده و مسیر دقیق categoryPath را از دسته‌بندی موجود انتخاب کن.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            categoryPath: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            categoryName: { type: Type.STRING },
            subcategory: { type: Type.STRING },
          },
          required: ['categoryPath', 'categoryName', 'subcategory'],
        },
      },
    });

    const parsed = JSON.parse(stripMarkdownCodeFence(response.text ?? '{}') || '{}');
    return NextResponse.json(parsed);
  } catch (error) {
    console.error('Gemini suggest-category failed:', error);
    return NextResponse.json(
      { error: 'پیشنهاد دسته‌بندی هوشمند در حال حاضر در دسترس نیست.' },
      { status: 500 }
    );
  }
}
