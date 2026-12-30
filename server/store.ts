import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AuditLogEntry,
  CloudAssetEntry,
  GameRound,
  LedgerAccount,
  LedgerTransaction,
  ModelDefinition,
  ProjectSettings,
  ProviderHealthItem,
  ProviderId,
  RoutingPriorityConfig,
  SandboxApp,
  SecretStatus,
  StagedFileChange,
} from '../src/types';

export const DEFAULT_REPO = '68f7v47p5t-arch/-';

export const MODEL_CATALOG: ModelDefinition[] = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium (سريع ومتوازن)',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    secretKey: 'GEMINI_API_KEY',
    supportsThinking: true,
    supportsTemperature: false,
    supportsVision: true,
    contextLabel: '1M سياق',
    speedTier: 'فائق',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    secretKey: 'GEMINI_API_KEY',
    supportsThinking: true,
    supportsTemperature: false,
    supportsVision: true,
    contextLabel: '1M سياق',
    speedTier: 'فائق',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Neon (برمجة متقدمة)',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    secretKey: 'GEMINI_API_KEY',
    supportsThinking: true,
    supportsTemperature: false,
    supportsVision: true,
    contextLabel: '1M سياق',
    speedTier: 'متوازن',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon (تحليل عميق)',
    provider: 'gemini',
    providerLabel: 'Google Gemini',
    secretKey: 'GEMINI_API_KEY',
    supportsThinking: true,
    supportsTemperature: false,
    supportsVision: true,
    contextLabel: '1M سياق',
    speedTier: 'عميق',
  },
  {
    id: 'gpt-4o-mini',
    label: 'GPT-4o mini',
    provider: 'openai',
    providerLabel: 'OpenAI',
    secretKey: 'OPENAI_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: true,
    contextLabel: '128K سياق',
    speedTier: 'فائق',
  },
  {
    id: 'gpt-4o',
    label: 'GPT-4o',
    provider: 'openai',
    providerLabel: 'OpenAI',
    secretKey: 'OPENAI_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: true,
    contextLabel: '128K سياق',
    speedTier: 'متوازن',
  },
  {
    id: 'o3-mini',
    label: 'OpenAI o3-mini',
    provider: 'openai',
    providerLabel: 'OpenAI',
    secretKey: 'OPENAI_API_KEY',
    supportsThinking: true,
    supportsTemperature: false,
    supportsVision: false,
    contextLabel: '200K سياق',
    speedTier: 'عميق',
  },
  {
    id: 'claude-3-5-sonnet-latest',
    label: 'Claude 3.5 Sonnet',
    provider: 'anthropic',
    providerLabel: 'Anthropic',
    secretKey: 'ANTHROPIC_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: true,
    contextLabel: '200K سياق',
    speedTier: 'متوازن',
  },
  {
    id: 'claude-3-5-haiku-latest',
    label: 'Claude 3.5 Haiku',
    provider: 'anthropic',
    providerLabel: 'Anthropic',
    secretKey: 'ANTHROPIC_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: true,
    contextLabel: '200K سياق',
    speedTier: 'فائق',
  },
  {
    id: 'deepseek-chat',
    label: 'DeepSeek V3 Chat',
    provider: 'deepseek',
    providerLabel: 'DeepSeek',
    secretKey: 'DEEPSEEK_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: false,
    contextLabel: '64K سياق',
    speedTier: 'متوازن',
  },
  {
    id: 'deepseek-reasoner',
    label: 'DeepSeek R1 Reasoner',
    provider: 'deepseek',
    providerLabel: 'DeepSeek',
    secretKey: 'DEEPSEEK_API_KEY',
    supportsThinking: true,
    supportsTemperature: false,
    supportsVision: false,
    contextLabel: '64K سياق',
    speedTier: 'عميق',
  },
  {
    id: 'llama-3.3-70b-versatile',
    label: 'Llama 3.3 70B (Groq)',
    provider: 'groq',
    providerLabel: 'Groq',
    secretKey: 'GROQ_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: false,
    contextLabel: '128K سياق',
    speedTier: 'فائق',
  },
  {
    id: 'mistral-large-latest',
    label: 'Mistral Large',
    provider: 'mistral',
    providerLabel: 'Mistral',
    secretKey: 'MISTRAL_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: false,
    contextLabel: '128K سياق',
    speedTier: 'متوازن',
  },
  {
    id: 'grok-2-latest',
    label: 'Grok 2',
    provider: 'xai',
    providerLabel: 'xAI',
    secretKey: 'XAI_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: false,
    contextLabel: '128K سياق',
    speedTier: 'متوازن',
  },
  {
    id: 'openrouter/free',
    label: 'OpenRouter Free (مجاني تلقائي)',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    secretKey: 'OPENROUTER_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: true,
    contextLabel: 'متغير (مجاني)',
    speedTier: 'فائق',
  },
  {
    id: 'openrouter/auto',
    label: 'OpenRouter Auto',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    secretKey: 'OPENROUTER_API_KEY',
    supportsThinking: false,
    supportsTemperature: true,
    supportsVision: true,
    contextLabel: 'متغير',
    speedTier: 'متوازن',
  },
];

