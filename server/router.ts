import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  ChatAttachment,
  CouncilOpinion,
  CouncilResult,
  EscalationPack,
  ModelDefinition,
  ProjectSettings,
  ProposedToolCall,
  RoutingAttempt,
  RoutingBadge,
  TaskPriorityType,
  ThinkingLevel,
} from '../src/types';
import {
  getGeminiKeySlots,
  getPriorities,
  getSecretValue,
  isProviderEnabled,
  MODEL_CATALOG,
} from './store';

interface StructuredModelResponse {
  answer: string;
  confidence: number;
  risks: string[];
  reasoningSummary: string;
  proposedTools: Array<{
    toolName: ProposedToolCall['toolName'];
    summary: string;
    riskLevel: 'low' | 'medium' | 'high';
    arguments: Record<string, unknown>;
  }>;
}

const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    answer: {
      type: 'string',
      description: 'الإجابة النهائية الواضحة باللغة العربية.',
    },
    confidence: {
      type: 'number',
      description: 'نسبة الثقة الموضوعية من 0 إلى 100. إذا كان هناك غموض أو نقص بيانات أو تعارض، خفض النسبة تحت 80.',
    },
    risks: {
      type: 'array',
      items: { type: 'string' },
      description: 'قائمة مختصرة بالمخاطر أو النقاط التي تحتاج تحققاً يدوياً.',
    },
    reasoningSummary: {
      type: 'string',
      description: 'ملخص موجز لمنهجية الحل وسبب تقدير نسبة الثقة.',
    },
    proposedTools: {
      type: 'array',
      description: 'الأدوات المنظمة المقترحة للتنفيذ بعد تأكيد الأدمن اليدوي فقط.',
      items: {
        type: 'object',
        properties: {
          toolName: {
            type: 'string',
            enum: ['propose_file_edit', 'adjust_wallet_balance', 'create_sandbox_app', 'query_central_ledger'],
          },
          summary: { type: 'string' },
          riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
          argumentsJson: {
            type: 'string',
            description: 'كائن JSON نصي يمثل معاملات الأداة.',
          },
        },
        required: ['toolName', 'summary', 'riskLevel', 'argumentsJson'],
      },
    },
  },
  required: ['answer', 'confidence', 'risks', 'reasoningSummary', 'proposedTools'],
} as const;

const STRUCTURED_SYSTEM_CONTRACT = `
أعد الإجابة دائماً بصيغة JSON صالحة تماماً تطابق الحقول التالية:
- answer: الإجابة العربية التفصيلية والعملية.
- confidence: رقم بين 0 و 100 يمثل ثقتك الفعلية (استخدم أقل من 80 إذا كانت المعلومات ناقصة أو المهمة عالية المخاطر أو توجد افتراضات).
- risks: مصفوفة نصوص بالمخاطر أو التحذيرات.
- reasoningSummary: ملخص موجز للاستنتاج.
- proposedTools: مصفوفة من الأدوات الاختيارية (كل عنصر يحتوي toolName, summary, riskLevel, argumentsJson).
الأدوات المتاحة:
1. propose_file_edit: argumentsJson = {"path": "مسار/الملف", "updatedContent": "المحتوى الكامل", "reason": "سبب التعديل"}
2. adjust_wallet_balance: argumentsJson = {"accountId": "acc_player_01", "type": "credit"|"debit", "amount": 100, "reason": "سبب العملية"}
3. create_sandbox_app: argumentsJson = {"title": "اسم اللعبة/الواجهة", "description": "وصف قصير", "html": "كود HTML5 كامل ذاتي الاحتواء"}
4. query_central_ledger: argumentsJson = {"filter": "all"|"accounts"|"transactions"}
لا تنفذ شيئاً تلقائياً؛ جميع الأدوات تمر بمراجعة وتأكيد يدوي من الأدمن.
`.trim();

function buildUserContextText(
  prompt: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  attachments: ChatAttachment[],
  settings: ProjectSettings
): string {
  const parts: string[] = [];
  parts.push(`المستودع النشط: ${settings.repoFullName} | الفرع: ${settings.branch}`);
  if (history.length > 0) {
    const recent = history.slice(-6);
    parts.push('سياق المحادثة الأخيرة:');
    for (const h of recent) {
      parts.push(`[${h.role === 'user' ? 'الأدمن' : 'الوكيل'}]: ${h.content.slice(0, 1200)}`);
    }
  }
  const textFiles = attachments.filter((a) => a.kind === 'file' && a.textContent);
  if (textFiles.length > 0) {
    parts.push('ملفات مرفقة:');
    for (const f of textFiles) {
      parts.push(`--- ${f.name} ---\n${f.textContent!.slice(0, 8000)}`);
    }
  }
  parts.push(`طلب الأدمن الحالي:\n${prompt}`);
  return parts.join('\n\n');
}

