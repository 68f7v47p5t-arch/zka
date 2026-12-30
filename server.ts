import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import type { ChatAttachment, ProviderId, RealtimeEvent, TaskPriorityType } from './src/types';
import {
  appendAudit,
  claimInitialAdminPassword,
  clearStagedChangesByPaths,
  DEFAULT_REPO,
  executeAtomicLedgerMutation,
  getAccounts,
  getAuditLogs,
  getCloudAssets,
  getPriorities,
  getProjectSettings,
  getProviderEnabledMap,
  getProviderHealthList,
  getRounds,
  getSandboxApps,
  getSecretStatuses,
  getSecretValue,
  getStagedChanges,
  getTransactions,
  isEnvPasscodeSet,
  issueSession,
  MODEL_CATALOG,
  normalizeRepoFilePath,
  recordCloudAsset,
  removeStagedChange,
  requiresAdminSetup,
  revokeSession,
  saveSandboxApp,
  setProviderEnabled,
  setRuntimeSecret,
  settleGameRoundAtomic,
  startGameRoundAtomic,
  updatePriorities,
  updateProjectSettings,
  upsertStagedChange,
  verifyAdminPassword,
  verifySession,
} from './server/store';
import {
  checkDatabaseHealth,
  mirrorRoundToCentralDb,
  mirrorTransactionToCentralDb,
} from './server/db';
import {
  checkCloudStorageHealth,
  writeServerBackupSnapshot,
} from './server/storage';
import {
  firePhoneAlertAsync,
  getPhoneAlertStatus,
  sendPhoneAlert,
} from './server/notify';
import {
  commitStagedFilesToGitHub,
  createGitHubRepo,
  fetchGitHubFileContent,
  fetchGitHubTree,
  listGitHubBranches,
  listGitHubRepos,
} from './server/github';
import { buildEscalationPack, runRoutedChat } from './server/router';

interface AuthedRequest extends Request {
  adminLabel?: string;
  sessionToken?: string;
}

const PORT = Number(process.env.PORT ?? 3000);
const app = express();
app.use(express.json({ limit: '12mb' }));

// Track authenticated WebSocket clients for real-time atomic state sync
const authedSockets = new Set<WebSocket>();