export const SECRET_DEFINITIONS: Array<Omit<SecretStatus, 'configured' | 'source'>> = [
  {
    key: 'GEMINI_API_KEY',
    label: 'Gemini API Key (رئيسي)',
    provider: 'gemini',
    category: 'ai',
    readOnly: true,
    note: 'مُدار تلقائياً من بيئة التشغيل (Settings → Secrets). لا يُطلب أو يُعرض في المتصفح.',
  },
  {
    key: 'GEMINI_API_KEY_BACKUP_1',
    label: 'Gemini API Key (احتياطي 1)',
    provider: 'gemini',
    category: 'ai',
    note: 'يُستخدم تلقائياً عند تجاوز الحد (429) في المفتاح الأساسي.',
  },
  {
    key: 'GEMINI_API_KEY_BACKUP_2',
    label: 'Gemini API Key (احتياطي 2)',
    provider: 'gemini',
    category: 'ai',
    note: 'مسار طوارئ إضافي لطلبات Gemini في ذاكرة السيرفر.',
  },
  {
    key: 'GITHUB_PAT',
    label: 'GitHub Personal Access Token',
    category: 'github',
    note: 'مطلوب لجلب المستودعات الخاصة وإنشاء مستودع جديد ورفع الـ Commits.',
  },
  {
    key: 'OPENAI_API_KEY',
    label: 'OpenAI API Key',
    provider: 'openai',
    category: 'ai',
    note: 'يُفعّل نماذج GPT-4o و o3-mini في الراوتر.',
  },
  {
    key: 'ANTHROPIC_API_KEY',
    label: 'Anthropic API Key',
    provider: 'anthropic',
    category: 'ai',
    note: 'يُفعّل نماذج Claude 3.5 Sonnet و Haiku.',
  },
  {
    key: 'DEEPSEEK_API_KEY',
    label: 'DeepSeek API Key',
    provider: 'deepseek',
    category: 'ai',
    note: 'يُفعّل DeepSeek V3 و DeepSeek R1.',
  },
  {
    key: 'GROQ_API_KEY',
    label: 'Groq API Key',
    provider: 'groq',
    category: 'ai',
    note: 'يُفعّل Llama 3.3 70B بسرعة فائقة.',
  },
  {
    key: 'MISTRAL_API_KEY',
    label: 'Mistral API Key',
    provider: 'mistral',
    category: 'ai',
    note: 'يُفعّل Mistral Large.',
  },
  {
    key: 'XAI_API_KEY',
    label: 'xAI API Key',
    provider: 'xai',
    category: 'ai',
    note: 'يُفعّل Grok 2.',
  },
  {
    key: 'OPENROUTER_API_KEY',
    label: 'OpenRouter API Key',
    provider: 'openrouter',
    category: 'ai',
    note: 'موجه إضافي يفتح الوصول لنماذج متعددة عبر مفتاح واحد.',
  },
  {
    key: 'CENTRAL_DB_URL',
    label: 'رابط قاعدة البيانات المركزية',
    category: 'database',
    note: 'رابط PostgreSQL يُحفظ في ذاكرة السيرفر أو Settings → Secrets فقط.',
  },
  {
    key: 'CLOUD_STORAGE_ENABLED',
    label: 'تفعيل التخزين السحابي (اختياري)',
    category: 'cloud',
    note: 'اضبطها على true لتفعيل الربط السحابي أو false للتعطيل.',
  },
  {
    key: 'CLOUD_STORAGE_BUCKET',
    label: 'اسم حاوية التخزين (Bucket)',
    category: 'cloud',
    note: 'يُستخدم لحفظ الأصول والنسخ الاحتياطية على السيرفر فقط.',
  },
  {
    key: 'CLOUD_STORAGE_ENDPOINT',
    label: 'نقطة نهاية التخزين السحابي (Endpoint)',
    category: 'cloud',
    note: 'رابط S3/R2/GCS المتوافق (https://...).',
  },
  {
    key: 'CLOUD_STORAGE_ACCESS_KEY',
    label: 'مفتاح وصول التخزين السحابي',
    category: 'cloud',
    note: 'يُحفظ على السيرفر فقط ولا يُرسل للمتصفح.',
  },
  {
    key: 'CLOUD_STORAGE_SECRET_KEY',
    label: 'المفتاح السري للتخزين السحابي',
    category: 'cloud',
    note: 'يُحفظ على السيرفر فقط ولا يُرسل للمتصفح.',
  },
  {
    key: 'TELEGRAM_BOT_TOKEN',
    label: 'Telegram Bot Token (إشعارات الهاتف)',
    category: 'cloud',
    note: 'لإرسال إشعارات فورية لهاتفك حتى عند إغلاق المتصفح (من @BotFather).',
  },
  {
    key: 'TELEGRAM_CHAT_ID',
    label: 'Telegram Chat ID (معرّف حسابك)',
    category: 'cloud',
    note: 'معرّف المحادثة الرقمي الخاص بك لاستقبال إشعارات نواة ستوديو.',
  },
];