function parseStructuredPayload(rawText: string): StructuredModelResponse {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        parsed = JSON.parse(match[0]) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed) {
    return {
      answer: rawText.trim() || 'لم يرجع النموذج نصاً.',
      confidence: 74,
      risks: ['أرجع النموذج استجابة نصية حرة خارج بنية JSON المطلوبة؛ يُنصح بالمراجعة اليدوية.'],
      reasoningSummary: 'تم تمرير النص مباشرة مع خفض درجة الثقة احتياطياً لعدم مطابقة التنسيق المهيكل.',
      proposedTools: [],
    };
  }

  const rawTools = Array.isArray(parsed.proposedTools) ? parsed.proposedTools : [];
  const validToolNames = new Set([
    'propose_file_edit',
    'adjust_wallet_balance',
    'create_sandbox_app',
    'query_central_ledger',
  ]);
  const proposedTools: StructuredModelResponse['proposedTools'] = [];

  for (const t of rawTools) {
    if (!t || typeof t !== 'object') continue;
    const obj = t as Record<string, unknown>;
    const toolName = String(obj.toolName ?? '');
    if (!validToolNames.has(toolName)) continue;

    let args: Record<string, unknown> = {};
    if (typeof obj.argumentsJson === 'string') {
      try {
        const parsedArgs = JSON.parse(obj.argumentsJson);
        if (parsedArgs && typeof parsedArgs === 'object') args = parsedArgs as Record<string, unknown>;
      } catch {
        args = { raw: obj.argumentsJson };
      }
    } else if (obj.arguments && typeof obj.arguments === 'object') {
      args = obj.arguments as Record<string, unknown>;
    }

    const riskRaw = String(obj.riskLevel ?? 'medium');
    proposedTools.push({
      toolName: toolName as ProposedToolCall['toolName'],
      summary: String(obj.summary ?? toolName),
      riskLevel: riskRaw === 'low' || riskRaw === 'high' ? riskRaw : 'medium',
      arguments: args,
    });
  }

  const rawConf = Number(parsed.confidence);
  const scaledConf = Number.isFinite(rawConf) && rawConf > 0 && rawConf <= 1 ? rawConf * 100 : rawConf;
  const confidence = Number.isFinite(scaledConf) ? Math.max(0, Math.min(100, Math.round(scaledConf))) : 75;
  const risks = Array.isArray(parsed.risks)
    ? parsed.risks.map((r) => String(r)).filter(Boolean).slice(0, 8)
    : [];

  return {
    answer: String(parsed.answer ?? '').trim() || rawText.trim(),
    confidence,
    risks,
    reasoningSummary: String(parsed.reasoningSummary ?? '').trim(),
    proposedTools,
  };
}

function getEffectiveThinkingLevel(modelId: string, desired: ThinkingLevel): ThinkingLevel {
  if (desired === 'minimal' && (modelId === 'gemini-4-neon' || modelId === 'gemini-4-carbon')) {
    return 'low';
  }
  return desired;
}

function extractBase64Data(dataUrl?: string): { mimeType: string; data: string } | null {
  if (!dataUrl) return null;
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}

function classifyErrorStatus(err: unknown): { statusCode?: number; reason: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('429') || msg.toLowerCase().includes('resource_exhausted') || msg.toLowerCase().includes('quota')) {
    return { statusCode: 429, reason: 'تجاوز حد الطلبات (429 / Quota)' };
  }
  if (msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout')) {
    return { statusCode: 408, reason: 'انتهاء مهلة الاستجابة (Timeout)' };
  }
  if (msg.includes('401') || msg.includes('403') || msg.toLowerCase().includes('api_key_invalid')) {
    return { statusCode: 403, reason: 'مفتاح غير صالح أو صلاحية مرفوضة' };
  }
  if (msg.includes('404')) {
    return { statusCode: 404, reason: 'النموذج غير متاح (404)' };
  }
  return { reason: msg.slice(0, 180) || 'خطأ غير متوقع في الاستدعاء' };
}

