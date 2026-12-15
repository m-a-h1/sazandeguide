import { NextRequest, NextResponse } from 'next/server';
import { getOrCreateAiConfigDoc } from '../../../../../db/aiConfigRepo';
import { createAdHocAiClient } from '../../../../../lib/aiClient';
import { handleRouteError, requireSuperAdmin } from '../../../../../lib/serverAuth';
import {
  getAiMissingKeyMessage,
  normalizeAiProvider,
  normalizeAiTaskKey,
  resolveGapgptModelForTask,
  validateGapgptApiVersion,
  validateGapgptBaseUrl,
  validateGapgptModel,
  validateGapgptTaskModels,
} from '../../../../../utils/aiConfig';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const { admin, response } = await requireSuperAdmin(request);
  if (response || !admin) return response!;

  try {
    const body = await request.json().catch(() => ({}));
    const saved = await getOrCreateAiConfigDoc();

    const provider =
      body?.provider !== undefined
        ? normalizeAiProvider(body.provider)
        : saved.provider;
    if (!provider) {
      return NextResponse.json(
        { error: 'روش اتصال انتخاب‌شده معتبر نیست.' },
        { status: 400 }
      );
    }

    const urlCheck = validateGapgptBaseUrl(
      body?.gapgptBaseUrl !== undefined ? body.gapgptBaseUrl : saved.gapgptBaseUrl
    );
    if (!urlCheck.valid || !urlCheck.url) {
      return NextResponse.json(
        { error: urlCheck.error || 'آدرس سرویس GapGPT معتبر نیست.' },
        { status: 400 }
      );
    }

    const versionCheck = validateGapgptApiVersion(
      body?.gapgptApiVersion !== undefined
        ? body.gapgptApiVersion
        : saved.gapgptApiVersion
    );
    if (!versionCheck.valid || !versionCheck.version) {
      return NextResponse.json(
        { error: versionCheck.error || 'نسخه API معتبر نیست.' },
        { status: 400 }
      );
    }

    const modelCheck = validateGapgptModel(
      body?.gapgptModel !== undefined ? body.gapgptModel : saved.gapgptModel
    );
    if (!modelCheck.valid || !modelCheck.model) {
      return NextResponse.json(
        { error: modelCheck.error || 'نام مدل معتبر نیست.' },
        { status: 400 }
      );
    }

    const taskModelsCheck = validateGapgptTaskModels(
      body?.gapgptTaskModels,
      saved.gapgptTaskModels
    );
    if (!taskModelsCheck.valid || !taskModelsCheck.taskModels) {
      return NextResponse.json(
        { error: taskModelsCheck.error || 'نام مدل وظایف معتبر نیست.' },
        { status: 400 }
      );
    }

    const requestedTask =
      body?.task !== undefined ? normalizeAiTaskKey(body.task) : null;
    if (body?.task !== undefined && !requestedTask) {
      return NextResponse.json(
        { error: 'وظیفهٔ انتخاب‌شده برای آزمایش معتبر نیست.' },
        { status: 400 }
      );
    }

    const effectiveModel = requestedTask
      ? resolveGapgptModelForTask(
          modelCheck.model,
          taskModelsCheck.taskModels,
          requestedTask
        )
      : modelCheck.model;

    const draftKey =
      typeof body?.gapgptApiKey === 'string' ? body.gapgptApiKey.trim() : '';
    const effectiveGapgptKey = draftKey || saved.gapgptApiKey;

    const active = createAdHocAiClient({
      provider,
      gapgptApiKey: effectiveGapgptKey,
      gapgptBaseUrl: urlCheck.url,
      gapgptApiVersion: versionCheck.version,
      gapgptModel: effectiveModel,
    });

    if (!active) {
      return NextResponse.json(
        { error: getAiMissingKeyMessage(provider) },
        { status: 400 }
      );
    }

    const result = await active.client.models.generateContent({
      model: active.model,
      contents: 'سلام! فقط با یک جمله کوتاه فارسی بگو آماده هستی.',
    });

    const text = (result.text ?? '').trim();
    if (!text) {
      return NextResponse.json(
        { error: 'پاسخی از سرویس هوش مصنوعی دریافت نشد.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      provider: active.provider,
      model: active.model,
      replyPreview: text.slice(0, 180),
    });
  } catch (error) {
    const detail = error instanceof Error && error.message ? error.message : '';
    if (detail) {
      return NextResponse.json(
        { error: `خطا در ارتباط با سرویس هوش مصنوعی: ${detail}` },
        { status: 502 }
      );
    }
    return handleRouteError(error, 'آزمایش اتصال هوش مصنوعی انجام نشد.');
  }
}
