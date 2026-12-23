import { NextRequest, NextResponse } from 'next/server';
import { Type, type Content, type FunctionDeclaration, type Part, type Schema } from '@google/genai';
import {
  appendDecisionChatMessages,
  createDecisionChatThread,
  getDecisionChatThread,
  verifyDecisionTargetOwnership,
} from '../../../../db/propertyDecisionRepo';
import { getActiveAiClient } from '../../../../lib/aiClient';
import { requirePropertiesAdmin } from '../../../../lib/propertiesVaultAuth';
import { isPropertiesVaultUnlockedForRequest } from '../../../../lib/propertyDecisionTools';
import {
  ADVISER_TOOL_DECLARATIONS,
  executeStrategicAdviserTool,
} from '../../../../lib/strategicAdviserTools';
import { handleRouteError, parsePositiveIntId } from '../../../../lib/serverAuth';
import type {
  DecisionChatMessage,
  DecisionChatPendingUpdate,
  DecisionChatToolCitation,
  DecisionTargetType,
} from '../../../../types/app';
import { getAiMissingKeyMessage } from '../../../../utils/aiConfig';
import { authorizeAdviserScope } from '../../../../utils/strategicAdviser';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function mapJsonTypeToGenAiType(raw: unknown): Type {
  switch (String(raw ?? '').toLowerCase()) {
    case 'object':
      return Type.OBJECT;
    case 'array':
      return Type.ARRAY;
    case 'number':
      return Type.NUMBER;
    case 'integer':
      return Type.INTEGER;
    case 'boolean':
      return Type.BOOLEAN;
    default:
      return Type.STRING;
  }
}

function convertSchemaNode(node: Record<string, unknown>): Schema {
  const out: Schema = {
    type: mapJsonTypeToGenAiType(node.type),
  };
  if (typeof node.description === 'string') {
    out.description = node.description;
  }
  if (Array.isArray(node.enum)) {
    out.enum = node.enum.map((v) => String(v));
  }
  if (node.properties && typeof node.properties === 'object' && !Array.isArray(node.properties)) {
    const props: Record<string, Schema> = {};
    for (const [k, v] of Object.entries(node.properties as Record<string, unknown>)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        props[k] = convertSchemaNode(v as Record<string, unknown>);
      }
    }
    out.properties = props;
  }
  if (Array.isArray(node.required) && node.required.length > 0) {
    out.required = node.required.map((r) => String(r));
  }
  return out;
}

function toGenerateContentDeclarations(): FunctionDeclaration[] {
  return ADVISER_TOOL_DECLARATIONS.map((decl) => {
    const hasProps = Object.keys(decl.parameters.properties ?? {}).length > 0;
    return {
      name: decl.name,
      description: decl.description,
      ...(hasProps ? { parameters: convertSchemaNode(decl.parameters) } : {}),
    };
  });
}

function isUnsupportedToolsError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return (
    msg.includes('function') ||
    msg.includes('tool') ||
    msg.includes('declaration') ||
    msg.includes('schema') ||
    msg.includes('not supported') ||
    msg.includes('unsupported')
  );
}

function parseTarget(
  targetTypeRaw: unknown,
  targetIdRaw: unknown
): { targetType: DecisionTargetType; targetId: number } | null {
  if (targetTypeRaw === 'portfolio') {
    const id = Number(String(targetIdRaw ?? '0'));
    if (id !== 0) return null;
    return { targetType: 'portfolio', targetId: 0 };
  }
  if (targetTypeRaw !== 'project' && targetTypeRaw !== 'property_asset') {
    return null;
  }
  const targetId = parsePositiveIntId(String(targetIdRaw ?? ''));
  if (!targetId) return null;
  return { targetType: targetTypeRaw, targetId };
}