async function callGeminiModel(params: {
  model: ModelDefinition;
  key: string;
  systemInstruction: string;
  userText: string;
  attachments: ChatAttachment[];
  thinkingLevel: ThinkingLevel;
}): Promise<string> {
  const ai = new GoogleGenAI({
    apiKey: params.key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const imageBlocks: Array<{ type: 'image'; mime_type: string; data: string }> = [];
  for (const att of params.attachments) {
    if (att.kind === 'image') {
      const parsed = extractBase64Data(att.dataUrl);
      if (parsed) {
        imageBlocks.push({
          type: 'image',
          mime_type: parsed.mimeType,
          data: parsed.data,
        });
      }
    }
  }

  const input =
    imageBlocks.length > 0
      ? [...imageBlocks, { type: 'text' as const, text: params.userText }]
      : params.userText;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('انتهاء مهلة استجابة Gemini API (Timeout).')), 35000);
  });

  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model: params.model.id,
        input,
        system_instruction: `${params.systemInstruction}\n\n${STRUCTURED_SYSTEM_CONTRACT}`,
        generation_config: params.model.supportsThinking
          ? { thinking_level: getEffectiveThinkingLevel(params.model.id, params.thinkingLevel) }
          : undefined,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: RESPONSE_JSON_SCHEMA as unknown as Record<string, unknown>,
        },
        store: false,
      }),
      timeoutPromise,
    ]);

    const text = interaction.output_text ?? '';
    if (!text.trim()) {
      throw new Error('استجابة فارغة من Gemini API.');
    }
    return text;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const OPENAI_COMPAT_ENDPOINTS: Record<string, string> = {
  openai: 'https://api.openai.com/v1/chat/completions',
  deepseek: 'https://api.deepseek.com/chat/completions',
  groq: 'https://api.groq.com/openai/v1/chat/completions',
  mistral: 'https://api.mistral.ai/v1/chat/completions',
  xai: 'https://api.x.ai/v1/chat/completions',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
};

