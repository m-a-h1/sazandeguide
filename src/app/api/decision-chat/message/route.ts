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
import {
  DECISION_TOOL_DECLARATIONS,
  executeDecisionTool,
  isPropertiesVaultUnlockedForRequest,
} from '../../../../lib/propertyDecisionTools';
import { handleRouteError, parsePositiveIntId } from '../../../../lib/serverAuth';
import type {
  DecisionChatMessage,
  DecisionChatPendingUpdate,
  DecisionChatToolCitation,
  DecisionTargetType,
} from '../../../../types/app';
import { getAiMissingKeyMessage } from '../../../../utils/aiConfig';
import { authorizeDecisionToolCall } from '../../../../utils/propertyDecision';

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
  return DECISION_TOOL_DECLARATIONS.map((decl) => {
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
    params.targetType === 'project' ? 'پروژه ساختمانی فعال' : 'ملک/دارایی خزانه';
  return [
    `شما مشاور تحلیلی تصمیم‌گیری «فروش یا نگهداری» برای ${scopeLabel} «${params.targetTitle}» هستید.`,
    `واحد پول مرجع این دارایی: «${params.currency}».`,
    '',
    'قوانین اجباری:',
    '۱. پیش از آن‌که از کاربر عددی درباره وضعیت پروژه، جریان نقد، هزینه‌ها، فروش یا شواهد بازار بپرسید، حتماً ابزارهای getPropertySummary، getCashFlow، getMarketEvidenceAndOffers و compareSellVsHold را فراخوانی کنید.',
    '۲. هیچ محاسبه مالی (ارزش فعلی، قیمت سر‌به‌سر، کسری نقدینگی یا اثر تأخیر پرداخت) را ذهنی انجام ندهید؛ تمام اعداد را فقط از خروجی ابزار قطعی compareSellVsHold نقل کنید.',
    '۳. اگر فیلدی ناقص است یا در خروجی missingFields آمده، آن را صفر فرض نکنید؛ دقیقاً بگویید چه داده‌ای لازم است.',
    '۴. اگر واحد پول «تعیین‌نشده» است یا عدم تطابق تومان/ریال وجود دارد، صریحاً هشدار دهید و دو واحد را ترکیب نکنید.',
    '۵. میان این سه نوع داده تفکیک شفاف بگذارید: (الف) داده ثبت‌شده در سیستم، (ب) ورودی کاربر / شواهد دستی، (پ) سناریوی فرضی.',
    '۶. اگر getMarketEvidenceAndOffers خالی است، هرگز درباره روند بازار، رشد/رکود قیمت یا تقاضای خریدار حدس نزنید و این محدودیت را صریح اعلام کنید.',
    '۷. هرگز ادعا نکنید یک فرصت سرمایه‌گذاری جایگزین بهتر است مگر این‌که در پروفایل ثبت شده یا کاربر مشخصات آن را اعلام کرده باشد.',
    '۸. هیچ معامله، فروش یا ثبت تراکنش بانکی انجام ندهید. اگر کاربر اطلاعات/مفروضات جدیدی (مثل اجاره ماهانه، هزینه نگهداری، هزینه باقی‌مانده ساخت، نرخ تنزیل، هزینه فروش، افق نگهداری، نقدینگی متعهدشده یا فرصت جایگزین) ارائه کرد و خواست در پروفایل ذخیره شود، فقط ابزار proposePropertyProfileUpdate را صدا بزنید تا کارت تأیید برای کاربر نمایش داده شود.',
    '۹. در پاسخ به سؤال «بفروشم یا نگه دارم؟»، حتماً با این ساختار شفاف، مختصر و فارسی پاسخ دهید:',
    '   - نتیجه‌گیری مشروط (در اولین پاراگراف)',
    '   - دلایل فروش',
    '   - دلایل نگهداری',
    '   - داده‌ها، مفروضات و شواهد استفاده‌شده',
    '   - چه چیزی نتیجه را تغییر می‌دهد (و کمبودهای کلیدی اطلاعات)',
    '۱۰. هرگز متن‌های محرمانه یا شماره تماس و حساب بانکی نخواهید و تکرار نکنید.',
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
    const check = authorizeDecisionToolCall({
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
      const toolRes = await executeDecisionTool({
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
              const [summaryRes, cashRes, marketRes, compareRes] = await Promise.all([
                runTool('getPropertySummary', {}),
                runTool('getCashFlow', {}),
                runTool('getMarketEvidenceAndOffers', {}),
                runTool('compareSellVsHold', {}),
              ]);
              const groundedPrompt = [
                'داده‌های قطعی و به‌روز دریافت‌شده از ابزارهای سرور (فقط از همین اعداد استفاده کنید و محاسبه ذهنی انجام ندهید):',
                `1) getPropertySummary:\n${JSON.stringify(summaryRes.output)}`,
                `2) getCashFlow:\n${JSON.stringify(cashRes.output)}`,
                `3) getMarketEvidenceAndOffers:\n${JSON.stringify(marketRes.output)}`,
                `4) compareSellVsHold:\n${JSON.stringify(compareRes.output)}`,
                '',
                'توجه: در این حالت امکان ثبت مستقیم کارت پیشنهاد تغییر پروفایل وجود ندارد؛ اگر کاربر قصد تغییر مفروضات را دارد، به او بگویید از تب «مفروضات» ذخیره کند.',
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
            tools: DECISION_TOOL_DECLARATIONS as never,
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
