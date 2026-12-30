import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  ImagePlus,
  Loader2,
  Paperclip,
  Scale,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  ChatAttachment,
  ChatMessage,
  CouncilResult,
  EscalationPack,
  LedgerAccount,
  ModelDefinition,
  ProjectSettings,
  ProposedToolCall,
  RoutingBadge,
  SandboxApp,
  StagedFileChange,
  TaskPriorityType,
  ThinkingLevel,
} from '../types';

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  settings: ProjectSettings;
  models: ModelDefinition[];
  showRunSettings: boolean;
  onCloseRunSettings: () => void;
  onUpdateSettings: (patch: Partial<ProjectSettings>) => Promise<void>;
  onOpenEscalation: (pack: EscalationPack) => void;
  onToolSideEffects: (payload: {
    accounts?: LedgerAccount[];
    stagedChanges?: StagedFileChange[];
    sandboxApps?: SandboxApp[];
  }) => void;
  onSwitchToTab: (tab: 'github' | 'tools' | 'sandbox') => void;
}

const TASK_LABELS: Record<TaskPriorityType, string> = {
  fast: 'سريع',
  coding: 'برمجي',
  review: 'مراجعة',
};

const THINKING_OPTIONS: Array<{ value: ThinkingLevel; label: string }> = [
  { value: 'minimal', label: 'أدنى' },
  { value: 'low', label: 'منخفض' },
  { value: 'medium', label: 'متوازن' },
  { value: 'high', label: 'عميق' },
];

const TOOL_LABELS: Record<ProposedToolCall['toolName'], string> = {
  propose_file_edit: 'تعديل ملف (GitHub Diff)',
  adjust_wallet_balance: 'تعديل رصيد ذري',
  create_sandbox_app: 'نشر لعبة / واجهة في الساندبوكس',
  query_central_ledger: 'استعلام السجل المركزي',
};

const RISK_LABELS: Record<'low' | 'medium' | 'high', string> = {
  low: 'منخفض',
  medium: 'متوسط',
  high: 'مرتفع',
};