const STARTER_SANDBOX_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: #0b0d12;
    color: #e6e9ef;
    font-family: system-ui, -apple-system, sans-serif;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100vh;
    padding: 16px;
    gap: 12px;
  }
  .hud {
    width: 100%;
    max-width: 520px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 14px;
    padding: 10px 14px;
    background: #141821;
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 10px;
  }
  canvas {
    width: 100%;
    max-width: 520px;
    aspect-ratio: 13 / 9;
    background: #0f131b;
    border: 1px solid rgba(59,130,246,0.35);
    border-radius: 12px;
    cursor: crosshair;
    touch-action: none;
  }
  button {
    background: #2563eb;
    color: #fff;
    border: 0;
    padding: 8px 18px;
    border-radius: 8px;
    font-weight: 600;
    cursor: pointer;
  }
  button:hover { background: #1d4ed8; }
  .muted { color: #94a3b8; font-size: 12px; }
</style>
</head>
<body>
  <div class="hud">
    <div>النقاط: <strong id="score">0</strong></div>
    <div>الأهداف الفائتة: <strong id="missed">0</strong>/5</div>
    <button id="restart">إعادة اللعب</button>
  </div>
  <canvas id="c" width="520" height="360"></canvas>
  <p class="muted">انقر أو المس الكرات الزرقاء قبل سقوطها لاختبار الساندبوكس المعزول.</p>
<script>
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const missedEl = document.getElementById('missed');
let orbs = [], score = 0, missed = 0, over = false, tick = 0;

function reset() {
  orbs = []; score = 0; missed = 0; over = false; tick = 0;
  scoreEl.textContent = '0'; missedEl.textContent = '0';
}
document.getElementById('restart').onclick = reset;

function spawn() {
  const r = 14 + Math.random() * 12;
  orbs.push({
    x: r + Math.random() * (canvas.width - r * 2),
    y: -r,
    r,
    v: 1.2 + Math.random() * 1.4 + score * 0.03,
    hue: 205 + Math.random() * 25
  });
}

function handlePoint(clientX, clientY) {
  if (over) { reset(); return; }
  const rect = canvas.getBoundingClientRect();
  const x = (clientX - rect.left) * (canvas.width / rect.width);
  const y = (clientY - rect.top) * (canvas.height / rect.height);
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    if (Math.hypot(x - o.x, y - o.y) <= o.r + 8) {
      orbs.splice(i, 1);
      score++;
      scoreEl.textContent = String(score);
      break;
    }
  }
}

canvas.addEventListener('pointerdown', (e) => handlePoint(e.clientX, e.clientY));

function loop() {
  tick++;
  if (!over && tick % Math.max(24, 52 - Math.floor(score * 0.7)) === 0) spawn();
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  for (let gx = 40; gx < canvas.width; gx += 40) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, canvas.height); ctx.stroke();
  }
  for (let gy = 40; gy < canvas.height; gy += 40) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(canvas.width, gy); ctx.stroke();
  }

  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i];
    if (!over) o.y += o.v;
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
    ctx.fillStyle = 'hsl(' + o.hue + ', 85%, 58%)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (!over && o.y - o.r > canvas.height) {
      orbs.splice(i, 1);
      missed++;
      missedEl.textContent = String(missed);
      if (missed >= 5) over = true;
    }
  }

  if (over) {
    ctx.fillStyle = 'rgba(11,13,18,0.72)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 24px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('انتهت الجولة — نقاطك: ' + score, canvas.width / 2, canvas.height / 2 - 6);
    ctx.fillStyle = '#93c5fd';
    ctx.font = '14px system-ui';
    ctx.fillText('انقر على اللوحة للعب مجدداً', canvas.width / 2, canvas.height / 2 + 24);
  }
  requestAnimationFrame(loop);
}
loop();
</script>
</body>
</html>`;

interface AdminCredential {
  saltHex: string;
  hashHex: string;
  claimedAt: string;
}

interface PersistedWorkspaceState {
  adminCredential: AdminCredential | null;
  projectSettings: ProjectSettings;
  priorities: RoutingPriorityConfig;
  accounts: LedgerAccount[];
  transactions: LedgerTransaction[];
  auditLogs: AuditLogEntry[];
  stagedChanges: StagedFileChange[];
  sandboxApps: SandboxApp[];
  providerEnabled: Record<ProviderId, boolean>;
  rounds: GameRound[];
  assets: CloudAssetEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'workspace-store.json');

function createDefaultState(): PersistedWorkspaceState {
  const now = new Date().toISOString();
  return {
    adminCredential: null,
    projectSettings: {
      repoFullName: DEFAULT_REPO,
      branch: 'main',
      systemInstructions:
        'أنت مهندس برمجيات ومدير نظام ذكي داخل بيئة نواة ستوديو. أجب دائماً باللغة العربية الواضحة، قدّر نسبة ثقتك بموضوعية من 0 إلى 100، واذكر أي مخاطر محتملة قبل اقتراح تعديلات حساسة على الكود أو الأرصدة.',
      selectedModel: 'gemini-3.5-flash-lite',
      temperature: 0.4,
      thinkingLevel: 'low',
      confidenceThreshold: 80,
      councilModeDefault: false,
    },
    priorities: {
      fast: ['gemini-3.5-flash-lite', 'gemini-helium', 'openrouter/free', 'llama-3.3-70b-versatile', 'gpt-4o-mini', 'claude-3-5-haiku-latest'],
      coding: ['gemini-3.5-flash-lite', 'gemini-helium', 'openrouter/free', 'claude-3-5-sonnet-latest', 'gpt-4o', 'deepseek-chat', 'gemini-4-neon', 'openrouter/auto'],
      review: ['gemini-3.5-flash-lite', 'gemini-helium', 'openrouter/free', 'deepseek-reasoner', 'o3-mini', 'gemini-4-carbon', 'claude-3-5-sonnet-latest', 'mistral-large-latest', 'grok-2-latest'],
    },
    accounts: [
      {
        id: 'acc_treasury',
        ownerName: 'الخزينة المركزية',
        role: 'treasury',
        balance: 50000,
        currency: 'نقطة',
        version: 1,
        updatedAt: now,
      },
      {
        id: 'acc_player_01',
        ownerName: 'حساب اللاعب #101',
        role: 'player',
        balance: 1250,
        currency: 'نقطة',
        version: 1,
        updatedAt: now,
      },
      {
        id: 'acc_player_02',
        ownerName: 'حساب اللاعب #102',
        role: 'player',
        balance: 480,
        currency: 'نقطة',
        version: 1,
        updatedAt: now,
      },
      {
        id: 'acc_admin',
        ownerName: 'حساب الأدمن التشغيلي',
        role: 'admin',
        balance: 10000,
        currency: 'نقطة',
        version: 1,
        updatedAt: now,
      },
    ],
    transactions: [],
    auditLogs: [
      {
        id: `log_${crypto.randomUUID().slice(0, 8)}`,
        timestamp: now,
        category: 'routing',
        action: 'تهيئة بيئة نواة ستوديو',
        actor: 'system',
        status: 'ok',
        details: 'تم تحميل كتالوج 15 نموذجاً عبر 8 مزودين وتفعيل بوابة الثقة عند عتبة 80%.',
      },
    ],
    stagedChanges: [],
    sandboxApps: [
      {
        id: 'sandbox_orb_catcher',
        title: 'لعبة التقاط الكرات (نموذج الساندبوكس)',
        description: 'لعبة مصغرة تعمل داخل iframe معزول (sandbox="allow-scripts") للتحقق الفوري قبل النشر.',
        html: STARTER_SANDBOX_HTML,
        updatedAt: now,
        sourceModel: 'starter-template',
      },
    ],
    providerEnabled: {
      gemini: true,
      openai: true,
      anthropic: true,
      deepseek: true,
      groq: true,
      mistral: true,
      xai: true,
      openrouter: true,
    },
    rounds: [],
    assets: [],
  };
}

function loadStateFromDisk(): PersistedWorkspaceState {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceState>;
      const defaults = createDefaultState();
      return {
        ...defaults,
        ...parsed,
        projectSettings: { ...defaults.projectSettings, ...(parsed.projectSettings ?? {}) },
        priorities: { ...defaults.priorities, ...(parsed.priorities ?? {}) },
        providerEnabled: { ...defaults.providerEnabled, ...(parsed.providerEnabled ?? {}) },
        rounds: Array.isArray(parsed.rounds) ? parsed.rounds : [],
        assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      };
    }
  } catch {
    // Fall back to fresh default state if store file is corrupt or unreadable.
  }
  return createDefaultState();
}

const state: PersistedWorkspaceState = loadStateFromDisk();

// Runtime-only secret overrides kept strictly in server memory (never written to disk or sent to browser)
const runtimeSecrets = new Map<string, string>();

// In-memory bearer sessions (never persisted to browser storage)
const activeSessions = new Map<string, { createdAt: number; label: string; panelUnlockedAt?: number }>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const PANEL_UNLOCK_TTL_MS = 30 * 60 * 1000;

function persistStateSync(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// Strict async mutex for atomic server-side transactions (wallet debit/credit)
let txMutexChain: Promise<void> = Promise.resolve();
function withTxLock<T>(fn: () => Promise<T> | T): Promise<T> {
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prev = txMutexChain;
  txMutexChain = prev.then(() => next);
  return prev.then(async () => {
    try {
      return await fn();
    } finally {
      release();
    }
  });
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

export function isEnvPasscodeSet(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

export function requiresAdminSetup(): boolean {
  return !isEnvPasscodeSet() && !state.adminCredential;
}

export async function claimInitialAdminPassword(password: string): Promise<{ ok: boolean; error?: string }> {
  return withTxLock(() => {
    if (!requiresAdminSetup()) {
      return { ok: false, error: 'تم إعداد كلمة مرور الأدمن مسبقاً.' };
    }
    if (!password || password.trim().length < 6) {
      return { ok: false, error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.' };
    }
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = hashPassword(password.trim(), saltHex);
    state.adminCredential = {
      saltHex,
      hashHex,
      claimedAt: new Date().toISOString(),
    };
    persistStateSync();
    appendAuditInternal({
      category: 'auth',
      action: 'تفعيل حساب الأدمن لأول مرة',
      actor: 'admin',
      status: 'ok',
      details: 'تم حفظ بصمة كلمة المرور (scrypt) وإغلاق مسار التهيئة.',
    });
    return { ok: true };
  });
}

export function verifyAdminPassword(password: string): boolean {
  const candidate = (password ?? '').trim();
  if (!candidate) return false;

  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  if (!state.adminCredential) return false;
  const computed = Buffer.from(hashPassword(candidate, state.adminCredential.saltHex), 'hex');
  const stored = Buffer.from(state.adminCredential.hashHex, 'hex');
  if (computed.length !== stored.length) return false;
  return crypto.timingSafeEqual(computed, stored);
}

export function issueSession(label = 'أدمن النظام'): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, { createdAt: Date.now(), label });
  return token;
}

export function verifySession(token: string | undefined | null): { valid: boolean; label: string } {
  if (!token) return { valid: false, label: '' };
  const record = activeSessions.get(token);
  if (!record) return { valid: false, label: '' };
  if (Date.now() - record.createdAt > SESSION_TTL_MS) {
    activeSessions.delete(token);
    return { valid: false, label: '' };
  }
  return { valid: true, label: record.label };
}

export function revokeSession(token: string | undefined | null): void {
  if (token) activeSessions.delete(token);
}

export function unlockAdminPanelSession(token: string | undefined | null): boolean {
  if (!token) return false;
  const record = activeSessions.get(token);
  if (!record) return false;
  record.panelUnlockedAt = Date.now();
  return true;
}

export function lockAdminPanelSession(token: string | undefined | null): void {
  if (!token) return;
  const record = activeSessions.get(token);
  if (record) record.panelUnlockedAt = undefined;
}

export function isAdminPanelUnlocked(token: string | undefined | null): boolean {
  if (!token) return false;
  const record = activeSessions.get(token);
  if (!record || !record.panelUnlockedAt) return false;
  if (Date.now() - record.panelUnlockedAt > PANEL_UNLOCK_TTL_MS) {
    record.panelUnlockedAt = undefined;
    return false;
  }
  return true;
}

export function getSecretValue(key: string): string | undefined {
  const runtime = runtimeSecrets.get(key);
  if (runtime && runtime.trim().length > 0) return runtime.trim();
  const envVal = process.env[key];
  if (envVal && envVal.trim().length > 0) return envVal.trim();
  return undefined;
}

export function setRuntimeSecret(key: string, value: string): { ok: boolean; error?: string } {
  const def = SECRET_DEFINITIONS.find((d) => d.key === key);
  if (!def) {
    return { ok: false, error: 'مفتاح غير مدعوم في الخزنة.' };
  }
  if (def.readOnly) {
    return { ok: false, error: 'المفتاح الرئيسي GEMINI_API_KEY يُدار تلقائياً من بيئة التشغيل (Settings → Secrets).' };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    runtimeSecrets.delete(key);
  } else {
    runtimeSecrets.set(key, trimmed);
  }
  appendAuditInternal({
    category: 'vault',
    action: trimmed ? `تحديث المفتاح السري ${key}` : `حذف المفتاح المؤقت ${key}`,
    actor: 'admin',
    status: 'ok',
    details: trimmed ? 'تم الحفظ في ذاكرة السيرفر فقط دون إرساله إلى المتصفح.' : 'تمت إزالة القيمة من ذاكرة السيرفر.',
  });
  return { ok: true };
}

export function getSecretStatuses(): SecretStatus[] {
  return SECRET_DEFINITIONS.map((def) => {
    const hasRuntime = Boolean(runtimeSecrets.get(def.key)?.trim());
    const hasEnv = Boolean(process.env[def.key]?.trim());
    return {
      ...def,
      configured: hasRuntime || hasEnv,
      source: hasRuntime ? 'runtime' : hasEnv ? 'env' : 'none',
    };
  });
}

export function getGeminiKeySlots(): Array<{ slot: string; key: string }> {
  const slots: Array<{ slot: string; key: string }> = [];
  for (const keyName of ['GEMINI_API_KEY', 'GEMINI_API_KEY_BACKUP_1', 'GEMINI_API_KEY_BACKUP_2']) {
    const val = getSecretValue(keyName);
    if (val) slots.push({ slot: keyName, key: val });
  }
  return slots;
}

function appendAuditInternal(input: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `log_${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    ...input,
  };
  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 250) {
    state.auditLogs = state.auditLogs.slice(0, 250);
  }
  persistStateSync();
  return entry;
}