async function callOpenAICompatible(params: {
  model: ModelDefinition;
  key: string;
  systemInstruction: string;
  userText: string;
  attachments: ChatAttachment[];
  temperature: number;
}): Promise<string> {
  const endpoint = OPENAI_COMPAT_ENDPOINTS[params.model.provider];
  if (!endpoint) throw new Error(`مزود غير مدعوم: ${params.model.provider}`);

  const contentParts: Array<Record<string, unknown>> = [{ type: 'text', text: params.userText }];
  if (params.model.supportsVision) {
    for (const att of params.attachments) {
      if (att.kind === 'image' && att.dataUrl) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: att.dataUrl },
        });
      }
    }
  }

  const body: Record<string, unknown> = {
    model: params.model.id,
    messages: [
      { role: 'system', content: `${params.systemInstruction}\n\n${STRUCTURED_SYSTEM_CONTRACT}` },
      { role: 'user', content: contentParts.length === 1 ? params.userText : contentParts },
    ],
  };
  if (params.model.supportsTemperature) {
    body.temperature = params.temperature;
  }
  if (params.model.provider === 'openai' && params.model.id !== 'o3-mini') {
    body.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${params.key}`,
      'Content-Type': 'application/json',
    };
    if (params.model.provider === 'openrouter') {
      headers['HTTP-Referer'] = process.env.APP_URL || 'https://nawat-studio.local';
      headers['X-Title'] = 'Nawat Studio';
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 180)}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = json.choices?.[0]?.message?.content ?? '';
    if (!text.trim()) throw new Error('استجابة فارغة من المزود.');
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

async function callAnthropic(params: {
  model: ModelDefinition;
  key: string;
  systemInstruction: string;
  userText: string;
  attachments: ChatAttachment[];
  temperature: number;
}): Promise<string> {
  const blocks: Array<Record<string, unknown>> = [];
  for (const att of params.attachments) {
    if (att.kind === 'image') {
      const parsed = extractBase64Data(att.dataUrl);
      if (parsed) {
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: parsed.mimeType, data: parsed.data },
        });
      }
    }
  }
  blocks.push({ type: 'text', text: params.userText });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': params.key,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: params.model.id,
        max_tokens: 2048,
        temperature: params.temperature,
        system: `${params.systemInstruction}\n\n${STRUCTURED_SYSTEM_CONTRACT}`,
        messages: [{ role: 'user', content: blocks }],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`HTTP ${res.status}: ${errBody.slice(0, 180)}`);
    }
    const json = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const text = json.content?.find((b) => b.type === 'text')?.text ?? '';
    if (!text.trim()) throw new Error('استجابة فارغة من Anthropic.');
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

export async function invokeSingleModel(params: {
  model: ModelDefinition;
  key: string;
  systemInstruction: string;
  userText: string;
  attachments: ChatAttachment[];
  settings: ProjectSettings;
}): Promise<StructuredModelResponse> {
  let rawText = '';
  if (params.model.provider === 'gemini') {
    rawText = await callGeminiModel({
      model: params.model,
      key: params.key,
      systemInstruction: params.systemInstruction,
      userText: params.userText,
      attachments: params.attachments,
      thinkingLevel: params.settings.thinkingLevel,
    });
  } else if (params.model.provider === 'anthropic') {
    rawText = await callAnthropic({
      model: params.model,
      key: params.key,
      systemInstruction: params.systemInstruction,
      userText: params.userText,
      attachments: params.attachments,
      temperature: params.settings.temperature,
    });
  } else {
    rawText = await callOpenAICompatible({
      model: params.model,
      key: params.key,
      systemInstruction: params.systemInstruction,
      userText: params.userText,
      attachments: params.attachments,
      temperature: params.settings.temperature,
    });
  }
  return parseStructuredPayload(rawText);
}

export function buildEscalationPack(params: {
  originalPrompt: string;
  affectedFiles: string[];
  diffPreview: string;
  confidence: number;
  reason: string;
  risks: string[];
  modelUsed: string;
  councilConflict?: string;
}): EscalationPack {
  const filesLine = params.affectedFiles.length > 0 ? params.affectedFiles.join(', ') : 'لا توجد ملفات معدلة بعد';
  const risksBlock =
    params.risks.length > 0 ? params.risks.map((r, i) => `${i + 1}. ${r}`).join('\n') : 'لا توجد تفاصيل إضافية';

  const readyPrompt = [
    'أحتاج مراجعة وتحقيق معمّق لهذه المهمة بعد إيقاف التنفيذ التلقائي عبر بوابة الثقة في نواة ستوديو:',
    '',
    `السبب الرئيسي للإيقاف: ${params.reason}`,
    `نسبة الثقة المُسجلة: ${params.confidence}%`,
    `النموذج المُنفّذ: ${params.modelUsed}`,
    params.councilConflict ? `تعارض وضع التحكيم (Council Mode): ${params.councilConflict}` : '',
    '',
    'الأمر الأصلي:',
    params.originalPrompt,
    '',
    `الملفات المتأثرة: ${filesLine}`,
    params.diffPreview ? `\nالـ Diff المقترح:\n\`\`\`diff\n${params.diffPreview}\n\`\`\`` : '',
    '',
    'قائمة المخاطر والشكوك:',
    risksBlock,
    '',
    'المطلوب: قدّم حلاً دقيقاً مع خطوات تحقق واضحة، وحدد أي تعارض برمجي أو مالي قبل التنفيذ.',
  ]
    .filter((line) => line !== undefined)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    id: `esc_${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    originalPrompt: params.originalPrompt,
    affectedFiles: params.affectedFiles,
    diffPreview: params.diffPreview,
    confidence: params.confidence,
    reason: params.reason,
    risks: params.risks,
    modelUsed: params.modelUsed,
    readyPrompt,
    councilConflict: params.councilConflict,
  };
}

function getCandidateQueue(taskType: TaskPriorityType, preferredModelId?: string): ModelDefinition[] {
  const priorities = getPriorities();
  const orderedIds = [
    ...(preferredModelId ? [preferredModelId] : []),
    ...priorities[taskType],
  ];
  const uniqueIds = Array.from(new Set(orderedIds));
  return uniqueIds
    .map((id) => MODEL_CATALOG.find((m) => m.id === id))
    .filter((m): m is ModelDefinition => Boolean(m));
}

export async function runRoutedChat(params: {
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  attachments: ChatAttachment[];
  taskType: TaskPriorityType;
  settings: ProjectSettings;
  councilMode: boolean;
  simulateFailover?: boolean;
}): Promise<{
  ok: boolean;
  answer: string;
  confidence: number;
  risks: string[];
  reasoningSummary: string;
  routingBadge: RoutingBadge;
  proposedTools: ProposedToolCall[];
  councilResult?: CouncilResult;
  gateBlocked: boolean;
  escalationPack?: EscalationPack;
  error?: string;
}> {
  const userText = buildUserContextText(params.prompt, params.history, params.attachments, params.settings);
  const queue = getCandidateQueue(params.taskType, params.settings.selectedModel);
  const attempts: RoutingAttempt[] = [];
  let succeeded: {
    model: ModelDefinition;
    result: StructuredModelResponse;
    latencyMs: number;
  } | null = null;

  for (let i = 0; i < queue.length; i++) {
    const model = queue[i];
    const started = Date.now();

    // Optional explicit failover drill triggered by user toggle for testing routing badge
    if (params.simulateFailover && i === 0) {
      attempts.push({
        modelId: model.id,
        provider: model.provider,
        ok: false,
        statusCode: 429,
        reason: 'اختبار تحويل تلقائي (محاكاة خطأ 429)',
        latencyMs: 18,
      });
      continue;
    }

    if (!isProviderEnabled(model.provider)) {
      attempts.push({
        modelId: model.id,
        provider: model.provider,
        ok: false,
        reason: `المزوّد ${model.providerLabel} معطّل من لوحة التحكم.`,
        latencyMs: 0,
      });
      continue;
    }

    if (model.provider === 'gemini') {
      const slots = getGeminiKeySlots();
      if (slots.length === 0) {
        attempts.push({
          modelId: model.id,
          provider: model.provider,
          ok: false,
          reason: 'المفتاح GEMINI_API_KEY غير مضبوط على السيرفر.',
          latencyMs: 0,
        });
        continue;
      }

      for (const slot of slots) {
        const slotStart = Date.now();
        try {
          const result = await invokeSingleModel({
            model,
            key: slot.key,
            systemInstruction: params.settings.systemInstructions,
            userText,
            attachments: params.attachments,
            settings: params.settings,
          });
          const latencyMs = Date.now() - slotStart;
          attempts.push({
            modelId: model.id,
            provider: model.provider,
            ok: true,
            latencyMs,
            keySlot: slot.slot,
          });
          succeeded = { model, result, latencyMs };
          break;
        } catch (err) {
          const info = classifyErrorStatus(err);
          attempts.push({
            modelId: model.id,
            provider: model.provider,
            ok: false,
            statusCode: info.statusCode,
            reason: info.reason,
            latencyMs: Date.now() - slotStart,
            keySlot: slot.slot,
          });
          // Only rotate Gemini backup key on 429/403; otherwise move to next model
          if (info.statusCode !== 429 && info.statusCode !== 403) {
            break;
          }
        }
      }
      if (succeeded) break;
    } else {
      const key = getSecretValue(model.secretKey);
      if (!key) {
        attempts.push({
          modelId: model.id,
          provider: model.provider,
          ok: false,
          reason: `المفتاح ${model.secretKey} غير مضبوط في الخزنة.`,
          latencyMs: 0,
        });
        continue;
      }

      try {
        const result = await invokeSingleModel({
          model,
          key,
          systemInstruction: params.settings.systemInstructions,
          userText,
          attachments: params.attachments,
          settings: params.settings,
        });
        const latencyMs = Date.now() - started;
        attempts.push({
          modelId: model.id,
          provider: model.provider,
          ok: true,
          latencyMs,
        });
        succeeded = { model, result, latencyMs };
        break;
      } catch (err) {
        const info = classifyErrorStatus(err);
        attempts.push({
          modelId: model.id,
          provider: model.provider,
          ok: false,
          statusCode: info.statusCode,
          reason: info.reason,
          latencyMs: Date.now() - started,
        });
      }
    }
  }

  if (!succeeded) {
    const badge: RoutingBadge = {
      executedModel: 'لا يوجد نموذج متاح',
      provider: 'gemini',
      taskType: params.taskType,
      failoverOccurred: attempts.length > 1,
      failoverReason: 'فشلت جميع المحاولات المتاحة في الراوتر.',
      latencyMs: attempts.reduce((acc, a) => acc + a.latencyMs, 0),
      attempts,
      timestamp: new Date().toISOString(),
    };
    const failureReasons = attempts
      .filter((a) => !a.ok && a.reason)
      .slice(0, 4)
      .map((a) => `${a.modelId}: ${a.reason}`);

    const escalationPack = buildEscalationPack({
      originalPrompt: params.prompt,
      affectedFiles: [],
      diffPreview: '',
      confidence: 0,
      reason: 'فشل تنفيذ الطلب عبر جميع النماذج المهيأة على السيرفر.',
      risks: failureReasons,
      modelUsed: 'router-exhausted',
    });

    return {
      ok: false,
      answer:
        'تعذر تنفيذ الطلب لأن جميع النماذج المهيأة فشلت أو تفتقر إلى مفاتيح API صالحة. راجع حزمة التصعيد أو إعدادات الخزنة (Settings → Secrets).',
      confidence: 0,
      risks: failureReasons,
      reasoningSummary: 'توقف الراوتر تلقائياً بعد استنفاد مسارات التبديل المتاحة.',
      routingBadge: badge,
      proposedTools: [],
      gateBlocked: true,
      escalationPack,
      error: failureReasons[0] ?? 'فشل الراوتر',
    };
  }

  const firstAttempt = attempts[0];
  const failoverOccurred = attempts.length > 1 && !(firstAttempt?.ok && firstAttempt.modelId === succeeded.model.id);
  const failoverReason = failoverOccurred
    ? attempts.find((a) => !a.ok)?.reason ?? 'تم التبديل إلى نموذج بديل'
    : undefined;

  const routingBadge: RoutingBadge = {
    executedModel: succeeded.model.id,
    provider: succeeded.model.provider,
    taskType: params.taskType,
    failoverOccurred,
    failoverReason,
    latencyMs: succeeded.latencyMs,
    attempts,
    timestamp: new Date().toISOString(),
  };

  let councilResult: CouncilResult | undefined;
  let finalConfidence = succeeded.result.confidence;
  const combinedRisks = [...succeeded.result.risks];

  if (params.councilMode) {
    councilResult = await runCouncilEvaluation({
      primaryModelId: succeeded.model.id,
      primaryResult: succeeded.result,
      primaryLatencyMs: succeeded.latencyMs,
      prompt: params.prompt,
      userText,
      settings: params.settings,
      attachments: params.attachments,
    });
    finalConfidence = Math.min(finalConfidence, councilResult.consensusConfidence);
    if (councilResult.conflictDetected && councilResult.conflictReason) {
      combinedRisks.unshift(`تعارض بين نماذج التحكيم: ${councilResult.conflictReason}`);
    }
  }

  const proposedTools: ProposedToolCall[] = succeeded.result.proposedTools.map((t) => ({
    id: `tool_${crypto.randomUUID().slice(0, 8)}`,
    toolName: t.toolName,
    summary: t.summary,
    riskLevel: t.riskLevel,
    arguments: t.arguments,
    status: 'pending',
  }));

  const affectedFiles = proposedTools
    .filter((t) => t.toolName === 'propose_file_edit' && typeof t.arguments.path === 'string')
    .map((t) => String(t.arguments.path));

  const diffPreview = proposedTools
    .filter((t) => t.toolName === 'propose_file_edit')
    .map((t) => `--- ${String(t.arguments.path ?? '')}\n${String(t.arguments.updatedContent ?? '').slice(0, 600)}`)
    .join('\n\n');

  const threshold = params.settings.confidenceThreshold || 80;
  const gateBlocked = finalConfidence < threshold || Boolean(councilResult?.conflictDetected);

  const escalationPack = gateBlocked
    ? buildEscalationPack({
        originalPrompt: params.prompt,
        affectedFiles,
        diffPreview,
        confidence: finalConfidence,
        reason: councilResult?.conflictDetected
          ? `تعارض نتائج وضع التحكيم (Council Mode) مع نسبة ثقة ${finalConfidence}%`
          : `نسبة الثقة (${finalConfidence}%) أقل من الحد المسموح (${threshold}%) — احتمالية الخطأ ≥ ${100 - threshold}%`,
        risks: combinedRisks,
        modelUsed: succeeded.model.id,
        councilConflict: councilResult?.conflictReason,
      })
    : undefined;

  return {
    ok: true,
    answer: succeeded.result.answer,
    confidence: finalConfidence,
    risks: combinedRisks,
    reasoningSummary: succeeded.result.reasoningSummary,
    routingBadge,
    proposedTools,
    councilResult,
    gateBlocked,
    escalationPack,
  };
}

async function runCouncilEvaluation(params: {
  primaryModelId: string;
  primaryResult: StructuredModelResponse;
  primaryLatencyMs: number;
  prompt: string;
  userText: string;
  settings: ProjectSettings;
  attachments: ChatAttachment[];
}): Promise<CouncilResult> {
  const primaryModel = MODEL_CATALOG.find((m) => m.id === params.primaryModelId);
  const opinions: CouncilOpinion[] = [
    {
      modelId: params.primaryModelId,
      provider: primaryModel?.provider ?? 'gemini',
      confidence: params.primaryResult.confidence,
      verdict: params.primaryResult.reasoningSummary || params.primaryResult.answer.slice(0, 220),
      risks: params.primaryResult.risks,
      latencyMs: params.primaryLatencyMs,
      ok: true,
    },
  ];

  // Pick up to 2 additional configured models for parallel review
  const reviewCandidates = getPriorities()
    .review.map((id) => MODEL_CATALOG.find((m) => m.id === id))
    .filter((m): m is ModelDefinition => Boolean(m && m.id !== params.primaryModelId));

  const readyJudges: Array<{ model: ModelDefinition; key: string }> = [];
  for (const cand of reviewCandidates) {
    if (readyJudges.length >= 2) break;
    const key =
      cand.provider === 'gemini'
        ? getGeminiKeySlots()[0]?.key
        : getSecretValue(cand.secretKey);
    if (key) readyJudges.push({ model: cand, key });
  }

  // If no other provider key is configured, include gemini-3.5-flash-lite as second independent reviewer
  if (readyJudges.length === 0) {
    const geminiKey = getGeminiKeySlots()[0]?.key;
    const altId = params.primaryModelId === 'gemini-3.5-flash-lite' ? 'gemini-helium' : 'gemini-3.5-flash-lite';
    const altModel = MODEL_CATALOG.find((m) => m.id === altId);
    if (geminiKey && altModel) {
      readyJudges.push({ model: altModel, key: geminiKey });
    }
  }

  const judgePrompt = [
    'أنت محكّم مستقل في مجلس المراجعة (Council Mode).',
    'راجع الطلب التالي وإجابة النموذج الأول، وقدّم تقييمك النقدي ونسبة ثقتك والمخاطر إن وجدت.',
    `طلب الأدمن:\n${params.prompt}`,
    `إجابة النموذج الأول (${params.primaryModelId} - ثقة ${params.primaryResult.confidence}%):\n${params.primaryResult.answer.slice(0, 2000)}`,
  ].join('\n\n');

  const settled = await Promise.all(
    readyJudges.map(async ({ model, key }): Promise<CouncilOpinion> => {
      const start = Date.now();
      try {
        const res = await invokeSingleModel({
          model,
          key,
          systemInstruction: 'أنت مدقق ومراجع برمجي محايد. ركّز على كشف الثغرات والتعارضات وتقدير الثقة بدقة.',
          userText: judgePrompt,
          attachments: [],
          settings: params.settings,
        });
        return {
          modelId: model.id,
          provider: model.provider,
          confidence: res.confidence,
          verdict: res.reasoningSummary || res.answer.slice(0, 220),
          risks: res.risks,
          latencyMs: Date.now() - start,
          ok: true,
        };
      } catch (err) {
        return {
          modelId: model.id,
          provider: model.provider,
          confidence: 0,
          verdict: '',
          risks: [],
          latencyMs: Date.now() - start,
          ok: false,
          error: classifyErrorStatus(err).reason,
        };
      }
    })
  );

  opinions.push(...settled);
  const validOpinions = opinions.filter((o) => o.ok);
  const scores = validOpinions.map((o) => o.confidence);
  const maxScore = Math.max(...scores);
  const minScore = Math.min(...scores);
  const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  const spread = maxScore - minScore;

  const conflictDetected = validOpinions.length >= 2 && (spread >= 25 || minScore < 65);
  const conflictReason = conflictDetected
    ? `تفاوت كبير في درجات الثقة بين المحكّمين (الحد الأدنى ${minScore}%، الأعلى ${maxScore}%، الفارق ${spread}%).`
    : undefined;

  return {
    enabled: true,
    conflictDetected,
    conflictReason,
    consensusConfidence: avgScore,
    opinions,
    finalDecision: conflictDetected
      ? 'يُوصى بإيقاف التنفيذ التلقائي وتصعيد الحزمة للمراجعة اليدوية في Google AI Studio.'
      : `توافق المحكّمون بمعدل ثقة ${avgScore}% مع عدم رصد تعارض جوهري.`,
  };
}