function buildSystemInstruction(params: {
  targetType: DecisionTargetType;
  targetTitle: string;
  currency: string;
}): string {
  const scopeLabel =
    params.targetType === 'portfolio'
      ? 'کل مجموعه و تمام پروژه‌های در دست ساخت'
      : params.targetType === 'project'
        ? `تمرکز روی پروژه «${params.targetTitle}»`
        : `تمرکز روی دارایی خزانه «${params.targetTitle}»`;

  return [
    `شما مشاور راهبردی «نقدینگی، زمان فروش و مهار تورم» برای ${scopeLabel} هستید.`,
    `واحد پول مرجع: «${params.currency}».`,
    '',
    'مأموریت اصلی (به‌جای مقایسه قیمت ملک):',
    'کاربر به‌دلیل نوسان شدید قیمت‌ها، به دنبال نظر دادن درباره «مناسب بودن یا نبودن قیمت فروش خانه» نیست. هرگز قیمت ملک را مقایسه نکنید و درباره گران/ارزان/منصفانه بودن قیمت قضاوت نکنید.',
    'تمام تحلیل شما باید روی ۳ محور واقعی متمرکز باشد:',
    '۱. کفایت نقدینگی: آیا موجودی نقد پس از کسر ذخیره احتیاطی و با لحاظ چک‌ها، فاکتورها، دریافتی‌های فروش و برآورد باقی‌مانده ساخت، پاسخگوی پروژه‌های در دست ساخت هست؟ اگر نه، کسری چقدر و در چه تاریخی رخ می‌دهد؟',
    '۲. زمان‌بندی فروش و سرعت جذب نقدینگی: بر اساس آمار واقعی فروش و لیست انتظار، اگر نیاز نقدی مهمی در افق پیش‌رو داریم آیا بهتر است همین الان اقدام به فروش کنیم یا فضا برای صبر هست؟ (نکته مهم: بخش الگوی فصلی خریدوفروش هنوز در سامانه متصل نشده است — هرگز درباره رکود عید، زمستان یا فصول دیگر عدد و الگوی فصلی ساختگی ارائه ندهید و صریح بگویید این داده هنوز متصل نیست.)',
    '۳. مهار تورم و تبدیل نقدینگی مازاد به دارایی: اگر نقدینگی مازاد بالاتر از ذخیره احتیاطی و سقف نقد راکد داریم، نگهداری آن باعث افت قدرت خرید می‌شود. اولویت‌بندی تبدیل مازاد همیشه به این ترتیب است:',
    '   - اولویت اول: خرید و تأمین مصالح ضروری/کمبود پروژه‌های در دست ساخت از بخش انبارداری (مرتبط با مراحل پیشرفت)',
    '   - اولویت دوم: تبدیل باقی‌مانده مازاد به زمین یا دارایی‌های واقعی و ضدتورم',
    '',
    'قوانین اجباری:',
    '۱. پیش از پاسخ، ابزارهای getPortfolioLiquiditySnapshot، getSalesVelocityAndTiming، getWarehouseShortagesAndProcessLinks، getOperationalSignalsAndAssets و evaluateCashAllocationPlan را فراخوانی کنید.',
    '۲. هیچ محاسبه مالی (کسری، مازاد، افت قدرت خرید یا تأخیر پرداخت) را ذهنی انجام ندهید؛ تمام اعداد را فقط از خروجی ابزارهای سرور نقل کنید.',
    '۳. اگر واحدی «تعیین‌نشده» است یا هشدار ترکیب تومان/ریال وجود دارد، در یک جمله کوتاه هشدار دهید.',
    '۴. اگر قفل خزانه املاک بسته است و به سؤال مربوط بود، خیلی کوتاه اشاره کنید که املاک خزانه لحاظ نشده‌اند.',
    '۵. اگر کاربر خواست ذخیره احتیاطی، سقف نقد راکد، افق زمانی یا فرض درصد تورم را تغییر دهد، فقط ابزار proposeStrategySettingsUpdate را صدا بزنید تا کارت تأیید نمایش داده شود.',
    '۶. درباره بخش الگوی فصلی خریدوفروش (مثل عید یا زمستان) هرگز عدد و فرض ساختگی ندهید؛ فقط اگر به سؤال مربوط بود در یک جمله کوتاه بگویید این داده هنوز متصل نیست.',
    '',
    'لحن و طول پاسخ (بسیار مهم):',
    '- ساده، صمیمی، روان و به‌دور از اصطلاحات پیچیده و گزارش‌های طولانی بنویسید.',
    '- به‌صورت پیش‌فرض فقط اصل مطلب را در حداکثر ۳ تا ۶ خط کوتاه بگویید. از تیتربندی‌های متعدد، فهرست‌های بلند، تکرار نام همه بخش‌ها و نوشتن متن طولانی اکیداً خودداری کنید.',
    '- مستقیم به سؤال کاربر جواب بدهید: مثلاً اگر پرسید نقدینگی کافی است یا نه، همان اول بگویید «کافی است / کم است»، مبلغ دقیق و مهم‌ترین اقدام بعدی را در ۲ تا ۴ خط خلاصه کنید.',
    '- فقط اگر کاربر صریحاً خواست (مثل «توضیح بیشتر»، «جزئیات»، «کامل بگو»، «چرا؟») پاسخ مفصل‌تر با جزئیات اعداد و بخش‌ها بدهید.',
    '- در پایان پاسخ‌های کوتاه، در صورت نیاز فقط یک خط کوتاه اضافه کنید: «اگر جزئیات یا اعداد بیشتر می‌خواهید، بگویید.»',
  ].join('\n');
}