export function appendAudit(input: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  return appendAuditInternal(input);
}

export function getProjectSettings(): ProjectSettings {
  return { ...state.projectSettings };
}

export function updateProjectSettings(patch: Partial<ProjectSettings>): ProjectSettings {
  const next: ProjectSettings = {
    ...state.projectSettings,
    repoFullName:
      typeof patch.repoFullName === 'string' && patch.repoFullName.includes('/')
        ? patch.repoFullName.trim().slice(0, 120)
        : state.projectSettings.repoFullName,
    branch:
      typeof patch.branch === 'string' && patch.branch.trim()
        ? patch.branch.trim().slice(0, 120)
        : state.projectSettings.branch,
    systemInstructions:
      typeof patch.systemInstructions === 'string'
        ? patch.systemInstructions.slice(0, 8000)
        : state.projectSettings.systemInstructions,
    selectedModel:
      typeof patch.selectedModel === 'string' && MODEL_CATALOG.some((m) => m.id === patch.selectedModel)
        ? patch.selectedModel
        : state.projectSettings.selectedModel,
    temperature:
      typeof patch.temperature === 'number' && Number.isFinite(patch.temperature)
        ? Math.min(2, Math.max(0, patch.temperature))
        : state.projectSettings.temperature,
    thinkingLevel:
      patch.thinkingLevel && ['minimal', 'low', 'medium', 'high'].includes(patch.thinkingLevel)
        ? patch.thinkingLevel
        : state.projectSettings.thinkingLevel,
    confidenceThreshold:
      typeof patch.confidenceThreshold === 'number' && Number.isFinite(patch.confidenceThreshold)
        ? Math.min(99, Math.max(50, Math.round(patch.confidenceThreshold)))
        : state.projectSettings.confidenceThreshold,
    councilModeDefault:
      typeof patch.councilModeDefault === 'boolean'
        ? patch.councilModeDefault
        : state.projectSettings.councilModeDefault,
  };
  state.projectSettings = next;
  persistStateSync();
  return { ...next };
}

