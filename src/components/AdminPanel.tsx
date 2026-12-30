import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  Cloud,
  Database,
  History,
  Link2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trophy,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { CloudErrorBoundary } from './CloudErrorBoundary';
import { CloudGameSyncPanel } from './CloudGameSyncPanel';
import { LegacyGameControlPanel } from './LegacyGameControlPanel';
import { PhoneNotificationsCard } from './PhoneNotificationsCard';
import type {
  AdminPanelOverview,
  AuditLogEntry,
  CloudAssetEntry,
  GameRound,
  LedgerAccount,
  LedgerTransaction,
  ProviderId,
} from '../types';

interface AdminPanelProps {
  accounts: LedgerAccount[];
  transactions: LedgerTransaction[];
  auditLogs: AuditLogEntry[];
  rounds: GameRound[];
  assets: CloudAssetEntry[];
  connectedClients: number;
  onLedgerUpdated: (accounts: LedgerAccount[], tx?: LedgerTransaction) => void;
  onRoundsUpdated: (rounds: GameRound[], accounts?: LedgerAccount[]) => void;
  onAssetsUpdated: (assets: CloudAssetEntry[]) => void;
  onProvidersUpdated: (map: Record<ProviderId, boolean>) => void;
}

const AUDIT_CATEGORY_LABELS: Record<AuditLogEntry['category'], string> = {
  auth: 'دخول',
  tool: 'أداة',
  github: 'GitHub',
  ledger: 'رصيد ذري',
  vault: 'خزنة',
  routing: 'راوتر',
  escalation: 'تصعيد',
  round: 'جولة',
  cloud: 'تخزين سحابي',
};

const ROUND_STATUS_LABELS: Record<GameRound['status'], string> = {
  active: 'نشطة',
  won: 'فوز',
  lost: 'خسارة',
  refunded: 'مستردة',
};