function broadcastEvent(event: RealtimeEvent): void {
  const payload = JSON.stringify(event);
  for (const ws of authedSockets) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function broadcastPresence(): void {
  broadcastEvent({ type: 'presence', connectedClients: authedSockets.size });
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const check = verifySession(token);
  if (!check.valid) {
    res.status(401).json({ error: 'يجب تسجيل الدخول كأدمن للوصول إلى هذه الأداة.' });
    return;
  }
  req.adminLabel = check.label;
  req.sessionToken = token ?? undefined;
  next();
}

// ---------- Auth Endpoints (Public) ----------
app.get('/api/auth/status', (req, res) => {
  const token = extractBearerToken(req);
  const check = verifySession(token);
  res.json({
    authenticated: check.valid,
    requiresSetup: requiresAdminSetup(),
    envPasscodeActive: isEnvPasscodeSet(),
    adminLabel: check.label || 'أدمن النظام',
  });
});

app.post('/api/auth/setup', async (req, res) => {
  const password = String(req.body?.password ?? '');
  const result = await claimInitialAdminPassword(password);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const token = issueSession('أدمن النظام');
  res.json({ token, adminLabel: 'أدمن النظام' });
});

app.post('/api/auth/login', (req, res) => {
  if (requiresAdminSetup()) {
    res.status(409).json({ error: 'يرجى تعيين كلمة مرور الأدمن أولاً.' });
    return;
  }
  const password = String(req.body?.password ?? '');
  if (!verifyAdminPassword(password)) {
    const entry = appendAudit({
      category: 'auth',
      action: 'محاولة دخول فاشلة',
      actor: 'unknown',
      status: 'warning',
      details: 'كلمة مرور غير صحيحة في بوابة الأدمن.',
    });
    broadcastEvent({ type: 'audit:created', entry });
    firePhoneAlertAsync({
      title: 'محاولة دخول فاشلة',
      body: 'تم رصد محاولة دخول بكلمة مرور غير صحيحة إلى بوابة أدمن نواة ستوديو.',
      severity: 'warning',
    });
    res.status(401).json({ error: 'كلمة مرور الأدمن غير صحيحة.' });
    return;
  }
  const token = issueSession('أدمن النظام');
  const entry = appendAudit({
    category: 'auth',
    action: 'تسجيل دخول أدمن',
    actor: 'أدمن النظام',
    status: 'ok',
    details: 'تم إصدار جلسة محمية في الذاكرة.',
  });
  broadcastEvent({ type: 'audit:created', entry });
  res.json({ token, adminLabel: 'أدمن النظام' });
});

app.post('/api/auth/logout', requireAdmin, (req: AuthedRequest, res) => {
  revokeSession(req.sessionToken);
  res.json({ ok: true });
});

// ---------- Protected Workspace API ----------
app.get('/api/workspace/bootstrap', requireAdmin, (_req, res) => {
  res.json({
    projectSettings: getProjectSettings(),
    priorities: getPriorities(),
    models: MODEL_CATALOG,
    secrets: getSecretStatuses(),
    accounts: getAccounts(),
    transactions: getTransactions(),
    auditLogs: getAuditLogs(),
    stagedChanges: getStagedChanges(),
    sandboxApps: getSandboxApps(),
    connectedClients: authedSockets.size,
    defaultRepo: DEFAULT_REPO,
    providerEnabled: getProviderEnabledMap(),
    rounds: getRounds(),
    assets: getCloudAssets(),
  });
});

// Vault (runtime-only secrets, never returned in plaintext)
app.get('/api/vault/secrets', requireAdmin, (_req, res) => {
  res.json({ secrets: getSecretStatuses() });
});

app.post('/api/vault/secrets', requireAdmin, (req: AuthedRequest, res) => {
  const key = String(req.body?.key ?? '');
  const value = String(req.body?.value ?? '');
  const result = setRuntimeSecret(key, value);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const latest = getAuditLogs()[0];
  if (latest) broadcastEvent({ type: 'audit:created', entry: latest });
  res.json({ ok: true, secrets: getSecretStatuses() });
});

app.post('/api/vault/test-openrouter', requireAdmin, async (req: AuthedRequest, res) => {
  const key = getSecretValue('OPENROUTER_API_KEY');
  if (!key) {
    res.status(400).json({ ok: false, error: 'مفتاح OPENROUTER_API_KEY غير مضبوط بعد على السيرفر.' });
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('https://openrouter.ai/api/v1/key', {
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    if (!response.ok) {
      const errText = await response.text();
      res.status(response.status).json({
        ok: false,
        error: `رفض OpenRouter الاتصال (${response.status}): ${errText.slice(0, 140)}`,
      });
      return;
    }
    const payload = (await response.json()) as {
      data?: { label?: string; is_free_tier?: boolean; limit_remaining?: number | null };
    };
    const info = payload.data ?? {};
    const entry = appendAudit({
      category: 'vault',
      action: 'اختبار اتصال OpenRouter',
      actor: req.adminLabel ?? 'admin',
      status: 'ok',
      details: `تم التحقق من المفتاح بنجاح${info.is_free_tier ? ' (طبقة مجانية)' : ''}.`,
    });
    broadcastEvent({ type: 'audit:created', entry });
    res.json({
      ok: true,
      isFreeTier: Boolean(info.is_free_tier),
      limitRemaining: info.limit_remaining ?? null,
      label: info.label ?? 'OpenRouter Key',
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: `تعذر الوصول إلى OpenRouter: ${err instanceof Error ? err.message : 'خطأ غير معروف'}`,
    });
  } finally {
    clearTimeout(timeout);
  }
});

app.post('/api/vault/test-github', requireAdmin, async (req: AuthedRequest, res) => {
  const token = getSecretValue('GITHUB_PAT');
  if (!token) {
    res.status(400).json({ ok: false, error: 'مفتاح GITHUB_PAT غير مضبوط بعد على السيرفر.' });
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'nawat-studio-workspace',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      const errText = await response.text();
      res.status(response.status).json({
        ok: false,
        error: `رفض GitHub التحقق (${response.status}): ${errText.slice(0, 140)}`,
      });
      return;
    }
    const scopes = response.headers.get('x-oauth-scopes') ?? '';
    const user = (await response.json()) as { login?: string; total_private_repos?: number };
    const entry = appendAudit({
      category: 'vault',
      action: 'اختبار اتصال GitHub',
      actor: req.adminLabel ?? 'admin',
      status: 'ok',
      details: `متصل بحساب ${user.login ?? 'غير معروف'}${scopes ? ` · الصلاحيات: ${scopes}` : ''}.`,
    });
    broadcastEvent({ type: 'audit:created', entry });
    res.json({
      ok: true,
      login: user.login ?? '',
      scopes,
      privateRepos: user.total_private_repos ?? null,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: `تعذر الوصول إلى GitHub: ${err instanceof Error ? err.message : 'خطأ غير معروف'}`,
    });
  } finally {
    clearTimeout(timeout);
  }
});

// Project Settings & Priorities
app.put('/api/settings', requireAdmin, (req, res) => {
  const updated = updateProjectSettings(req.body ?? {});
  broadcastEvent({ type: 'settings:updated', projectSettings: updated });
  res.json({ projectSettings: updated });
});

app.put('/api/router/priorities', requireAdmin, (req, res) => {
  const updated = updatePriorities(req.body ?? {});
  const latest = getAuditLogs()[0];
  if (latest) broadcastEvent({ type: 'audit:created', entry: latest });
  res.json({ priorities: updated });
});

// GitHub Endpoints
app.get('/api/github/repos', requireAdmin, async (_req, res) => {
  const settings = getProjectSettings();
  const result = await listGitHubRepos(settings.repoFullName || DEFAULT_REPO);
  res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/github/repos', requireAdmin, async (req: AuthedRequest, res) => {
  const result = await createGitHubRepo({
    name: String(req.body?.name ?? ''),
    description: typeof req.body?.description === 'string' ? req.body.description : '',
    isPrivate: Boolean(req.body?.isPrivate),
  });
  const entry = appendAudit({
    category: 'github',
    action: 'إنشاء مستودع GitHub جديد',
    actor: req.adminLabel ?? 'admin',
    status: result.ok ? 'ok' : 'error',
    details: result.ok && result.repo ? `تم إنشاء ${result.repo.fullName}` : result.error ?? 'فشل الإنشاء',
  });
  broadcastEvent({ type: 'audit:created', entry });
  res.status(result.ok ? 201 : 400).json(result);
});

app.get('/api/github/branches', requireAdmin, async (req, res) => {
  const repo = String(req.query.repo ?? getProjectSettings().repoFullName);
  const result = await listGitHubBranches(repo);
  res.status(result.ok ? 200 : 502).json(result);
});

app.get('/api/github/tree', requireAdmin, async (req, res) => {
  const repo = String(req.query.repo ?? getProjectSettings().repoFullName);
  const branch = String(req.query.branch ?? getProjectSettings().branch);
  const result = await fetchGitHubTree(repo, branch);
  res.status(result.ok ? 200 : 502).json(result);
});

app.get('/api/github/file', requireAdmin, async (req, res) => {
  const repo = String(req.query.repo ?? getProjectSettings().repoFullName);
  const branch = String(req.query.branch ?? getProjectSettings().branch);
  const filePath = String(req.query.path ?? '');
  const result = await fetchGitHubFileContent(repo, branch, filePath);
  res.status(result.ok ? 200 : 404).json(result);
});

app.post('/api/github/stage', requireAdmin, (req: AuthedRequest, res) => {
  const result = upsertStagedChange({
    path: String(req.body?.path ?? ''),
    originalContent: String(req.body?.originalContent ?? ''),
    updatedContent: String(req.body?.updatedContent ?? ''),
    originalSha: typeof req.body?.originalSha === 'string' ? req.body.originalSha : null,
    commitMessageHint: typeof req.body?.commitMessageHint === 'string' ? req.body.commitMessageHint : undefined,
    stagedAt: new Date().toISOString(),
    source: req.body?.source === 'agent' ? 'agent' : 'manual',
  });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  broadcastEvent({ type: 'staged:updated', stagedChanges: result.list });
  res.json({ stagedChanges: result.list });
});

app.delete('/api/github/stage', requireAdmin, (req, res) => {
  const filePath = String(req.query.path ?? req.body?.path ?? '');
  const list = removeStagedChange(filePath);
  broadcastEvent({ type: 'staged:updated', stagedChanges: list });
  res.json({ stagedChanges: list });
});

app.post('/api/github/commit', requireAdmin, async (req: AuthedRequest, res) => {
  const repoFullName = String(req.body?.repoFullName ?? getProjectSettings().repoFullName);
  const branch = String(req.body?.branch ?? getProjectSettings().branch);
  const message = String(req.body?.message ?? 'تحديث مؤكد من نواة ستوديو');
  const requestedPaths = Array.isArray(req.body?.paths)
    ? (req.body.paths as string[]).map((p) => String(p))
    : null;

  const allStaged = getStagedChanges();
  const toCommit = requestedPaths
    ? allStaged.filter((s) => requestedPaths.includes(s.path))
    : allStaged;

  if (toCommit.length === 0) {
    res.status(400).json({ error: 'لا توجد ملفات معدلة جاهزة للرفع.' });
    return;
  }

  const result = await commitStagedFilesToGitHub({
    repoFullName,
    branch,
    message,
    files: toCommit.map((f) => ({
      path: f.path,
      content: f.updatedContent,
      sha: f.originalSha,
    })),
  });

  if (result.committed.length > 0) {
    const remaining = clearStagedChangesByPaths(result.committed.map((c) => c.path));
    broadcastEvent({ type: 'staged:updated', stagedChanges: remaining });
  }

  const entry = appendAudit({
    category: 'github',
    action: 'رفع Commit يدوي على GitHub',
    actor: req.adminLabel ?? 'admin',
    status: result.ok ? 'ok' : 'error',
    details: result.ok
      ? `تم رفع ${result.committed.length} ملف إلى ${repoFullName}:${branch} — "${message}"`
      : result.error ?? 'فشل رفع التعديلات',
  });
  broadcastEvent({ type: 'audit:created', entry });

  res.status(result.ok ? 200 : 400).json({
    ...result,
    stagedChanges: getStagedChanges(),
  });
});

// Multimodal AI Chat + Multi-Model Router + Confidence Gate + Council Mode
app.post('/api/ai/chat', requireAdmin, async (req: AuthedRequest, res) => {
  const prompt = String(req.body?.prompt ?? '').trim();
  if (!prompt) {
    res.status(400).json({ error: 'يرجى كتابة أمر أو سؤال أولاً.' });
    return;
  }

  const rawTaskType = String(req.body?.taskType ?? 'coding');
  const taskType: TaskPriorityType =
    rawTaskType === 'fast' || rawTaskType === 'review' ? rawTaskType : 'coding';
  const councilMode = Boolean(req.body?.councilMode);
  const simulateFailover = Boolean(req.body?.simulateFailover);
  const history = Array.isArray(req.body?.history)
    ? req.body.history
        .filter((h: unknown) => h && typeof h === 'object')
        .slice(-10)
        .map((h: Record<string, unknown>) => ({
          role: (h.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: String(h.content ?? ''),
        }))
    : [];
  const attachments = Array.isArray(req.body?.attachments)
    ? (req.body.attachments as ChatAttachment[]).slice(0, 6)
    : [];

  try {
    const settings = getProjectSettings();
    const result = await runRoutedChat({
      prompt,
      history,
      attachments,
      taskType,
      settings,
      councilMode,
      simulateFailover,
    });

    const auditEntry = appendAudit({
      category: result.gateBlocked ? 'escalation' : 'routing',
      action: result.gateBlocked
        ? 'إيقاف التنفيذ عبر بوابة الثقة'
        : result.routingBadge.failoverOccurred
          ? 'تنفيذ مع تبديل تلقائي (Auto-Failover)'
          : 'تنفيذ طلب ذكاء اصطناعي',
      actor: req.adminLabel ?? 'admin',
      status: result.ok ? (result.gateBlocked ? 'warning' : 'ok') : 'error',
      details: `النموذج: ${result.routingBadge.executedModel} · الثقة: ${result.confidence}% · المهمة: ${taskType}${result.routingBadge.failoverReason ? ` · سبب التبديل: ${result.routingBadge.failoverReason}` : ''}`,
    });
    broadcastEvent({ type: 'audit:created', entry: auditEntry });

    res.status(result.ok ? 200 : 502).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'خطأ غير متوقع في محرك الذكاء الاصطناعي.';
    res.status(502).json({ ok: false, error: msg, answer: `تعذر إتمام الطلب: ${msg}`, confidence: 0, risks: [msg], proposedTools: [], gateBlocked: true });
  }
});

// Confirmed Admin Tool Execution Engine
app.post('/api/tools/execute', requireAdmin, async (req: AuthedRequest, res) => {
  const toolName = String(req.body?.toolName ?? '');
  const args = (req.body?.arguments ?? {}) as Record<string, unknown>;
  const actor = req.adminLabel ?? 'admin';

  if (toolName === 'adjust_wallet_balance') {
    const mutation = await executeAtomicLedgerMutation({
      accountId: String(args.accountId ?? ''),
      type: args.type === 'debit' ? 'debit' : 'credit',
      amount: Number(args.amount ?? 0),
      reason: String(args.reason ?? 'عملية مؤكدة من محرك أدوات الأدمن'),
      actor,
      idempotencyKey: typeof args.idempotencyKey === 'string' ? args.idempotencyKey : undefined,
    });

    if (mutation.auditEntry) {
      broadcastEvent({ type: 'audit:created', entry: mutation.auditEntry });
    }
    if (mutation.ok && mutation.transaction && !mutation.duplicate) {
      broadcastEvent({
        type: 'ledger:updated',
        accounts: mutation.accounts,
        transaction: mutation.transaction,
      });
    }

    if (!mutation.ok) {
      const escalationPack = buildEscalationPack({
        originalPrompt: `أداة adjust_wallet_balance: ${JSON.stringify(args)}`,
        affectedFiles: [],
        diffPreview: '',
        confidence: 0,
        reason: mutation.error ?? 'فشل العملية الذرية على الرصيد',
        risks: [mutation.error ?? 'تحقق من الرصيد ومعرّف الحساب'],
        modelUsed: 'admin-tool-engine',
      });
      res.status(400).json({ ok: false, error: mutation.error, escalationPack });
      return;
    }

    res.json({
      ok: true,
      result: mutation.duplicate
        ? 'تم تجاهل التكرار (Idempotent) — العملية مسجّلة مسبقاً.'
        : `تمت العملية الذرية بنجاح. الرصيد الجديد: ${mutation.transaction?.balanceAfter} نقطة.`,
      accounts: mutation.accounts,
      transaction: mutation.transaction,
    });
    return;
  }

  if (toolName === 'propose_file_edit') {
    const rawPath = String(args.path ?? '');
    const safePath = normalizeRepoFilePath(rawPath);
    if (!safePath) {
      res.status(400).json({ ok: false, error: 'مسار الملف غير صالح.' });
      return;
    }
    const settings = getProjectSettings();
    const existing = await fetchGitHubFileContent(settings.repoFullName, settings.branch, safePath);
    const updatedContent = String(args.updatedContent ?? '');
    const staged = upsertStagedChange({
      path: safePath,
      originalContent: existing.ok ? existing.content ?? '' : '',
      updatedContent,
      originalSha: existing.ok ? existing.sha ?? null : null,
      commitMessageHint: String(args.reason ?? `تحديث ${safePath}`),
      stagedAt: new Date().toISOString(),
      source: 'agent',
    });
    if (!staged.ok) {
      res.status(400).json({ ok: false, error: staged.error });
      return;
    }
    broadcastEvent({ type: 'staged:updated', stagedChanges: staged.list });
    const entry = appendAudit({
      category: 'tool',
      action: 'تجهيز تعديل ملف للمراجعة (Stage Diff)',
      actor,
      status: 'ok',
      details: `تمت إضافة ${safePath} إلى قائمة الفروقات بانتظار تأكيد الرفع على GitHub.`,
    });
    broadcastEvent({ type: 'audit:created', entry });
    res.json({
      ok: true,
      result: `تم تجهيز التعديل على ${safePath} في عارض الفروقات (Diff Viewer) للمراجعة قبل الـ Commit.`,
      stagedChanges: staged.list,
    });
    return;
  }

  if (toolName === 'create_sandbox_app') {
    const html = String(args.html ?? '').trim();
    if (!html) {
      res.status(400).json({ ok: false, error: 'محتوى HTML للتطبيق فارغ.' });
      return;
    }
    const apps = saveSandboxApp({
      title: String(args.title ?? 'تطبيق ساندبوكس جديد'),
      description: String(args.description ?? 'تم إنشاؤه عبر محرك أدوات نواة ستوديو'),
      html,
      sourceModel: typeof args.sourceModel === 'string' ? args.sourceModel : 'agent-tool',
    });
    broadcastEvent({ type: 'sandbox:updated', sandboxApps: apps });
    const entry = appendAudit({
      category: 'tool',
      action: 'نشر تطبيق في الساندبوكس المعزول',
      actor,
      status: 'ok',
      details: `تم تحديث المعاينة المعزولة: ${String(args.title ?? 'تطبيق جديد')}`,
    });
    broadcastEvent({ type: 'audit:created', entry });
    res.json({
      ok: true,
      result: 'تم حفظ التطبيق وتحديث نافذة المعاينة المعزولة (Sandbox iframe) بنجاح.',
      sandboxApps: apps,
    });
    return;
  }

  if (toolName === 'query_central_ledger') {
    const entry = appendAudit({
      category: 'tool',
      action: 'استعلام السجل المركزي للأرصدة',
      actor,
      status: 'ok',
      details: `عدد الحسابات: ${getAccounts().length} · عدد الحركات: ${getTransactions().length}`,
    });
    broadcastEvent({ type: 'audit:created', entry });
    res.json({
      ok: true,
      result: `السجل المركزي يحتوي على ${getAccounts().length} حسابات و${getTransactions().length} حركة ذرية موثقة.`,
      accounts: getAccounts(),
      transactions: getTransactions().slice(0, 20),
    });
    return;
  }

  res.status(400).json({ ok: false, error: `الأداة غير معروفة: ${toolName}` });
});

// Direct atomic ledger endpoint for Admin Operations Console
app.post('/api/ledger/mutate', requireAdmin, async (req: AuthedRequest, res) => {
  const mutation = await executeAtomicLedgerMutation({
    accountId: String(req.body?.accountId ?? ''),
    type: req.body?.type === 'debit' ? 'debit' : 'credit',
    amount: Number(req.body?.amount ?? 0),
    reason: String(req.body?.reason ?? ''),
    actor: req.adminLabel ?? 'admin',
    idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
  });

  if (mutation.auditEntry) {
    broadcastEvent({ type: 'audit:created', entry: mutation.auditEntry });
  }
  if (mutation.ok && mutation.transaction && !mutation.duplicate) {
    const acc = mutation.accounts.find((a) => a.id === mutation.transaction!.accountId);
    if (acc) {
      mirrorTransactionToCentralDb({
        id: mutation.transaction.id,
        idempotencyKey: mutation.transaction.idempotencyKey,
        accountId: acc.id,
        ownerName: acc.ownerName,
        role: acc.role,
        type: mutation.transaction.type,
        amount: mutation.transaction.amount,
        balanceBefore: mutation.transaction.balanceBefore,
        balanceAfter: mutation.transaction.balanceAfter,
        currency: acc.currency,
        version: acc.version,
        reason: mutation.transaction.reason,
        actor: mutation.transaction.actor,
      }).catch(() => undefined);
    }
    broadcastEvent({
      type: 'ledger:updated',
      accounts: mutation.accounts,
      transaction: mutation.transaction,
    });
    firePhoneAlertAsync({
      title: mutation.transaction.type === 'debit' ? 'خصم رصيد ذري' : 'إيداع رصيد ذري',
      body: `${mutation.transaction.ownerName}: ${mutation.transaction.type === 'debit' ? '-' : '+'}${mutation.transaction.amount} نقطة (الرصيد الجديد: ${mutation.transaction.balanceAfter})\nالسبب: ${mutation.transaction.reason}`,
      severity: 'info',
    });
  }

  res.status(mutation.ok ? 200 : 400).json(mutation);
});

// ---------- Admin Panel API (Protected by Active Session Auth) ----------
app.get('/api/admin/overview', requireAdmin, async (_req: AuthedRequest, res) => {
  const [db, cloud] = await Promise.all([
    checkDatabaseHealth(),
    Promise.resolve(checkCloudStorageHealth()),
  ]);
  res.json({
    db,
    cloud,
    providers: getProviderHealthList(),
    rounds: getRounds(),
    assets: getCloudAssets(),
    panelUnlocked: true,
    envPasscodeActive: isEnvPasscodeSet(),
  });
});

app.post('/api/admin/providers/toggle', requireAdmin, (req: AuthedRequest, res) => {
  const provider = String(req.body?.provider ?? '') as ProviderId;
  const enabled = Boolean(req.body?.enabled);
  const result = setProviderEnabled(provider, enabled, req.adminLabel ?? 'admin');
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  if (result.auditEntry) broadcastEvent({ type: 'audit:created', entry: result.auditEntry });
  broadcastEvent({ type: 'providers:updated', providerEnabled: result.providerEnabled });
  res.json({ ok: true, providers: getProviderHealthList(), providerEnabled: result.providerEnabled });
});

app.post('/api/admin/rounds/start', requireAdmin, async (req: AuthedRequest, res) => {
  const result = await startGameRoundAtomic({
    accountId: String(req.body?.accountId ?? ''),
    stake: Number(req.body?.stake ?? 0),
    note: String(req.body?.note ?? ''),
    actor: req.adminLabel ?? 'admin',
    idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
  });
  if (result.auditEntry) broadcastEvent({ type: 'audit:created', entry: result.auditEntry });
  if (result.ok && !result.duplicate) {
    if (result.round) {
      mirrorRoundToCentralDb({
        id: result.round.id,
        idempotencyKey: result.round.idempotencyKey,
        accountId: result.round.accountId,
        ownerName: result.round.ownerName,
        stake: result.round.stake,
        status: result.round.status,
        payout: result.round.payout,
        note: result.round.note,
        actor: result.round.actor,
      }).catch(() => undefined);
    }
    if (result.transaction) {
      const acc = result.accounts.find((a) => a.id === result.transaction!.accountId);
      if (acc) {
        mirrorTransactionToCentralDb({
          id: result.transaction.id,
          idempotencyKey: result.transaction.idempotencyKey,
          accountId: acc.id,
          ownerName: acc.ownerName,
          role: acc.role,
          type: result.transaction.type,
          amount: result.transaction.amount,
          balanceBefore: result.transaction.balanceBefore,
          balanceAfter: result.transaction.balanceAfter,
          currency: acc.currency,
          version: acc.version,
          reason: result.transaction.reason,
          actor: result.transaction.actor,
        }).catch(() => undefined);
      }
      broadcastEvent({ type: 'ledger:updated', accounts: result.accounts, transaction: result.transaction });
    }
    broadcastEvent({ type: 'rounds:updated', rounds: result.rounds, accounts: result.accounts });
    if (result.round) {
      firePhoneAlertAsync({
        title: 'بدء جولة جديدة',
        body: `${result.round.ownerName}: رهان ${result.round.stake} نقطة (${result.round.id})`,
        severity: 'info',
      });
    }
  }
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/admin/rounds/settle', requireAdmin, async (req: AuthedRequest, res) => {
  const outcomeRaw = String(req.body?.outcome ?? 'lost');
  const outcome = outcomeRaw === 'won' || outcomeRaw === 'refunded' ? outcomeRaw : 'lost';
  const result = await settleGameRoundAtomic({
    roundId: String(req.body?.roundId ?? ''),
    outcome,
    payout: req.body?.payout !== undefined ? Number(req.body.payout) : undefined,
    note: typeof req.body?.note === 'string' ? req.body.note : undefined,
    actor: req.adminLabel ?? 'admin',
  });
  if (result.auditEntry) broadcastEvent({ type: 'audit:created', entry: result.auditEntry });
  if (result.ok) {
    if (result.round) {
      mirrorRoundToCentralDb({
        id: result.round.id,
        idempotencyKey: result.round.idempotencyKey,
        accountId: result.round.accountId,
        ownerName: result.round.ownerName,
        stake: result.round.stake,
        status: result.round.status,
        payout: result.round.payout,
        note: result.round.note,
        actor: result.round.actor,
        settledAt: result.round.settledAt,
      }).catch(() => undefined);
    }
    if (result.transaction) {
      const acc = result.accounts.find((a) => a.id === result.transaction!.accountId);
      if (acc) {
        mirrorTransactionToCentralDb({
          id: result.transaction.id,
          idempotencyKey: result.transaction.idempotencyKey,
          accountId: acc.id,
          ownerName: acc.ownerName,
          role: acc.role,
          type: result.transaction.type,
          amount: result.transaction.amount,
          balanceBefore: result.transaction.balanceBefore,
          balanceAfter: result.transaction.balanceAfter,
          currency: acc.currency,
          version: acc.version,
          reason: result.transaction.reason,
          actor: result.transaction.actor,
        }).catch(() => undefined);
      }
      broadcastEvent({ type: 'ledger:updated', accounts: result.accounts, transaction: result.transaction });
    }
    broadcastEvent({ type: 'rounds:updated', rounds: result.rounds, accounts: result.accounts });
    if (result.round) {
      const outcomeAr =
        result.round.status === 'won' ? 'فوز' : result.round.status === 'refunded' ? 'استرداد' : 'خسارة';
      firePhoneAlertAsync({
        title: `تسوية جولة (${outcomeAr})`,
        body: `${result.round.ownerName} (${result.round.id}) — العائد: ${result.round.payout} نقطة`,
        severity: 'info',
      });
    }
  }
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/admin/storage/backup', requireAdmin, (req: AuthedRequest, res) => {
  try {
    const label = String(req.body?.name ?? 'workspace-backup');
    const asset = writeServerBackupSnapshot({
      name: label,
      kind: req.body?.kind === 'asset' ? 'asset' : 'backup',
      createdBy: req.adminLabel ?? 'admin',
      payload: {
        exportedAt: new Date().toISOString(),
        settings: getProjectSettings(),
        accounts: getAccounts(),
        transactions: getTransactions().slice(0, 100),
        rounds: getRounds().slice(0, 100),
        auditLogs: getAuditLogs().slice(0, 100),
      },
    });
    const saved = recordCloudAsset(asset, req.adminLabel ?? 'admin');
    broadcastEvent({ type: 'audit:created', entry: saved.auditEntry });
    broadcastEvent({ type: 'assets:updated', assets: saved.assets });
    res.json({ ok: true, asset, assets: saved.assets, cloud: checkCloudStorageHealth() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'فشل إنشاء النسخة الاحتياطية.' });
  }
});

// Phone Notifications (Telegram Server-Side Push)
app.get('/api/notifications/status', requireAdmin, (_req, res) => {
  res.json(getPhoneAlertStatus());
});

app.post('/api/notifications/test', requireAdmin, async (req: AuthedRequest, res) => {
  const result = await sendPhoneAlert({
    title: 'اختبار إشعارات الهاتف',
    body: 'تم ربط إشعارات نواة ستوديو بهاتفك بنجاح.',
    severity: 'info',
  });
  const entry = appendAudit({
    category: 'cloud',
    action: 'اختبار إشعارات الهاتف',
    actor: req.adminLabel ?? 'admin',
    status: result.ok ? 'ok' : 'warning',
    details: result.ok ? 'تم إرسال إشعار تجريبي عبر Telegram.' : (result.error ?? 'فشل الإرسال'),
  });
  broadcastEvent({ type: 'audit:created', entry });
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/notifications/dispatch', requireAdmin, (req: AuthedRequest, res) => {
  const title = String(req.body?.title ?? '').trim();
  const body = String(req.body?.body ?? '').trim();
  if (!title || !body) {
    res.status(400).json({ ok: false, error: 'العنوان والمحتوى مطلوبان.' });
    return;
  }
  const severity =
    req.body?.severity === 'error' || req.body?.severity === 'warning' ? req.body.severity : 'info';
  firePhoneAlertAsync({ title, body, severity });
  res.json({ ok: true, queued: getPhoneAlertStatus().telegramConfigured });
});

// Direct Sandbox save endpoint
app.post('/api/sandbox/save', requireAdmin, (req: AuthedRequest, res) => {
  const html = String(req.body?.html ?? '');
  if (!html.trim()) {
    res.status(400).json({ error: 'الكود فارغ.' });
    return;
  }
  const apps = saveSandboxApp({
    id: typeof req.body?.id === 'string' ? req.body.id : undefined,
    title: String(req.body?.title ?? 'معاينة مخصصة'),
    description: String(req.body?.description ?? ''),
    html,
  });
  broadcastEvent({ type: 'sandbox:updated', sandboxApps: apps });
  res.json({ sandboxApps: apps });
});

// ---------- HTTP + WebSocket + Vite Bootstrap ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  let authenticated = false;
  const authTimer = setTimeout(() => {
    if (!authenticated) ws.close(4001, 'Auth timeout');
  }, 6000);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as { type?: string; token?: string };
      if (!authenticated && msg.type === 'auth') {
        const check = verifySession(msg.token);
        if (!check.valid) {
          ws.close(4003, 'Unauthorized');
          return;
        }
        authenticated = true;
        clearTimeout(authTimer);
        authedSockets.add(ws);
        ws.send(JSON.stringify({ type: 'presence', connectedClients: authedSockets.size }));
        broadcastPresence();
      }
    } catch {
      ws.close(4000, 'Bad payload');
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    if (authenticated) {
      authedSockets.delete(ws);
      broadcastPresence();
    }
  });
});

async function start(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Nawat Studio server running on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