export function getPriorities(): RoutingPriorityConfig {
  return {
    fast: [...state.priorities.fast],
    coding: [...state.priorities.coding],
    review: [...state.priorities.review],
  };
}

export function updatePriorities(patch: Partial<RoutingPriorityConfig>): RoutingPriorityConfig {
  const validIds = new Set(MODEL_CATALOG.map((m) => m.id));
  const sanitize = (arr: unknown, fallback: string[]) => {
    if (!Array.isArray(arr)) return fallback;
    const filtered = arr.filter((x): x is string => typeof x === 'string' && validIds.has(x));
    const unique = Array.from(new Set(filtered));
    return unique.length > 0 ? unique : fallback;
  };
  state.priorities = {
    fast: sanitize(patch.fast, state.priorities.fast),
    coding: sanitize(patch.coding, state.priorities.coding),
    review: sanitize(patch.review, state.priorities.review),
  };
  persistStateSync();
  appendAuditInternal({
    category: 'routing',
    action: 'تحديث أولويات راوتر النماذج',
    actor: 'admin',
    status: 'ok',
    details: 'تم حفظ ترتيب التوجيه والتبديل التلقائي لكل فئة مهام.',
  });
  return getPriorities();
}

export function getAccounts(): LedgerAccount[] {
  return state.accounts.map((a) => ({ ...a }));
}

export function getTransactions(): LedgerTransaction[] {
  return state.transactions.map((t) => ({ ...t }));
}