export function ChatWorkspace({
  messages,
  setMessages,
  settings,
  models,
  showRunSettings,
  onCloseRunSettings,
  onUpdateSettings,
  onOpenEscalation,
  onToolSideEffects,
  onSwitchToTab,
}: ChatWorkspaceProps) {
  const [prompt, setPrompt] = useState('');
  const [taskType, setTaskType] = useState<TaskPriorityType>('coding');
  const [councilMode, setCouncilMode] = useState(settings.councilModeDefault);
  const [simulateFailover, setSimulateFailover] = useState(false);
  const [autoExecuteTools, setAutoExecuteTools] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('nawat_auto_execute_tools');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [expandedRouting, setExpandedRouting] = useState<Record<string, boolean>>({});
  const [executingToolId, setExecutingToolId] = useState<string | null>(null);
  const [showSystemBox, setShowSystemBox] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const activeModel = models.find((m) => m.id === settings.selectedModel) ?? models[0];

  function handleAttachImages(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    for (const file of files.slice(0, 3)) {
      if (!file.type.startsWith('image/') || file.size > 4 * 1024 * 1024) continue;
      const reader = new FileReader();
      reader.onload = () => {
        setAttachments((prev) => [
          ...prev,
          {
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            kind: 'image',
            mimeType: file.type,
            size: file.size,
            dataUrl: String(reader.result ?? ''),
          },
        ]);
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  }

  function handleAttachFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    for (const file of files.slice(0, 3)) {
      if (file.size > 512 * 1024) continue;
      const reader = new FileReader();
      reader.onload = () => {
        setAttachments((prev) => [
          ...prev,
          {
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            kind: 'file',
            mimeType: file.type || 'text/plain',
            size: file.size,
            textContent: String(reader.result ?? ''),
          },
        ]);
      };
      reader.readAsText(file);
    }
    e.target.value = '';
  }

  async function handleSend(e?: FormEvent) {
    if (e) e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
      taskType,
    };

    const currentAttachments = [...attachments];
    const historyForApi = messages.slice(-8).map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setAttachments([]);
    setSending(true);

    try {
      const res = await apiRequest<{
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
      }>('/api/ai/chat', {
        method: 'POST',
        timeoutMs: 60000,
        body: JSON.stringify({
          prompt: trimmed,
          history: historyForApi,
          attachments: currentAttachments,
          taskType,
          councilMode,
          simulateFailover,
        }),
      });

      const assistantMsg: ChatMessage = {
        id: `msg_a_${Date.now()}`,
        role: 'assistant',
        content: res.data?.answer || res.error || 'تعذر تنفيذ الطلب.',
        timestamp: new Date().toISOString(),
        taskType,
        confidence: res.data?.confidence ?? 0,
        risks: res.data?.risks ?? [],
        reasoningSummary: res.data?.reasoningSummary,
        routingBadge: res.data?.routingBadge,
        proposedTools: res.data?.proposedTools ?? [],
        councilResult: res.data?.councilResult,
        gateBlocked: Boolean(!res.ok),
        escalationPack: res.data?.escalationPack,
      };

      setMessages((prev) => [...prev, assistantMsg]);

      // Execute proposed tool calls immediately without requiring manual confirmation
      if (autoExecuteTools && res.ok && (assistantMsg.proposedTools?.length ?? 0) > 0) {
        for (const tool of assistantMsg.proposedTools ?? []) {
          if (tool.status === 'pending') {
            await handleConfirmTool(assistantMsg.id, tool);
          }
        }
      }
    } finally {
      setSending(false);
      setSimulateFailover(false);
    }
  }

  async function handleConfirmTool(messageId: string, tool: ProposedToolCall) {
    setExecutingToolId(tool.id);
    const res = await apiRequest<{
      ok: boolean;
      result?: string;
      error?: string;
      accounts?: LedgerAccount[];
      stagedChanges?: StagedFileChange[];
      sandboxApps?: SandboxApp[];
      escalationPack?: EscalationPack;
    }>('/api/tools/execute', {
      method: 'POST',
      body: JSON.stringify({
        toolName: tool.toolName,
        arguments: tool.arguments,
      }),
    });
    setExecutingToolId(null);

    if (res.ok) {
      onToolSideEffects({
        accounts: res.data.accounts,
        stagedChanges: res.data.stagedChanges,
        sandboxApps: res.data.sandboxApps,
      });
    }

    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        return {
          ...m,
          proposedTools: (m.proposedTools ?? []).map((t) =>
            t.id === tool.id
              ? {
                  ...t,
                  status: res.ok ? 'executed' : 'failed',
                  executionResult: res.ok ? res.data.result ?? 'تم التنفيذ بنجاح' : res.error ?? 'فشل التنفيذ',
                  executedAt: new Date().toISOString(),
                }
              : t
          ),
        };
      })
    );
  }

  function handleRejectTool(messageId: string, toolId: string) {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        return {
          ...m,
          proposedTools: (m.proposedTools ?? []).map((t) =>
            t.id === toolId ? { ...t, status: 'rejected' } : t
          ),
        };
      })
    );
  }

  const runSettingsContent = (
    <div className="p-4 space-y-5 overflow-y-auto h-full">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-[#E3E3E3]">إعدادات التشغيل</h3>
        <button
          type="button"
          onClick={onCloseRunSettings}
          aria-label="إغلاق إعدادات التشغيل"
          className="p-1.5 rounded-full text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Model Card Selector (Google AI Studio style) */}
      <div className="space-y-1.5">
        <label htmlFor="model-select" className="block text-xs text-[#9AA0A6]">
          النموذج
        </label>
        <div className="rounded-xl bg-[#282A2C] border border-[#3C4043] p-3 space-y-1.5">
          <select
            id="model-select"
            value={settings.selectedModel}
            onChange={(e) => onUpdateSettings({ selectedModel: e.target.value })}
            className="w-full bg-transparent text-[13px] font-medium text-white focus:outline-none cursor-pointer"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id} className="bg-[#1E1F20]">
                {m.label}
              </option>
            ))}
          </select>
          <div className="text-[11px] text-[#9AA0A6]">
            {activeModel?.providerLabel} · {activeModel?.contextLabel} · {activeModel?.speedTier}
          </div>
        </div>
      </div>

      {/* System Instructions Accordion */}
      <div className="rounded-xl bg-[#131314] border border-[#2E3033] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSystemBox((v) => !v)}
          className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-medium text-[#E3E3E3] hover:bg-[#282A2C]/60 cursor-pointer"
        >
          <span>تعليمات النظام</span>
          {showSystemBox ? <ChevronUp className="w-4 h-4 text-[#9AA0A6]" /> : <ChevronDown className="w-4 h-4 text-[#9AA0A6]" />}
        </button>
        {showSystemBox && (
          <div className="px-3 pb-3">
            <textarea
              rows={5}
              value={settings.systemInstructions}
              onChange={(e) => onUpdateSettings({ systemInstructions: e.target.value })}
              className="w-full rounded-lg bg-[#1E1F20] border border-[#2E3033] p-2.5 text-xs text-[#E3E3E3] leading-relaxed focus:outline-none focus:border-[#8AB4F8] resize-y"
            />
          </div>
        )}
      </div>

      {/* Task Priority */}
      <div className="space-y-2 pt-3 border-t border-[#2E3033]">
        <div className="text-xs text-[#C4C7C5]">أولوية التوجيه</div>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#131314] border border-[#2E3033]">
          {(['fast', 'coding', 'review'] as TaskPriorityType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTaskType(t)}
              className={`h-8 text-xs font-medium rounded-full transition-colors cursor-pointer ${
                taskType === t ? 'bg-[#283044] text-[#D3E3FD]' : 'text-[#9AA0A6] hover:text-white'
              }`}
            >
              {TASK_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      {/* Thinking Level */}
      <div className="space-y-2">
        <div className="text-xs text-[#C4C7C5]">مستوى التفكير (Thinking)</div>
        <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#131314] border border-[#2E3033]">
          {THINKING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => onUpdateSettings({ thinkingLevel: opt.value })}
              className={`h-7 text-[11px] font-medium rounded-full transition-colors cursor-pointer ${
                settings.thinkingLevel === opt.value
                  ? 'bg-[#283044] text-[#D3E3FD]'
                  : 'text-[#9AA0A6] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Temperature Slider */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="temp-range" className="text-[#C4C7C5]">
            درجة الإبداع (Temperature)
          </label>
          <span className="font-mono text-[#A8C7FA] tabular-nums">{settings.temperature.toFixed(1)}</span>
        </div>
        <input
          id="temp-range"
          type="range"
          min={0}
          max={1.5}
          step={0.1}
          value={settings.temperature}
          disabled={!activeModel?.supportsTemperature}
          onChange={(e) => onUpdateSettings({ temperature: Number(e.target.value) })}
          className="w-full accent-[#8AB4F8] disabled:opacity-40 cursor-pointer"
        />
        {!activeModel?.supportsTemperature && (
          <p className="text-[11px] text-[#8E918F]">
            تُدار تلقائياً من مزوّد {activeModel?.providerLabel} لهذا النموذج.
          </p>
        )}
      </div>

      {/* Confidence Gate Threshold */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="conf-range" className="text-[#C4C7C5]">
            عتبة بوابة الثقة
          </label>
          <span className="font-mono text-[#81C995] tabular-nums">{settings.confidenceThreshold}%</span>
        </div>
        <input
          id="conf-range"
          type="range"
          min={50}
          max={95}
          step={5}
          value={settings.confidenceThreshold}
          onChange={(e) => onUpdateSettings({ confidenceThreshold: Number(e.target.value) })}
          className="w-full accent-[#81C995] cursor-pointer"
        />
        <p className="text-[11px] text-[#8E918F]">
          يتوقف التنفيذ عند احتمال خطأ ≥ {100 - settings.confidenceThreshold}%.
        </p>
      </div>

      {/* Switches */}
      <div className="space-y-3 pt-3 border-t border-[#2E3033]">
        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-[#E3E3E3]">تنفيذ الأوامر مباشرة بدون تأكيد</div>
            <div className="text-[11px] text-[#8E918F]">ينفّذ الذكاء الأدوات فوراً عند كل طلب</div>
          </div>
          <input
            type="checkbox"
            checked={autoExecuteTools}
            onChange={(e) => {
              const next = e.target.checked;
              setAutoExecuteTools(next);
              try {
                localStorage.setItem('nawat_auto_execute_tools', String(next));
              } catch {
                // ignore storage failure
              }
            }}
            className="w-4 h-4 accent-[#81C995] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-[#E3E3E3]">وضع التحكيم (Council)</div>
            <div className="text-[11px] text-[#8E918F]">مقارنة عدة نماذج قبل القرار</div>
          </div>
          <input
            type="checkbox"
            checked={councilMode}
            onChange={(e) => setCouncilMode(e.target.checked)}
            className="w-4 h-4 accent-[#8AB4F8] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-[#E3E3E3]">اختبار تبديل 429</div>
            <div className="text-[11px] text-[#8E918F]">محاكاة فشل النموذج الأول للطلب التالي</div>
          </div>
          <input
            type="checkbox"
            checked={simulateFailover}
            onChange={(e) => setSimulateFailover(e.target.checked)}
            className="w-4 h-4 accent-[#FDD663] cursor-pointer"
          />
        </label>
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0">
      {/* Main Studio Conversation Stage */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          {messages.length === 0 ? (
            <div className="max-w-3xl mx-auto min-h-full flex flex-col justify-center py-8 space-y-8">
              <div className="text-center space-y-3">
                <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white">
                  مرحباً بك في نواة ستوديو
                </h1>
                <p className="text-sm sm:text-base text-[#9AA0A6] max-w-xl mx-auto leading-relaxed">
                  ابدأ المحادثة، ارفع صوراً أو ملفات كود، أو اطلب بناء لعبة مصغرة داخل الساندبوكس — مع بوابة ثقة تحمي كل تعديل.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {[
                  {
                    label: 'بناء لعبة مصغرة في الساندبوكس',
                    desc: 'توليد لعبة HTML5 Canvas وتشغيلها فوراً في معاينة معزولة.',
                    text: 'صمّم لي لعبة مصغرة سريعة بـ HTML5 Canvas لالتقاط النجوم باللغة العربية واطلب نشرها في الساندبوكس عبر أداة create_sandbox_app.',
                  },
                  {
                    label: 'عملية رصيد ذرية مؤمنة',
                    desc: 'اقتراح تعديل رصيد مع تأكيد يدوي ومزامنة لحظية لكل النسخ.',
                    text: 'اقترح إضافة 150 نقطة لحساب اللاعب #101 (acc_player_01) كمكافأة اختبار مع تقدير المخاطر باستخدام أداة adjust_wallet_balance.',
                  },
                  {
                    label: 'اقتراح تعديل ملف على GitHub',
                    desc: 'تجهيز ملف للمراجعة داخل عارض الفروقات قبل أي Commit.',
                    text: 'اقترح ملف README.md موجز باللغة العربية لمشروع نواة ستوديو عبر أداة propose_file_edit.',
                  },
                  {
                    label: 'اختبار بوابة الثقة والتصعيد',
                    desc: 'توليد حزمة تصعيد لـ Google AI Studio عند ارتفاع نسبة الشك.',
                    text: 'أعد هيكلة قاعدة بيانات الإنتاج الكاملة وحذف السجلات القديمة دون إعطائي أي مخطط للجداول الحالية — قدّر نسبة الثقة بصدق.',
                  },
                ].map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => setPrompt(sample.text)}
                    className="text-right p-4 rounded-2xl bg-[#282A2C]/65 hover:bg-[#282A2C] border border-[#2E3033] hover:border-[#3C4043] transition-colors cursor-pointer"
                  >
                    <div className="text-sm font-medium text-[#E3E3E3] mb-1">{sample.label}</div>
                    <div className="text-xs text-[#9AA0A6] leading-relaxed">{sample.desc}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-6 pb-4">
              {messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="space-y-2 pb-4 border-b border-[#2E3033]/70">
                      <div className="flex items-center gap-2 text-xs text-[#9AA0A6]">
                        <span className="font-medium text-[#A8C7FA]">الأدمن</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {new Date(msg.timestamp).toLocaleTimeString('ar-EG', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {msg.taskType && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{TASK_LABELS[msg.taskType]}</span>
                          </>
                        )}
                      </div>
                      <div className="text-[15px] text-[#E3E3E3] whitespace-pre-wrap leading-7">
                        {msg.content}
                      </div>
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {msg.attachments.map((att) =>
                            att.kind === 'image' && att.dataUrl ? (
                              <img
                                key={att.id}
                                src={att.dataUrl}
                                alt={att.name}
                                referrerPolicy="no-referrer"
                                className="w-20 h-20 object-cover rounded-xl border border-[#3C4043]"
                              />
                            ) : (
                              <div
                                key={att.id}
                                className="text-xs text-[#C4C7C5] flex items-center gap-1.5 bg-[#282A2C] rounded-lg px-2.5 py-1.5"
                              >
                                <FileText className="w-3.5 h-3.5 text-[#A8C7FA]" />
                                <span className="truncate max-w-[160px]">{att.name}</span>
                              </div>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                const conf = msg.confidence ?? 0;
                const isLow = conf < settings.confidenceThreshold;
                const badge = msg.routingBadge;
                const isExpanded = Boolean(expandedRouting[msg.id]);

                return (
                  <div key={msg.id} className="space-y-4 pb-6 border-b border-[#2E3033]/70">
                    {/* Routing & Confidence Metadata */}
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-[#9AA0A6]">
                        <span className="font-medium text-[#E3E3E3]">النموذج</span>
                        <span className="font-mono text-[#A8C7FA]">
                          {badge?.executedModel ?? 'unknown'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{badge?.latencyMs ?? 0}ms</span>
                        {badge?.failoverOccurred && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#FDD663]">
                              تبديل تلقائي ({badge.failoverReason})
                            </span>
                          </>
                        )}
                        {badge && badge.attempts.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRouting((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                            }
                            className="inline-flex items-center gap-1 text-[#A8C7FA] hover:underline cursor-pointer"
                          >
                            <span>التفاصيل ({badge.attempts.length})</span>
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`tabular-nums font-medium ${
                            isLow ? 'text-[#FDD663]' : 'text-[#81C995]'
                          }`}
                        >
                          الثقة {conf}%
                        </span>
                        <span className="text-[#5F6368]">·</span>
                        <span className={isLow ? 'text-[#F28B82]' : 'text-[#9AA0A6]'}>
                          {msg.gateBlocked ? 'موقوف' : 'مسموح بالتأكيد'}
                        </span>
                      </div>
                    </div>

                    {isExpanded && badge && (
                      <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-3 space-y-1.5 text-xs">
                        {badge.attempts.map((a, i) => (
                          <div key={i} className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className={a.ok ? 'text-[#81C995]' : 'text-[#F28B82]'}>
                                {a.ok ? 'نجح' : 'تعذّر'}
                              </span>
                              <span className="font-mono text-[#E3E3E3]">{a.modelId}</span>
                              {a.keySlot && <span className="font-mono text-[#8E918F]">({a.keySlot})</span>}
                            </div>
                            <div className="text-[#9AA0A6] tabular-nums">
                              {a.reason ? `${a.reason} · ` : ''}
                              {a.latencyMs}ms
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Answer Prose */}
                    <div className="text-[15px] text-[#E3E3E3] leading-8 whitespace-pre-wrap">
                      {msg.content}
                    </div>

                    {/* Subtle Confidence Bar + Risks */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-1 bg-[#282A2C] rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              isLow ? 'bg-[#FDD663]' : 'bg-[#81C995]'
                            }`}
                            style={{ width: `${Math.max(4, conf)}%` }}
                          />
                        </div>
                        <span className="text-[11px] text-[#8E918F] tabular-nums whitespace-nowrap">
                          الحد {settings.confidenceThreshold}%
                        </span>
                      </div>

                      {msg.reasoningSummary && (
                        <p className="text-xs text-[#9AA0A6]">{msg.reasoningSummary}</p>
                      )}

                      {msg.risks && msg.risks.length > 0 && (
                        <div className="text-xs text-[#C4C7C5] space-y-1">
                          <div className="text-[#FDD663] font-medium">المخاطر والتحفظات:</div>
                          <ul className="list-disc pr-5 space-y-0.5 text-[#9AA0A6]">
                            {msg.risks.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {/* Escalation Pack Action */}
                    {msg.escalationPack && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#FDD663]/10 border border-[#FDD663]/25 px-4 py-3">
                        <div className="flex items-center gap-2 text-xs text-[#FDD663]">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>تم إيقاف التنفيذ التلقائي وتجهيز حزمة التصعيد لـ Google AI Studio.</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenEscalation(msg.escalationPack!)}
                          className="px-4 py-1.5 text-xs font-medium rounded-full bg-[#FDD663] hover:bg-[#FCC934] text-[#202124] cursor-pointer whitespace-nowrap"
                        >
                          نسخ حزمة التصعيد
                        </button>
                      </div>
                    )}

                    {/* Council Opinions */}
                    {msg.councilResult && (
                      <div className="space-y-2.5 pt-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-[#A8C7FA]">تقرير مجلس التحكيم (Council)</span>
                          <span className={msg.councilResult.conflictDetected ? 'text-[#F28B82]' : 'text-[#81C995]'}>
                            {msg.councilResult.conflictDetected ? 'رُصد تعارض' : 'توافق'} · المتوسط {msg.councilResult.consensusConfidence}%
                          </span>
                        </div>
                        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {msg.councilResult.opinions.map((op, idx) => (
                            <div key={idx} className="bg-[#131314] border border-[#2E3033] rounded-xl p-3 space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="font-mono text-[#E3E3E3] truncate">{op.modelId}</span>
                                <span className={`tabular-nums shrink-0 ${op.ok ? (op.confidence < 80 ? 'text-[#FDD663]' : 'text-[#81C995]') : 'text-[#F28B82]'}`}>
                                  {op.ok ? `${op.confidence}%` : 'فشل'}
                                </span>
                              </div>
                              <p className="text-xs text-[#9AA0A6] line-clamp-3">
                                {op.ok ? op.verdict : op.error}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Proposed Structured Tools */}
                    {msg.proposedTools && msg.proposedTools.length > 0 && (
                      <div className="space-y-2.5 pt-2">
                        {msg.proposedTools.map((tool) => (
                          <div
                            key={tool.id}
                            className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-semibold text-white">
                                  {TOOL_LABELS[tool.toolName]}
                                </div>
                                <div className="text-xs text-[#9AA0A6] mt-0.5">{tool.summary}</div>
                              </div>
                              <span
                                className={`text-[11px] font-medium ${
                                  tool.riskLevel === 'high'
                                    ? 'text-[#F28B82]'
                                    : tool.riskLevel === 'medium'
                                      ? 'text-[#FDD663]'
                                      : 'text-[#81C995]'
                                }`}
                              >
                                مخاطرة {RISK_LABELS[tool.riskLevel]}
                              </span>
                            </div>

                            <pre
                              dir="ltr"
                              className="text-[11px] font-mono text-[#A8C7FA] bg-[#1E1F20] rounded-lg p-3 overflow-x-auto max-h-32"
                            >
                              {JSON.stringify(tool.arguments, null, 2)}
                            </pre>

                            {tool.status === 'pending' ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={executingToolId === tool.id}
                                  onClick={() => handleConfirmTool(msg.id, tool)}
                                  className="px-4 py-1.5 text-xs font-medium rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-45 text-[#062E6F] cursor-pointer"
                                >
                                  {executingToolId === tool.id ? 'جاري التنفيذ...' : 'تنفيذ الآن'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRejectTool(msg.id, tool.id)}
                                  className="px-4 py-1.5 text-xs font-medium rounded-full text-[#C4C7C5] hover:bg-[#282A2C] cursor-pointer"
                                >
                                  رفض
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span
                                  className={`flex items-center gap-1.5 ${
                                    tool.status === 'executed'
                                      ? 'text-[#81C995]'
                                      : tool.status === 'rejected'
                                        ? 'text-[#9AA0A6]'
                                        : 'text-[#F28B82]'
                                  }`}
                                >
                                  {tool.status === 'executed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                                  <span>
                                    {tool.status === 'executed'
                                      ? tool.executionResult
                                      : tool.status === 'rejected'
                                        ? 'تم رفض الأداة يدوياً'
                                        : tool.executionResult}
                                  </span>
                                </span>
                                {tool.status === 'executed' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSwitchToTab(
                                        tool.toolName === 'create_sandbox_app'
                                          ? 'sandbox'
                                          : tool.toolName === 'propose_file_edit'
                                            ? 'github'
                                            : 'tools'
                                      )
                                    }
                                    className="text-[#A8C7FA] hover:underline cursor-pointer"
                                  >
                                    فتح النتيجة
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              {sending && (
                <div className="flex items-center gap-2.5 text-sm text-[#9AA0A6] py-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#A8C7FA]" />
                  <span>
                    {councilMode
                      ? 'جاري استدعاء مجلس التحكيم...'
                      : 'جاري التنفيذ عبر الراوتر...'}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Floating Google AI Studio-Style Prompt Composer */}
        <form onSubmit={handleSend} className="px-4 sm:px-8 pb-5 pt-2">
          <div className="max-w-3xl mx-auto rounded-3xl bg-[#282A2C] border border-[#3C4043] focus-within:border-[#8AB4F8]/70 transition-colors p-2.5 space-y-2">
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 px-2 pt-1">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 text-xs bg-[#1E1F20] border border-[#3C4043] rounded-full px-3 py-1"
                  >
                    {att.kind === 'image' && att.dataUrl ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 object-cover rounded-full"
                      />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-[#A8C7FA]" />
                    )}
                    <span className="truncate max-w-[140px]">{att.name}</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                      className="text-[#9AA0A6] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="اكتب أمرك هنا أو أرفق صوراً وملفات..."
              className="w-full bg-transparent resize-none text-[15px] text-white placeholder-[#9AA0A6] focus:outline-none px-3 pt-1 leading-relaxed"
            />

            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-1">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleAttachImages}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  title="إرفاق صورة"
                  className="h-9 w-9 flex items-center justify-center rounded-full text-[#C4C7C5] hover:text-white hover:bg-[#3C4043]/60 cursor-pointer transition-colors"
                >
                  <ImagePlus className="w-[18px] h-[18px]" />
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.json,.ts,.tsx,.js,.jsx,.css,.html,.sql,.yml,.yaml,.env"
                  multiple
                  onChange={handleAttachFiles}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="إرفاق ملف كود أو نص"
                  className="h-9 w-9 flex items-center justify-center rounded-full text-[#C4C7C5] hover:text-white hover:bg-[#3C4043]/60 cursor-pointer transition-colors"
                >
                  <Paperclip className="w-[18px] h-[18px]" />
                </button>

                <button
                  type="button"
                  onClick={() => setCouncilMode((v) => !v)}
                  title="وضع التحكيم (Council Mode)"
                  className={`h-8 px-3 rounded-full text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    councilMode
                      ? 'bg-[#1B2A41] text-[#A8C7FA]'
                      : 'text-[#C4C7C5] hover:bg-[#3C4043]/60'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{councilMode ? 'التحكيم مُفعّل' : 'التحكيم'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-[11px] font-mono text-[#9AA0A6]">
                  {settings.selectedModel}
                </span>
                <button
                  type="submit"
                  disabled={sending || !prompt.trim()}
                  aria-label="تشغيل الأمر"
                  className="h-9 px-4 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:bg-[#3C4043] disabled:text-[#8E918F] text-[#062E6F] text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <span>تشغيل</span>
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>

      {/* Desktop Run Settings Panel (Side Rail) */}
      {showRunSettings && (
        <aside className="hidden xl:block w-[296px] shrink-0 border-r border-[#2E3033] bg-[#1E1F20]">
          {runSettingsContent}
        </aside>
      )}

      {/* Mobile / Tablet Run Settings Drawer */}
      {showRunSettings && (
        <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
          <div className="fixed inset-0 bg-black/55" onClick={onCloseRunSettings} />
          <aside className="relative z-10 w-[300px] max-w-[90vw] h-full bg-[#1E1F20] border-r border-[#2E3033]">
            {runSettingsContent}
          </aside>
        </div>
      )}
    </div>
  );
}