function generateIdempotencyKey(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminPanel({
  accounts,
  transactions,
  auditLogs,
  rounds,
  assets,
  connectedClients,
  onLedgerUpdated,
  onRoundsUpdated,
  onAssetsUpdated,
  onProvidersUpdated,
}: AdminPanelProps) {
  const [activeSection, setActiveSection] = useState<
    'legacy' | 'cloud' | 'notifications' | 'system' | 'ledger' | 'audit'
  >('legacy');
  const [overview, setOverview] = useState<AdminPanelOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  // Provider toggle state
  const [togglingProvider, setTogglingProvider] = useState<ProviderId | null>(null);
  const [providerNotice, setProviderNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Balance adjustment form
  const [ledgerAccountId, setLedgerAccountId] = useState(accounts[1]?.id ?? accounts[0]?.id ?? '');
  const [ledgerType, setLedgerType] = useState<'credit' | 'debit'>('credit');
  const [ledgerAmount, setLedgerAmount] = useState('100');
  const [ledgerReason, setLedgerReason] = useState('');
  const [ledgerIdemKey, setLedgerIdemKey] = useState(() => generateIdempotencyKey('adm_tx'));
  const [ledgerBusy, setLedgerBusy] = useState(false);
  const [ledgerFeedback, setLedgerFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Game round form
  const [roundAccountId, setRoundAccountId] = useState(accounts[1]?.id ?? accounts[0]?.id ?? '');
  const [roundStake, setRoundStake] = useState('50');
  const [roundNote, setRoundNote] = useState('جولة قياسية');
  const [roundIdemKey, setRoundIdemKey] = useState(() => generateIdempotencyKey('adm_rnd'));
  const [roundBusy, setRoundBusy] = useState(false);
  const [roundFeedback, setRoundFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [settlingRoundId, setSettlingRoundId] = useState<string | null>(null);
  const [payoutDrafts, setPayoutDrafts] = useState<Record<string, string>>({});

  // Cloud backup form
  const [backupName, setBackupName] = useState('nawat-snapshot');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Audit filter
  const [logFilter, setLogFilter] = useState<'all' | AuditLogEntry['category']>('all');

  useEffect(() => {
    if (!ledgerAccountId && accounts[0]?.id) setLedgerAccountId(accounts[1]?.id ?? accounts[0].id);
    if (!roundAccountId && accounts[0]?.id) setRoundAccountId(accounts[1]?.id ?? accounts[0].id);
  }, [accounts, ledgerAccountId, roundAccountId]);

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError(null);
    const res = await apiRequest<AdminPanelOverview>('/api/admin/overview');
    setLoadingOverview(false);
    if (!res.ok) {
      setOverviewError(res.error ?? 'تعذر تحميل حالة لوحة التحكم.');
      return;
    }
    setOverview(res.data);
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  async function handleToggleProvider(provider: ProviderId, enabled: boolean) {
    setTogglingProvider(provider);
    setProviderNotice(null);
    const res = await apiRequest<{
      ok: boolean;
      error?: string;
      providers?: AdminPanelOverview['providers'];
      providerEnabled?: Record<ProviderId, boolean>;
    }>('/api/admin/providers/toggle', {
      method: 'POST',
      body: JSON.stringify({ provider, enabled }),
    });
    setTogglingProvider(null);
    if (!res.ok) {
      setProviderNotice({ ok: false, text: res.error ?? res.data?.error ?? 'تعذر تحديث حالة المزوّد.' });
      return;
    }
    if (res.data.providers) {
      setOverview((prev) => (prev ? { ...prev, providers: res.data.providers! } : prev));
    }
    if (res.data.providerEnabled) {
      onProvidersUpdated(res.data.providerEnabled);
    }
    setProviderNotice({
      ok: true,
      text: `تم ${enabled ? 'تفعيل' : 'تعطيل'} المزوّد ${provider} وتحديث الراوتر فوراً.`,
    });
  }

  async function handleLedgerSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedReason = ledgerReason.trim();
    if (!trimmedReason) {
      setLedgerFeedback({ ok: false, text: 'يجب كتابة سبب تعديل الرصيد لتوثيقه في سجل العمليات.' });
      return;
    }
    setLedgerBusy(true);
    setLedgerFeedback(null);
    const res = await apiRequest<{
      ok: boolean;
      duplicate?: boolean;
      error?: string;
      accounts?: LedgerAccount[];
      transaction?: LedgerTransaction;
    }>('/api/ledger/mutate', {
      method: 'POST',
      body: JSON.stringify({
        accountId: ledgerAccountId,
        type: ledgerType,
        amount: Number(ledgerAmount),
        reason: trimmedReason,
        idempotencyKey: ledgerIdemKey.trim() || undefined,
      }),
    });
    setLedgerBusy(false);

    if (!res.ok) {
      setLedgerFeedback({ ok: false, text: res.error ?? res.data?.error ?? 'فشل تعديل الرصيد.' });
      return;
    }
    if (res.data.accounts) {
      onLedgerUpdated(res.data.accounts, res.data.transaction);
    }
    setLedgerFeedback({
      ok: true,
      text: res.data.duplicate
        ? 'تم منع الخصم/الإيداع المزدوج: مفتاح Idempotency مُسجّل مسبقاً.'
        : `تم تسجيل العملية الذرية بنجاح. الرصيد الجديد: ${res.data.transaction?.balanceAfter} نقطة.`,
    });
    setLedgerReason('');
    setLedgerIdemKey(generateIdempotencyKey('adm_tx'));
  }

  async function handleStartRound(e: FormEvent) {
    e.preventDefault();
    setRoundBusy(true);
    setRoundFeedback(null);
    const res = await apiRequest<{
      ok: boolean;
      duplicate?: boolean;
      error?: string;
      round?: GameRound;
      rounds?: GameRound[];
      accounts?: LedgerAccount[];
      transaction?: LedgerTransaction;
    }>('/api/admin/rounds/start', {
      method: 'POST',
      body: JSON.stringify({
        accountId: roundAccountId,
        stake: Number(roundStake),
        note: roundNote.trim(),
        idempotencyKey: roundIdemKey.trim() || undefined,
      }),
    });
    setRoundBusy(false);
    if (!res.ok) {
      setRoundFeedback({ ok: false, text: res.error ?? res.data?.error ?? 'تعذر بدء الجولة.' });
      return;
    }
    if (res.data.rounds) onRoundsUpdated(res.data.rounds, res.data.accounts);
    if (res.data.accounts) onLedgerUpdated(res.data.accounts, res.data.transaction);
    setRoundFeedback({
      ok: true,
      text: res.data.duplicate
        ? 'تم تجاهل الطلب المكرر (Idempotent) — الجولة مفتوحة مسبقاً.'
        : `بدأت الجولة ${res.data.round?.id ?? ''} وخُصم ${res.data.round?.stake ?? roundStake} نقطة ذرياً.`,
    });
    setRoundIdemKey(generateIdempotencyKey('adm_rnd'));
  }

  async function handleSettleRound(round: GameRound, outcome: 'won' | 'lost' | 'refunded') {
    setSettlingRoundId(round.id);
    setRoundFeedback(null);
    const customPayout = Number(payoutDrafts[round.id] ?? round.stake * 2);
    const res = await apiRequest<{
      ok: boolean;
      error?: string;
      rounds?: GameRound[];
      accounts?: LedgerAccount[];
      transaction?: LedgerTransaction;
    }>('/api/admin/rounds/settle', {
      method: 'POST',
      body: JSON.stringify({
        roundId: round.id,
        outcome,
        payout: outcome === 'won' ? customPayout : undefined,
      }),
    });
    setSettlingRoundId(null);
    if (!res.ok) {
      setRoundFeedback({ ok: false, text: res.error ?? res.data?.error ?? 'تعذرت تسوية الجولة.' });
      return;
    }
    if (res.data.rounds) onRoundsUpdated(res.data.rounds, res.data.accounts);
    if (res.data.accounts) onLedgerUpdated(res.data.accounts, res.data.transaction);
    setRoundFeedback({
      ok: true,
      text: `تمت تسوية الجولة ${round.id} (${ROUND_STATUS_LABELS[outcome]}).`,
    });
  }

  async function handleCreateBackup(e: FormEvent) {
    e.preventDefault();
    setBackupBusy(true);
    setBackupFeedback(null);
    const res = await apiRequest<{
      ok: boolean;
      error?: string;
      asset?: CloudAssetEntry;
      assets?: CloudAssetEntry[];
      cloud?: AdminPanelOverview['cloud'];
    }>('/api/admin/storage/backup', {
      method: 'POST',
      body: JSON.stringify({ name: backupName.trim() || 'workspace-backup', kind: 'backup' }),
    });
    setBackupBusy(false);
    if (!res.ok) {
      setBackupFeedback({ ok: false, text: res.error ?? res.data?.error ?? 'تعذر إنشاء النسخة الاحتياطية.' });
      return;
    }
    if (res.data.assets) onAssetsUpdated(res.data.assets);
    if (res.data.cloud) {
      setOverview((prev) => (prev ? { ...prev, cloud: res.data.cloud! } : prev));
    }
    setBackupFeedback({
      ok: true,
      text: `تم حفظ النسخة ${res.data.asset?.name ?? ''} بنجاح (${res.data.asset?.storageMode === 'cloud-s3' ? 'سحابي' : 'محلي معزول'}).`,
    });
  }

  const activeRoundsCount = rounds.filter((r) => r.status === 'active').length;
  const configuredProvidersCount = overview?.providers.filter((p) => p.configured).length ?? 0;
  const filteredLogs = logFilter === 'all' ? auditLogs : auditLogs.filter((l) => l.category === logFilter);

  return (
    <div className="h-full overflow-y-auto p-5 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-7">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2E3033] pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-[#A8C7FA] shrink-0" />
              <h2 className="text-xl font-semibold text-white">لوحة التحكم المستقلة (Admin Panel)</h2>
            </div>
            <p className="text-sm text-[#9AA0A6]">
              تحكم مركزي محمي بالتحقق من جلسة الدخول لإدارة الاتصال، المزوّدين، الأرصدة، الجولات، والنسخ الاحتياطية مباشرة.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchOverview}
              disabled={loadingOverview}
              className="h-9 px-3.5 rounded-full bg-[#282A2C] hover:bg-[#333639] border border-[#3C4043] text-xs text-[#E3E3E3] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              <span>تحديث الحالة</span>
            </button>
          </div>
        </div>

        {overviewError && (
          <div className="text-xs text-[#F28B82] bg-[#F28B82]/10 border border-[#F28B82]/30 rounded-xl p-3">
            {overviewError}
          </div>
        )}

        {/* Compact Tab Boxes Navigation (No Long Vertical Scroll) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {(
            [
              { id: 'legacy', label: 'اللعبة الحية', sub: 'القاعدة الحالية', icon: Link2 },
              { id: 'cloud', label: 'السحابة الجديدة', sub: 'Firebase نواة', icon: Cloud },
              { id: 'notifications', label: 'الإشعارات', sub: 'الهاتف والتطبيق', icon: Bell },
              { id: 'system', label: 'النظام والمزوّدون', sub: `${configuredProvidersCount}/${overview?.providers.length ?? 8} مزوّد`, icon: Database },
              { id: 'ledger', label: 'الأرصدة والجولات', sub: `${activeRoundsCount} نشطة`, icon: Wallet },
              { id: 'audit', label: 'السجل والمراقبة', sub: `${auditLogs.length} عملية`, icon: History },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`text-right rounded-xl p-3 border transition-colors cursor-pointer space-y-1 ${
                  active
                    ? 'bg-[#1B2A41] border-[#A8C7FA]/60 text-white'
                    : 'bg-[#131314] border-[#2E3033] text-[#C4C7C5] hover:border-[#3C4043] hover:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#A8C7FA]' : 'text-[#8E918F]'}`} />
                  <span className={`text-[10px] ${active ? 'text-[#A8C7FA]' : 'text-[#8E918F]'}`}>
                    {item.sub}
                  </span>
                </div>
                <div className="text-xs font-semibold truncate">{item.label}</div>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Live Control for the Already-Launched Legacy Game */}
        {activeSection === 'legacy' && (
          <CloudErrorBoundary>
            <LegacyGameControlPanel />
          </CloudErrorBoundary>
        )}

        {/* TAB 2: Global Real-Time Cloud Sync (Nawat Firebase Firestore) */}
        {activeSection === 'cloud' && (
          <CloudErrorBoundary>
            <CloudGameSyncPanel />
          </CloudErrorBoundary>
        )}

        {/* TAB 3: Phone Notifications */}
        {activeSection === 'notifications' && <PhoneNotificationsCard />}

        {/* Quick Live Status Row (Shown under System tab) */}
        {activeSection === 'system' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#9AA0A6]">
              <span className="flex items-center gap-1.5">
                <Database className="w-4 h-4 text-[#A8C7FA]" />
                <span>قاعدة البيانات المركزية</span>
              </span>
              <span
                className={`font-medium ${
                  overview?.db.connected ? 'text-[#81C995]' : 'text-[#FDD663]'
                }`}
              >
                {overview ? (overview.db.mode === 'postgres' ? 'PostgreSQL' : 'مخزن ذري محلي') : '...'}
              </span>
            </div>
            <div className="text-sm text-[#E3E3E3] leading-relaxed">
              {overview?.db.message ?? 'جاري فحص حالة الاتصال...'}
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-[#8E918F] tabular-nums pt-1 border-t border-[#2E3033]">
              <span>الاستجابة: {overview?.db.latencyMs ?? 0}ms</span>
              <span>الجداول: {overview?.db.tables.length ?? 0}</span>
            </div>
          </div>

          <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#9AA0A6]">
              <span className="flex items-center gap-1.5">
                <Cloud className="w-4 h-4 text-[#A8C7FA]" />
                <span>التخزين السحابي</span>
              </span>
              <span
                className={`font-medium ${
                  !overview?.cloud.enabled
                    ? 'text-[#8E918F]'
                    : overview.cloud.mode === 'cloud-s3'
                      ? 'text-[#81C995]'
                      : 'text-[#FDD663]'
                }`}
              >
                {overview
                  ? overview.cloud.mode === 'cloud-s3'
                    ? 'S3 متصل'
                    : overview.cloud.mode === 'disabled'
                      ? 'معطّل'
                      : 'نسخ محلي'
                  : '...'}
              </span>
            </div>
            <div className="text-sm text-[#E3E3E3] leading-relaxed">
              {overview?.cloud.message ?? 'جاري فحص إعدادات التخزين...'}
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-[#8E918F] pt-1 border-t border-[#2E3033]">
              <span className="truncate max-w-[140px]">{overview?.cloud.bucket || 'بدون حاوية'}</span>
              <span className="tabular-nums">ملفات: {assets.length}</span>
            </div>
          </div>

          <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#9AA0A6]">
              <span>المزوّدون والعمليات الحية</span>
              <span className="text-[#81C995] font-medium">جاهزة للتحكم</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div>
                <div className="text-[11px] text-[#8E918F]">مزوّدون</div>
                <div className="text-lg font-semibold text-white tabular-nums">
                  {configuredProvidersCount}/{overview?.providers.length ?? 8}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#8E918F]">جولات نشطة</div>
                <div className="text-lg font-semibold text-white tabular-nums">{activeRoundsCount}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#8E918F]">جلسات</div>
                <div className="text-lg font-semibold text-[#81C995] tabular-nums">{connectedClients}</div>
              </div>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#8E918F] pt-1 border-t border-[#2E3033]">
              <span>حماية اللوحة</span>
              <span className="text-[#C4C7C5]">جلسة الدخول النشطة</span>
            </div>
          </div>
        </div>
        )}

        {/* Direct Admin Controls (Filtered by Active Tab) */}
        {(activeSection === 'system' || activeSection === 'ledger' || activeSection === 'audit') && (
          overview ? (
          <div className="space-y-7">
            {/* 1. Providers Control */}
            {activeSection === 'system' && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-white">حالة مزوّدي الذكاء الاصطناعي والتحكم بهم</h3>
                  <p className="text-xs text-[#9AA0A6]">
                    تعطيل أي مزوّد يمنع الراوتر من استدعائه فوراً دون حذف مفتاحه من السيرفر.
                  </p>
                </div>
              </div>

              {providerNotice && (
                <div
                  className={`text-xs rounded-xl p-3 border ${
                    providerNotice.ok
                      ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                      : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                  }`}
                >
                  {providerNotice.text}
                </div>
              )}

              <div className="overflow-x-auto border border-[#2E3033] rounded-xl bg-[#131314]">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-[#2E3033] text-[#9AA0A6] bg-[#18191B]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">المزوّد</th>
                      <th className="py-2.5 px-4 font-medium">المتغير على السيرفر</th>
                      <th className="py-2.5 px-4 font-medium">المفتاح</th>
                      <th className="py-2.5 px-4 font-medium">النماذج</th>
                      <th className="py-2.5 px-4 font-medium">التشغيل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2E3033]">
                    {overview.providers.map((p) => (
                      <tr key={p.provider} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4 text-white font-medium">{p.label}</td>
                        <td className="py-2.5 px-4 font-mono text-[#9AA0A6]" dir="ltr">
                          {p.secretKey}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className={p.configured ? 'text-[#81C995]' : 'text-[#8E918F]'}>
                            {p.configured ? 'مضبوط' : 'غير مضبوط'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[#C4C7C5]">
                          {p.modelCount}
                        </td>
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            disabled={togglingProvider === p.provider}
                            onClick={() => handleToggleProvider(p.provider, !p.enabled)}
                            className={`h-7 px-3 rounded-full text-[11px] font-medium cursor-pointer disabled:opacity-50 transition-colors ${
                              p.enabled
                                ? 'bg-[#1B2A41] text-[#A8C7FA] hover:bg-[#223552]'
                                : 'bg-[#282A2C] text-[#9AA0A6] hover:text-white'
                            }`}
                          >
                            {togglingProvider === p.provider
                              ? '...'
                              : p.enabled
                                ? 'مفعّل — تعطيل'
                                : 'معطّل — تفعيل'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            )}

            {/* 2. Balance Adjustment + Game Round Controls */}
            {activeSection === 'ledger' && (
            <>
            <div className="grid lg:grid-cols-2 gap-6">
              {/* Balance Adjustment */}
              <form
                onSubmit={handleLedgerSubmit}
                className="bg-[#131314] border border-[#2E3033] rounded-xl p-5 space-y-4"
              >
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-white">تعديل الرصيد مع تسجيل السبب</h3>
                  <p className="text-xs text-[#9AA0A6]">
                    محمي بقفل ذري ومفتاح Idempotency لمنع الخصم المزدوج.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="adm-ledger-acc" className="block text-xs text-[#C4C7C5] mb-1">
                      الحساب
                    </label>
                    <select
                      id="adm-ledger-acc"
                      value={ledgerAccountId}
                      onChange={(e) => setLedgerAccountId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id} className="bg-[#1E1F20]">
                          {a.ownerName} ({a.balance} {a.currency})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="adm-ledger-amt" className="block text-xs text-[#C4C7C5] mb-1">
                      المبلغ
                    </label>
                    <input
                      id="adm-ledger-amt"
                      type="number"
                      min={1}
                      max={1000000}
                      required
                      value={ledgerAmount}
                      onChange={(e) => setLedgerAmount(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#8AB4F8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 p-1 bg-[#1E1F20] rounded-lg border border-[#2E3033]">
                  <button
                    type="button"
                    onClick={() => setLedgerType('credit')}
                    className={`py-1.5 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer ${
                      ledgerType === 'credit'
                        ? 'bg-[#1E8E3E] text-white'
                        : 'text-[#9AA0A6] hover:text-white'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>إيداع</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLedgerType('debit')}
                    className={`py-1.5 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer ${
                      ledgerType === 'debit'
                        ? 'bg-[#D93025] text-white'
                        : 'text-[#9AA0A6] hover:text-white'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>خصم</span>
                  </button>
                </div>

                <div>
                  <label htmlFor="adm-ledger-reason" className="block text-xs text-[#C4C7C5] mb-1">
                    السبب (إلزامي ويُوثّق في Audit Log)
                  </label>
                  <input
                    id="adm-ledger-reason"
                    type="text"
                    required
                    value={ledgerReason}
                    onChange={(e) => setLedgerReason(e.target.value)}
                    placeholder="مثال: تعويض جولة ملغاة أو مكافأة مسابقة"
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
                  />
                </div>

                <div>
                  <label htmlFor="adm-ledger-idem" className="block text-xs text-[#C4C7C5] mb-1">
                    مفتاح منع التكرار (Idempotency Key)
                  </label>
                  <input
                    id="adm-ledger-idem"
                    type="text"
                    dir="ltr"
                    value={ledgerIdemKey}
                    onChange={(e) => setLedgerIdemKey(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-[11px] font-mono text-[#9AA0A6] focus:outline-none focus:border-[#8AB4F8]"
                  />
                </div>

                {ledgerFeedback && (
                  <div
                    className={`text-xs rounded-lg p-2.5 border ${
                      ledgerFeedback.ok
                        ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                        : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                    }`}
                  >
                    {ledgerFeedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={ledgerBusy}
                  className="w-full h-9 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-50 text-[#062E6F] text-xs font-semibold cursor-pointer"
                >
                  {ledgerBusy ? 'جاري التنفيذ...' : 'اعتماد تعديل الرصيد'}
                </button>
              </form>

              {/* Start Round Form */}
              <form
                onSubmit={handleStartRound}
                className="bg-[#131314] border border-[#2E3033] rounded-xl p-5 space-y-4"
              >
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-white">بدء جولة جديدة (خصم ذري)</h3>
                  <p className="text-xs text-[#9AA0A6]">
                    يُخصم رهان الجولة فورياً وتُحفظ في سجل الجولات لمنع التسوية المزدوجة.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="adm-round-acc" className="block text-xs text-[#C4C7C5] mb-1">
                      حساب اللاعب
                    </label>
                    <select
                      id="adm-round-acc"
                      value={roundAccountId}
                      onChange={(e) => setRoundAccountId(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id} className="bg-[#1E1F20]">
                          {a.ownerName} ({a.balance} {a.currency})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="adm-round-stake" className="block text-xs text-[#C4C7C5] mb-1">
                      قيمة الجولة (نقطة)
                    </label>
                    <input
                      id="adm-round-stake"
                      type="number"
                      min={1}
                      max={1000000}
                      required
                      value={roundStake}
                      onChange={(e) => setRoundStake(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#8AB4F8]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="adm-round-note" className="block text-xs text-[#C4C7C5] mb-1">
                    وصف الجولة
                  </label>
                  <input
                    id="adm-round-note"
                    type="text"
                    value={roundNote}
                    onChange={(e) => setRoundNote(e.target.value)}
                    placeholder="مثال: جولة التحدي اليومي"
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
                  />
                </div>

                <div>
                  <label htmlFor="adm-round-idem" className="block text-xs text-[#C4C7C5] mb-1">
                    مفتاح منع التكرار (Idempotency Key)
                  </label>
                  <input
                    id="adm-round-idem"
                    type="text"
                    dir="ltr"
                    value={roundIdemKey}
                    onChange={(e) => setRoundIdemKey(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-[11px] font-mono text-[#9AA0A6] focus:outline-none focus:border-[#8AB4F8]"
                  />
                </div>

                {roundFeedback && (
                  <div
                    className={`text-xs rounded-lg p-2.5 border ${
                      roundFeedback.ok
                        ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                        : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                    }`}
                  >
                    {roundFeedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={roundBusy}
                  className="w-full h-9 rounded-full bg-[#282A2C] hover:bg-[#333639] border border-[#3C4043] text-[#E3E3E3] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5 text-[#A8C7FA]" />
                  <span>{roundBusy ? 'جاري فتح الجولة...' : 'بدء الجولة وخصم القيمة'}</span>
                </button>
              </form>
            </div>

            {/* 3. Active & Recent Rounds Table */}
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-white">سجل الجولات ({rounds.length})</h3>
              <div className="overflow-x-auto border border-[#2E3033] rounded-xl bg-[#131314]">
                {rounds.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#8E918F]">
                    لا توجد جولات مسجّلة بعد. ابدأ جولة جديدة أعلاه لاختبار الخصم الذري والتسوية.
                  </div>
                ) : (
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-[#2E3033] text-[#9AA0A6] bg-[#18191B]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">المعرّف</th>
                        <th className="py-2.5 px-3 font-medium">اللاعب</th>
                        <th className="py-2.5 px-3 font-medium">الرهان</th>
                        <th className="py-2.5 px-3 font-medium">الحالة</th>
                        <th className="py-2.5 px-3 font-medium">العائد</th>
                        <th className="py-2.5 px-3 font-medium">إجراء / تسوية</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2E3033]">
                      {rounds.slice(0, 30).map((r) => {
                        const isActive = r.status === 'active';
                        const isSettling = settlingRoundId === r.id;
                        return (
                          <tr key={r.id} className="hover:bg-white/[0.02]">
                            <td className="py-2.5 px-3 font-mono text-[#9AA0A6] whitespace-nowrap">{r.id}</td>
                            <td className="py-2.5 px-3 text-white whitespace-nowrap">{r.ownerName}</td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[#E3E3E3]">{r.stake}</td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={
                                  r.status === 'active'
                                    ? 'text-[#FDD663]'
                                    : r.status === 'won'
                                      ? 'text-[#81C995]'
                                      : r.status === 'refunded'
                                        ? 'text-[#A8C7FA]'
                                        : 'text-[#F28B82]'
                                }
                              >
                                {ROUND_STATUS_LABELS[r.status]}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-[#C4C7C5]">
                              {r.payout}
                            </td>
                            <td className="py-2.5 px-3">
                              {isActive ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    max={2000000}
                                    aria-label={`قيمة جائزة ${r.id}`}
                                    value={payoutDrafts[r.id] ?? String(r.stake * 2)}
                                    onChange={(e) =>
                                      setPayoutDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                                    }
                                    className="w-20 h-7 px-2 rounded-md bg-[#1E1F20] border border-[#3C4043] text-[11px] font-mono tabular-nums text-white"
                                  />
                                  <button
                                    type="button"
                                    disabled={isSettling}
                                    onClick={() => handleSettleRound(r, 'won')}
                                    className="h-7 px-2 rounded-md bg-[#1E8E3E]/25 hover:bg-[#1E8E3E]/40 text-[#81C995] text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <Trophy className="w-3 h-3" />
                                    <span>فوز</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSettling}
                                    onClick={() => handleSettleRound(r, 'lost')}
                                    className="h-7 px-2 rounded-md bg-[#D93025]/25 hover:bg-[#D93025]/40 text-[#F28B82] text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    <span>خسارة</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isSettling}
                                    onClick={() => handleSettleRound(r, 'refunded')}
                                    className="h-7 px-2 rounded-md bg-[#1B2A41] hover:bg-[#223552] text-[#A8C7FA] text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>استرداد</span>
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-[#8E918F] truncate max-w-[180px] block">
                                  {r.note}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
            </>
            )}

            {/* 4. Cloud Storage & Backups */}
            {activeSection === 'system' && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-white">التخزين السحابي والنسخ الاحتياطية</h3>
                  <p className="text-xs text-[#9AA0A6]">
                    تُحفظ النسخ عبر متغيرات بيئة السيرفر فقط مع بصمة SHA-256 لكل لقطة، وتبقى مفاتيح السحابة اختيارية.
                  </p>
                </div>

                <form onSubmit={handleCreateBackup} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={backupName}
                    onChange={(e) => setBackupName(e.target.value)}
                    placeholder="اسم النسخة الاحتياطية"
                    aria-label="اسم النسخة الاحتياطية"
                    className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8] w-44"
                  />
                  <button
                    type="submit"
                    disabled={backupBusy}
                    className="h-9 px-4 rounded-full bg-[#282A2C] hover:bg-[#333639] border border-[#3C4043] text-xs text-[#E3E3E3] flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Archive className="w-3.5 h-3.5 text-[#A8C7FA]" />
                    <span>{backupBusy ? 'جاري الحفظ...' : 'إنشاء نسخة'}</span>
                  </button>
                </form>
              </div>

              {backupFeedback && (
                <div
                  className={`text-xs rounded-xl p-3 border ${
                    backupFeedback.ok
                      ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                      : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                  }`}
                >
                  {backupFeedback.text}
                </div>
              )}

              <div className="overflow-x-auto border border-[#2E3033] rounded-xl bg-[#131314]">
                {assets.length === 0 ? (
                  <div className="py-7 text-center text-xs text-[#8E918F]">
                    لا توجد نسخ احتياطية أو ملفات أصول مسجّلة بعد.
                  </div>
                ) : (
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-[#2E3033] text-[#9AA0A6] bg-[#18191B]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">الملف</th>
                        <th className="py-2.5 px-4 font-medium">الوضع</th>
                        <th className="py-2.5 px-4 font-medium">الحجم</th>
                        <th className="py-2.5 px-4 font-medium">البصمة (SHA-256)</th>
                        <th className="py-2.5 px-4 font-medium">التوقيت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2E3033]">
                      {assets.slice(0, 20).map((a) => (
                        <tr key={a.id} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 px-4 font-mono text-white" dir="ltr">
                            {a.name}
                          </td>
                          <td className="py-2.5 px-4 text-[#C4C7C5]">
                            {a.storageMode === 'cloud-s3' ? 'سحابي (S3)' : 'محلي معزول'}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-[#C4C7C5]">
                            {formatBytes(a.sizeBytes)}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-[#8E918F]" dir="ltr">
                            {a.checksum.slice(0, 12)}...
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-[#9AA0A6] whitespace-nowrap">
                            {new Date(a.createdAt).toLocaleString('ar-EG')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
            )}

            {/* 5. Recent Transactions Snapshot */}
            {activeSection === 'ledger' && (
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-white">ملخص آخر الحركات المالية ({transactions.length})</h3>
              <div className="overflow-x-auto border border-[#2E3033] rounded-xl bg-[#131314]">
                {transactions.length === 0 ? (
                  <div className="py-7 text-center text-xs text-[#8E918F]">
                    لا توجد حركات مالية بعد.
                  </div>
                ) : (
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-[#2E3033] text-[#9AA0A6] bg-[#18191B]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">الحساب</th>
                        <th className="py-2.5 px-4 font-medium">النوع</th>
                        <th className="py-2.5 px-4 font-medium">المبلغ</th>
                        <th className="py-2.5 px-4 font-medium">الرصيد بعد</th>
                        <th className="py-2.5 px-4 font-medium">السبب</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2E3033]">
                      {transactions.slice(0, 15).map((t) => (
                        <tr key={t.id} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 px-4 text-white">{t.ownerName}</td>
                          <td
                            className={`py-2.5 px-4 ${
                              t.type === 'credit' ? 'text-[#81C995]' : 'text-[#F28B82]'
                            }`}
                          >
                            {t.type === 'credit' ? 'إيداع' : 'خصم'}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-white">
                            {t.type === 'credit' ? '+' : '-'}
                            {t.amount}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums text-[#C4C7C5]">
                            {t.balanceAfter}
                          </td>
                          <td className="py-2.5 px-4 text-[#9AA0A6] max-w-[260px] truncate">{t.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
            )}

            {/* 6. Full Audit Log Review */}
            {activeSection === 'audit' && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-white">مراجعة سجل العمليات (Audit Log)</h3>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-[#131314] rounded-lg border border-[#2E3033]">
                  {(
                    [
                      'all',
                      'auth',
                      'ledger',
                      'round',
                      'cloud',
                      'routing',
                      'tool',
                      'github',
                      'vault',
                      'escalation',
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setLogFilter(cat)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                        logFilter === cat
                          ? 'bg-[#1B2A41] text-[#A8C7FA]'
                          : 'text-[#9AA0A6] hover:text-white'
                      }`}
                    >
                      {cat === 'all' ? 'الكل' : AUDIT_CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto border border-[#2E3033] rounded-xl bg-[#131314]">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-[#2E3033] text-[#9AA0A6] bg-[#18191B]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">التوقيت</th>
                      <th className="py-2.5 px-4 font-medium">الفئة</th>
                      <th className="py-2.5 px-4 font-medium">العملية</th>
                      <th className="py-2.5 px-4 font-medium">المنفّذ</th>
                      <th className="py-2.5 px-4 font-medium">التفاصيل</th>
                      <th className="py-2.5 px-4 font-medium">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2E3033]">
                    {filteredLogs.slice(0, 80).map((log) => (
                      <tr key={log.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[#9AA0A6] whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleTimeString('ar-EG')}
                        </td>
                        <td className="py-2.5 px-4 text-[#C4C7C5] whitespace-nowrap">
                          {AUDIT_CATEGORY_LABELS[log.category]}
                        </td>
                        <td className="py-2.5 px-4 text-white whitespace-nowrap">{log.action}</td>
                        <td className="py-2.5 px-4 text-[#9AA0A6] whitespace-nowrap">{log.actor}</td>
                        <td className="py-2.5 px-4 text-[#9AA0A6]">{log.details}</td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={
                              log.status === 'ok'
                                ? 'text-[#81C995]'
                                : log.status === 'warning'
                                  ? 'text-[#FDD663]'
                                  : 'text-[#F28B82]'
                            }
                          >
                            {log.status === 'ok' ? 'نجاح' : log.status === 'warning' ? 'تنبيه' : 'خطأ'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            )}
          </div>
          ) : (
            <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-6 text-center text-xs text-[#9AA0A6]">
              جاري تحميل أدوات لوحة التحكم...
            </div>
          )
        )}
      </div>
    </div>
  );
}