export function getAuditLogs(): AuditLogEntry[] {
  return state.auditLogs.map((l) => ({ ...l }));
}

export function getStagedChanges(): StagedFileChange[] {
  return state.stagedChanges.map((s) => ({ ...s }));
}

export function getSandboxApps(): SandboxApp[] {
  return state.sandboxApps.map((s) => ({ ...s }));
}

export function normalizeRepoFilePath(rawPath: string): string | null {
  const cleaned = rawPath.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('\\') || cleaned.includes('\0') || cleaned.includes('..')) {
    return null;
  }
  const normalized = path.posix.normalize(cleaned);
  if (normalized.startsWith('..') || normalized === '.' || normalized.startsWith('/')) {
    return null;
  }
  return normalized;
}

export function upsertStagedChange(change: StagedFileChange): { ok: boolean; error?: string; list: StagedFileChange[] } {
  const safePath = normalizeRepoFilePath(change.path);
  if (!safePath) {
    return { ok: false, error: 'مسار الملف غير صالح.', list: getStagedChanges() };
  }
  const normalizedChange: StagedFileChange = {
    ...change,
    path: safePath,
    stagedAt: new Date().toISOString(),
  };
  const idx = state.stagedChanges.findIndex((c) => c.path === safePath);
  if (idx >= 0) {
    state.stagedChanges[idx] = normalizedChange;
  } else {
    state.stagedChanges.unshift(normalizedChange);
  }
  persistStateSync();
  return { ok: true, list: getStagedChanges() };
}

export function removeStagedChange(filePath: string): StagedFileChange[] {
  const safePath = normalizeRepoFilePath(filePath);
  state.stagedChanges = state.stagedChanges.filter((c) => c.path !== (safePath ?? filePath));
  persistStateSync();
  return getStagedChanges();
}

export function clearStagedChangesByPaths(paths: string[]): StagedFileChange[] {
  const set = new Set(paths);
  state.stagedChanges = state.stagedChanges.filter((c) => !set.has(c.path));
  persistStateSync();
  return getStagedChanges();
}

export function saveSandboxApp(input: {
  id?: string;
  title: string;
  description: string;
  html: string;
  sourceModel?: string;
}): SandboxApp[] {
  const id = input.id?.trim() || `sandbox_${crypto.randomUUID().slice(0, 8)}`;
  const app: SandboxApp = {
    id,
    title: input.title.trim().slice(0, 100) || 'تطبيق ساندبوكس جديد',
    description: input.description.trim().slice(0, 300) || 'معاينة معزولة',
    html: input.html,
    updatedAt: new Date().toISOString(),
    sourceModel: input.sourceModel,
  };
  const idx = state.sandboxApps.findIndex((s) => s.id === id);
  if (idx >= 0) {
    state.sandboxApps[idx] = app;
  } else {
    state.sandboxApps.unshift(app);
  }
  if (state.sandboxApps.length > 20) {
    state.sandboxApps = state.sandboxApps.slice(0, 20);
  }
  persistStateSync();
  return getSandboxApps();
}

// Atomic server-side credit/debit operation with mutex serialization & idempotency
export async function executeAtomicLedgerMutation(params: {
  accountId: string;
  type: 'credit' | 'debit';
  amount: number;
  reason: string;
  actor: string;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  duplicate?: boolean;
  accounts: LedgerAccount[];
  transaction?: LedgerTransaction;
  auditEntry?: AuditLogEntry;
}> {
  return withTxLock(() => {
    const idempotencyKey = (params.idempotencyKey?.trim() || `idem_${crypto.randomUUID()}`).slice(0, 120);
    const existing = state.transactions.find((t) => t.idempotencyKey === idempotencyKey);
    if (existing) {
      return {
        ok: true,
        duplicate: true,
        accounts: getAccounts(),
        transaction: existing,
      };
    }

    const amount = Math.round(Number(params.amount));
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
      return {
        ok: false,
        error: 'المبلغ يجب أن يكون عدداً صحيحاً موجباً (بين 1 و 1,000,000).',
        accounts: getAccounts(),
      };
    }

    const account = state.accounts.find((a) => a.id === params.accountId);
    if (!account) {
      return { ok: false, error: 'الحساب المطلوب غير موجود.', accounts: getAccounts() };
    }

    if (params.type !== 'credit' && params.type !== 'debit') {
      return { ok: false, error: 'نوع العملية غير مدعوم.', accounts: getAccounts() };
    }

    const balanceBefore = account.balance;
    if (params.type === 'debit' && balanceBefore < amount) {
      const auditEntry = appendAuditInternal({
        category: 'ledger',
        action: 'رفض عملية خصم ذرية',
        actor: params.actor,
        status: 'error',
        details: `رصيد غير كافٍ في ${account.ownerName} (${balanceBefore} < ${amount}).`,
      });
      return {
        ok: false,
        error: `الرصيد غير كافٍ لإتمام الخصم الذري. الرصيد الحالي: ${balanceBefore} ${account.currency}.`,
        accounts: getAccounts(),
        auditEntry,
      };
    }

    const balanceAfter = params.type === 'credit' ? balanceBefore + amount : balanceBefore - amount;
    account.balance = balanceAfter;
    account.version += 1;
    account.updatedAt = new Date().toISOString();

    const transaction: LedgerTransaction = {
      id: `tx_${crypto.randomUUID().slice(0, 8)}`,
      idempotencyKey,
      accountId: account.id,
      ownerName: account.ownerName,
      type: params.type,
      amount,
      balanceBefore,
      balanceAfter,
      reason: params.reason.trim().slice(0, 240) || (params.type === 'credit' ? 'إيداع أدمن' : 'خصم أدمن'),
      actor: params.actor,
      createdAt: account.updatedAt,
    };

    state.transactions.unshift(transaction);
    if (state.transactions.length > 300) {
      state.transactions = state.transactions.slice(0, 300);
    }

    const auditEntry = appendAuditInternal({
      category: 'ledger',
      action: params.type === 'credit' ? 'إيداع ذري في الرصيد' : 'خصم ذري من الرصيد',
      actor: params.actor,
      status: 'ok',
      details: `${account.ownerName}: ${balanceBefore} ← ${balanceAfter} (${params.type === 'credit' ? '+' : '-'}${amount}) · السبب: ${transaction.reason}`,
    });

    persistStateSync();

    return {
      ok: true,
      accounts: getAccounts(),
      transaction,
      auditEntry,
    };
  });
}