function makeMessageId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function POST(request: NextRequest) {
  const { auth, response } = await requirePropertiesAdmin(request);
  if (response || !auth) return response!;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'اطلاعات ارسال نشده است.' }, { status: 400 });
    }
    const obj = body as Record<string, unknown>;
    const target = parseTarget(obj.targetType, obj.targetId);
    if (!target) {
      return NextResponse.json(
        { error: 'شناسه یا نوع ملک/پروژه نامعتبر است.' },
        { status: 400 }
      );
    }

    const userText =
      typeof obj.message === 'string' ? obj.message.trim().slice(0, 4000) : '';
    if (!userText) {
      return NextResponse.json(
        { error: 'متن پیام نمی‌تواند خالی باشد.' },
        { status: 400 }
      );
    }

    const vault = await isPropertiesVaultUnlockedForRequest(request, auth.dbUserId);
    const ownership = await verifyDecisionTargetOwnership(
      auth.dbUserId,
      target.targetType,
      target.targetId
    );
    const check = authorizeAdviserScope({
      actorType: auth.actorType,
      builderId: auth.dbUserId,
      vaultUnlocked: vault.unlocked,
      targetType: target.targetType,
      targetId: target.targetId,
      recordOwnerBuilderId: ownership.ownerBuilderId,
    });
    if (!check.allowed) {
      return NextResponse.json(
        {
          error: check.reason,
          locked: target.targetType === 'property_asset' && !vault.unlocked,
        },
        { status: check.status ?? 403 }
      );
    }

    const active = await getActiveAiClient('propertyDecisionChat');
    if (!active) {
      return NextResponse.json(
        {
          error: getAiMissingKeyMessage('gemini'),
          missingAiConfig: true,
        },
        { status: 503 }
      );
    }

    let thread = null;
    if (obj.threadId !== undefined && obj.threadId !== null && obj.threadId !== '') {
      const parsedThreadId = parsePositiveIntId(String(obj.threadId));
      if (!parsedThreadId) {
        return NextResponse.json(
          { error: 'شناسه گفت‌وگو نامعتبر است.' },
          { status: 400 }
        );
      }
      thread = await getDecisionChatThread({
        builderId: auth.dbUserId,
        actorId: auth.actorId,
        threadId: parsedThreadId,
      });
      if (!thread) {
        return NextResponse.json(
          { error: 'گفت‌وگوی انتخاب‌شده یافت نشد.' },
          { status: 404 }
        );
      }
      if (
        thread.targetType !== target.targetType ||
        thread.targetId !== target.targetId
      ) {
        return NextResponse.json(
          {
            error:
              'این گفت‌وگو متعلق به ملک/پروژه دیگری است. برای جلوگیری از تداخل داده‌ها یک گفت‌وگوی جدید باز کنید.',
          },
          { status: 409 }
        );
      }
    } else {
      const initialTitle =
        userText.length > 48 ? `${userText.slice(0, 48)}...` : userText;
      thread = await createDecisionChatThread({
        builderId: auth.dbUserId,
        actorId: auth.actorId,
        targetType: target.targetType,
        targetId: target.targetId,
        targetTitle: ownership.title,
        title: initialTitle,
      });
    }

    const priorMessages = thread.messages.slice(-10);
    const historyBlock =
      priorMessages.length > 0
        ? [
            'سوابق گفت‌وگوی همین ملک (فقط برای حفظ زمینه):',
            ...priorMessages.map(
              (m) =>
                `${m.role === 'user' ? 'کاربر' : 'مشاور'}: ${m.content.slice(0, 1200)}`
            ),
            '',
          ].join('\n')
        : '';

    const systemInstruction = buildSystemInstruction({
      targetType: target.targetType,
      targetTitle: ownership.title,
      currency: ownership.currency,
    });

    const citationsMap = new Map<string, DecisionChatToolCitation>();
    let latestPendingUpdate: DecisionChatPendingUpdate | null = null;

    const baseUserPrompt = `${historyBlock}پیام جدید کاربر:\n${userText}`;
    let finalReply = '';
    const MAX_ROUNDS = 5;

    const runTool = async (
      toolName: string,
      args: Record<string, unknown>
    ) => {
      const toolRes = await executeStrategicAdviserTool({
        auth,
        vaultUnlocked: vault.unlocked,
        targetType: target.targetType,
        targetId: target.targetId,
        toolName,
        args,
      });
      if (toolRes.citation) {
        citationsMap.set(toolRes.citation.toolName, toolRes.citation);
      }
      if (toolRes.pendingUpdate) {
        latestPendingUpdate = toolRes.pendingUpdate;
      }
      return toolRes;
    };

    try {
      if (active.provider === 'gapgpt') {
        // GapGPT proxies standard Gemini generateContent (not /v1/interactions).
        const functionDeclarations = toGenerateContentDeclarations();
        const contents: Content[] = [
          { role: 'user', parts: [{ text: baseUserPrompt }] },
        ];
        let toolCallSucceeded = false;

        for (let round = 0; round < MAX_ROUNDS; round++) {
          let genResponse;
          try {
            genResponse = await active.client.models.generateContent({
              model: active.model,
              contents,
              config: {
                systemInstruction,
                tools: [{ functionDeclarations }],
              },
            });
            toolCallSucceeded = true;
          } catch (gapToolErr) {
            // If the proxy/model rejects function declarations on round 0,
            // pre-fetch the 4 read-only backend tools and run a grounded single-pass answer.
            if (round === 0 && !toolCallSucceeded && isUnsupportedToolsError(gapToolErr)) {
              const [liqRes, salesRes, whRes, opsRes, allocRes] = await Promise.all([
                runTool('getPortfolioLiquiditySnapshot', {}),
                runTool('getSalesVelocityAndTiming', {}),
                runTool('getWarehouseShortagesAndProcessLinks', {}),
                runTool('getOperationalSignalsAndAssets', {}),
                runTool('evaluateCashAllocationPlan', {}),
              ]);
              const groundedPrompt = [
                'داده‌های قطعی و به‌روز دریافت‌شده از ابزارهای سرور (فقط از همین اعداد استفاده کنید و محاسبه ذهنی انجام ندهید):',
                `1) getPortfolioLiquiditySnapshot:\n${JSON.stringify(liqRes.output)}`,
                `2) getSalesVelocityAndTiming:\n${JSON.stringify(salesRes.output)}`,
                `3) getWarehouseShortagesAndProcessLinks:\n${JSON.stringify(whRes.output)}`,
                `4) getOperationalSignalsAndAssets:\n${JSON.stringify(opsRes.output)}`,
                `5) evaluateCashAllocationPlan:\n${JSON.stringify(allocRes.output)}`,
                '',
                'توجه: در این حالت امکان نمایش کارت پیشنهاد ذخیره تنظیمات وجود ندارد؛ اگر کاربر خواست تنظیمات راهبردی را تغییر دهد، به او بگویید از پنل «تنظیمات راهبردی» ذخیره کند.',
                '',
                baseUserPrompt,
              ].join('\n\n');
              const fallbackRes = await active.client.models.generateContent({
                model: active.model,
                contents: groundedPrompt,
                config: { systemInstruction },
              });
              finalReply = (fallbackRes.text ?? '').trim();
              break;
            }
            throw gapToolErr;
          }

          const functionCalls = genResponse.functionCalls ?? [];
          if (functionCalls.length === 0) {
            finalReply = (genResponse.text ?? '').trim();
            break;
          }

          const modelContent = genResponse.candidates?.[0]?.content;
          if (modelContent) {
            contents.push(modelContent);
          }

          const responseParts: Part[] = [];
          for (const call of functionCalls) {
            const toolName = call.name ?? '';
            const args =
              call.args && typeof call.args === 'object' && !Array.isArray(call.args)
                ? (call.args as Record<string, unknown>)
                : {};
            const toolRes = await runTool(toolName, args);
            responseParts.push({
              functionResponse: {
                name: toolName,
                ...(call.id ? { id: call.id } : {}),
                response: { output: toolRes.output },
              },
            });
          }

          contents.push({
            role: 'user',
            parts: responseParts,
          });
        }
      } else {
        // Direct Gemini uses the Interactions API.
        const turnInput: Array<Record<string, unknown>> = [
          {
            type: 'text',
            text: baseUserPrompt,
          },
        ];

        for (let round = 0; round < MAX_ROUNDS; round++) {
          const interaction = await active.client.interactions.create({
            model: active.model,
            store: false,
            system_instruction: systemInstruction,
            tools: ADVISER_TOOL_DECLARATIONS as never,
            input: (round === 0 && turnInput.length === 1
              ? turnInput[0].text
              : turnInput) as never,
          });

          const steps = Array.isArray(interaction.steps)
            ? (interaction.steps as Array<Record<string, unknown>>)
            : [];
          const functionCalls = steps.filter((s) => s.type === 'function_call');

          if (functionCalls.length === 0) {
            finalReply =
              typeof interaction.output_text === 'string'
                ? interaction.output_text.trim()
                : '';
            break;
          }

          for (const step of steps) {
            turnInput.push(step);
          }

          for (const call of functionCalls) {
            const callId = typeof call.id === 'string' ? call.id : makeMessageId('call');
            const toolName = typeof call.name === 'string' ? call.name : '';
            const args =
              call.arguments &&
              typeof call.arguments === 'object' &&
              !Array.isArray(call.arguments)
                ? (call.arguments as Record<string, unknown>)
                : {};

            const toolRes = await runTool(toolName, args);

            turnInput.push({
              type: 'function_result',
              call_id: callId,
              name: toolName,
              result: JSON.stringify(toolRes.output),
            });
          }
        }
      }
    } catch (aiError) {
      const detail =
        aiError instanceof Error ? aiError.message : 'خطای ارتباط با سرویس هوش مصنوعی';
      if (active.provider === 'gapgpt') {
        return NextResponse.json(
          {
            error:
              `دریافت پاسخ از GapGPT با مدل «${active.model}» ناموفق بود. لطفاً در تنظیمات هوش مصنوعی، یکی از مدل‌های سازگار با generateContent و فراخوانی ابزار (پیشنهاد: gemini-2.5-pro یا gemini-2.5-flash) را انتخاب کنید.`,
            provider: active.provider,
            detail: detail.slice(0, 300),
          },
          { status: 502 }
        );
      }
      return NextResponse.json(
        {
          error: 'دریافت پاسخ از سرویس هوش مصنوعی با خطا مواجه شد.',
          provider: active.provider,
          detail: detail.slice(0, 300),
        },
        { status: 502 }
      );
    }

    if (!finalReply) {
      finalReply =
        'نتوانستم پاسخ نهایی کاملی از مدل دریافت کنم. لطفاً سؤال را کمی دقیق‌تر بپرسید یا دوباره تلاش کنید.';
    }

    const nowIso = new Date().toISOString();
    const userMessage: DecisionChatMessage = {
      id: makeMessageId('usr'),
      role: 'user',
      content: userText,
      createdAt: nowIso,
    };
    const assistantMessage: DecisionChatMessage = {
      id: makeMessageId('ast'),
      role: 'assistant',
      content: finalReply,
      createdAt: new Date().toISOString(),
      citations: Array.from(citationsMap.values()),
      pendingUpdate: latestPendingUpdate,
    };

    const nextTitle =
      thread.messages.length === 0
        ? userText.length > 48
          ? `${userText.slice(0, 48)}...`
          : userText
        : undefined;

    const updatedThread = await appendDecisionChatMessages({
      builderId: auth.dbUserId,
      actorId: auth.actorId,
      threadId: thread.id,
      messages: [userMessage, assistantMessage],
      newTitle: nextTitle,
    });

    return NextResponse.json(
      {
        thread: updatedThread ?? thread,
        userMessage,
        assistantMessage,
      },
      { headers: { 'Cache-Control': 'no-store, private' } }
    );
  } catch (error) {
    return handleRouteError(error, 'خطا در پردازش پیام مشاوره تصمیم‌گیری.');
  }
}