const PROVIDER_META: Array<{ provider: ProviderId; label: string; secretKey: string }> = [
  { provider: 'gemini', label: 'Google Gemini', secretKey: 'GEMINI_API_KEY' },
  { provider: 'openrouter', label: 'OpenRouter', secretKey: 'OPENROUTER_API_KEY' },
  { provider: 'openai', label: 'OpenAI', secretKey: 'OPENAI_API_KEY' },
  { provider: 'anthropic', label: 'Anthropic', secretKey: 'ANTHROPIC_API_KEY' },
  { provider: 'deepseek', label: 'DeepSeek', secretKey: 'DEEPSEEK_API_KEY' },
  { provider: 'groq', label: 'Groq', secretKey: 'GROQ_API_KEY' },
  { provider: 'mistral', label: 'Mistral', secretKey: 'MISTRAL_API_KEY' },
  { provider: 'xai', label: 'xAI', secretKey: 'XAI_API_KEY' },
];

export function getProviderEnabledMap(): Record<ProviderId, boolean> {
  return { ...state.providerEnabled };
}

export function isProviderEnabled(provider: ProviderId): boolean {
  return state.providerEnabled[provider] !== false;
}

export function setProviderEnabled(
  provider: ProviderId,
  enabled: boolean,
  actor: string
): { ok: boolean; error?: string; providerEnabled: Record<ProviderId, boolean>; auditEntry?: AuditLogEntry } {
  if (!PROVIDER_META.some((p) => p.provider === provider)) {
    return { ok: false, error: 'مزوّد غير معروف.', providerEnabled: getProviderEnabledMap() };
  }
  state.providerEnabled[provider] = Boolean(enabled);
  const auditEntry = appendAuditInternal({
    category: 'routing',
    action: enabled ? `تفعيل المزوّد ${provider}` : `تعطيل المزوّد ${provider}`,
    actor,
    status: 'ok',
    details: enabled ? 'سيعود المزوّد للعمل ضمن أولويات الراوتر.' : 'تم استثناء المزوّد مؤقتاً من التوجيه التلقائي.',
  });
  persistStateSync();
  return { ok: true, providerEnabled: getProviderEnabledMap(), auditEntry };
}

export function getProviderHealthList(): ProviderHealthItem[] {
  return PROVIDER_META.map((meta) => {
    const configured =
      meta.provider === 'gemini'
        ? getGeminiKeySlots().length > 0
        : Boolean(getSecretValue(meta.secretKey));
    return {
      provider: meta.provider,
      label: meta.label,
      secretKey: meta.secretKey,
      configured,
      enabled: isProviderEnabled(meta.provider),
      modelCount: MODEL_CATALOG.filter((m) => m.provider === meta.provider).length,
    };
  });
}

export function getRounds(): GameRound[] {
  return state.rounds.map((r) => ({ ...r }));
}

export function getCloudAssets(): CloudAssetEntry[] {
  return state.assets.map((a) => ({ ...a }));
}

export function recordCloudAsset(asset: CloudAssetEntry, actor: string): {
  assets: CloudAssetEntry[];
  auditEntry: AuditLogEntry;
} {
  state.assets.unshift(asset);
  if (state.assets.length > 100) {
    state.assets = state.assets.slice(0, 100);
  }
  const auditEntry = appendAuditInternal({
    category: 'cloud',
    action: asset.kind === 'backup' ? 'إنشاء نسخة احتياطية' : 'تسجيل أصل تخزين',
    actor,
    status: 'ok',
    details: `${asset.name} (${asset.sizeBytes} بايت) · ${asset.storageMode} · sha256:${asset.checksum}`,
  });
  persistStateSync();
  return { assets: getCloudAssets(), auditEntry };
}

export async function startGameRoundAtomic(params: {
  accountId: string;
  stake: number;
  note: string;
  actor: string;
  idempotencyKey?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  duplicate?: boolean;
  round?: GameRound;
  rounds: GameRound[];
  accounts: LedgerAccount[];
  transaction?: LedgerTransaction;
  auditEntry?: AuditLogEntry;
}> {
  return withTxLock(() => {
    const idempotencyKey = (params.idempotencyKey?.trim() || `round_${crypto.randomUUID()}`).slice(0, 120);
    const existing = state.rounds.find((r) => r.idempotencyKey === idempotencyKey);
    if (existing) {
      return {
        ok: true,
        duplicate: true,
        round: existing,
        rounds: getRounds(),
        accounts: getAccounts(),
      };
    }

    const stake = Math.round(Number(params.stake));
    if (!Number.isFinite(stake) || stake <= 0 || stake > 1_000_000) {
      return {
        ok: false,
        error: 'قيمة الجولة يجب أن تكون عدداً صحيحاً موجباً (1 إلى 1,000,000).',
        rounds: getRounds(),
        accounts: getAccounts(),
      };
    }

    const account = state.accounts.find((a) => a.id === params.accountId);
    if (!account) {
      return { ok: false, error: 'الحساب المحدد غير موجود.', rounds: getRounds(), accounts: getAccounts() };
    }

    if (account.balance < stake) {
      const auditEntry = appendAuditInternal({
        category: 'round',
        action: 'رفض بدء جولة (رصيد غير كافٍ)',
        actor: params.actor,
        status: 'error',
        details: `${account.ownerName}: الرصيد ${account.balance} أقل من قيمة الجولة ${stake}.`,
      });
      return {
        ok: false,
        error: `الرصيد غير كافٍ لبدء الجولة (${account.balance} < ${stake}).`,
        rounds: getRounds(),
        accounts: getAccounts(),
        auditEntry,
      };
    }

    const now = new Date().toISOString();
    const balanceBefore = account.balance;
    const balanceAfter = balanceBefore - stake;
    account.balance = balanceAfter;
    account.version += 1;
    account.updatedAt = now;

    const round: GameRound = {
      id: `rnd_${crypto.randomUUID().slice(0, 8)}`,
      idempotencyKey,
      accountId: account.id,
      ownerName: account.ownerName,
      stake,
      status: 'active',
      payout: 0,
      note: params.note.trim().slice(0, 200) || 'جولة جديدة',
      startedAt: now,
      actor: params.actor,
    };

    const transaction: LedgerTransaction = {
      id: `tx_${crypto.randomUUID().slice(0, 8)}`,
      idempotencyKey: `tx_${idempotencyKey}`,
      accountId: account.id,
      ownerName: account.ownerName,
      type: 'debit',
      amount: stake,
      balanceBefore,
      balanceAfter,
      reason: `خصم بدء جولة ${round.id}: ${round.note}`,
      actor: params.actor,
      createdAt: now,
    };

    state.rounds.unshift(round);
    state.transactions.unshift(transaction);
    if (state.rounds.length > 200) state.rounds = state.rounds.slice(0, 200);
    if (state.transactions.length > 300) state.transactions = state.transactions.slice(0, 300);

    const auditEntry = appendAuditInternal({
      category: 'round',
      action: 'بدء جولة مع خصم ذري',
      actor: params.actor,
      status: 'ok',
      details: `${round.id} · ${account.ownerName} · خصم ${stake} (${balanceBefore} ← ${balanceAfter})`,
    });

    persistStateSync();
    return {
      ok: true,
      round,
      rounds: getRounds(),
      accounts: getAccounts(),
      transaction,
      auditEntry,
    };
  });
}

export async function settleGameRoundAtomic(params: {
  roundId: string;
  outcome: 'won' | 'lost' | 'refunded';
  payout?: number;
  note?: string;
  actor: string;
}): Promise<{
  ok: boolean;
  error?: string;
  round?: GameRound;
  rounds: GameRound[];
  accounts: LedgerAccount[];
  transaction?: LedgerTransaction;
  auditEntry?: AuditLogEntry;
}> {
  return withTxLock(() => {
    const round = state.rounds.find((r) => r.id === params.roundId);
    if (!round) {
      return { ok: false, error: 'الجولة غير موجودة.', rounds: getRounds(), accounts: getAccounts() };
    }
    if (round.status !== 'active') {
      return { ok: false, error: 'تمت تسوية هذه الجولة مسبقاً (محمية من التكرار).', rounds: getRounds(), accounts: getAccounts() };
    }

    const account = state.accounts.find((a) => a.id === round.accountId);
    if (!account) {
      return { ok: false, error: 'حساب اللاعب المرتبط بالجولة غير موجود.', rounds: getRounds(), accounts: getAccounts() };
    }

    const now = new Date().toISOString();
    let creditAmount = 0;
    if (params.outcome === 'refunded') {
      creditAmount = round.stake;
    } else if (params.outcome === 'won') {
      const requested = Math.round(Number(params.payout ?? round.stake * 2));
      if (!Number.isFinite(requested) || requested < 0 || requested > 2_000_000) {
        return { ok: false, error: 'قيمة الجائزة غير صالحة.', rounds: getRounds(), accounts: getAccounts() };
      }
      creditAmount = requested;
    }

    let transaction: LedgerTransaction | undefined;
    if (creditAmount > 0) {
      const balanceBefore = account.balance;
      const balanceAfter = balanceBefore + creditAmount;
      account.balance = balanceAfter;
      account.version += 1;
      account.updatedAt = now;

      transaction = {
        id: `tx_${crypto.randomUUID().slice(0, 8)}`,
        idempotencyKey: `settle_${round.id}`,
        accountId: account.id,
        ownerName: account.ownerName,
        type: 'credit',
        amount: creditAmount,
        balanceBefore,
        balanceAfter,
        reason: params.outcome === 'refunded' ? `استرداد جولة ${round.id}` : `ربح جولة ${round.id}`,
        actor: params.actor,
        createdAt: now,
      };
      state.transactions.unshift(transaction);
      if (state.transactions.length > 300) state.transactions = state.transactions.slice(0, 300);
    }

    round.status = params.outcome;
    round.payout = creditAmount;
    round.settledAt = now;
    if (params.note?.trim()) round.note = params.note.trim().slice(0, 200);

    const outcomeLabel =
      params.outcome === 'won' ? 'فوز' : params.outcome === 'refunded' ? 'استرداد' : 'خسارة';
    const auditEntry = appendAuditInternal({
      category: 'round',
      action: `تسوية جولة (${outcomeLabel})`,
      actor: params.actor,
      status: 'ok',
      details: `${round.id} · ${account.ownerName} · العائد: ${creditAmount} نقطة`,
    });

    persistStateSync();
    return {
      ok: true,
      round,
      rounds: getRounds(),
      accounts: getAccounts(),
      transaction,
      auditEntry,
    };
  });
}
