import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Cpu,
  Database,
  GitBranch,
  GitCompareArrows,
  KeyRound,
  LogOut,
  Menu,
  MessageSquareCode,
  PanelRightClose,
  PanelRightOpen,
  PlaySquare,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AdminLoginGate } from './components/AdminLoginGate';
import { AdminPanel } from './components/AdminPanel';
import { ChatWorkspace } from './components/ChatWorkspace';
import { EscalationModal } from './components/EscalationModal';
import { GitHubPanel } from './components/GitHubPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RouterPanel } from './components/RouterPanel';
import { SandboxPanel } from './components/SandboxPanel';
import { ToolsAndLedgerPanel } from './components/ToolsAndLedgerPanel';
import { VaultPanel } from './components/VaultPanel';
import { apiRequest, getSessionToken, setSessionToken } from './lib/api';
import { showDeviceNotification } from './lib/notifications';
import type {
  AuditLogEntry,
  AuthStatus,
  ChatMessage,
  CloudAssetEntry,
  EscalationPack,
  GameRound,
  GitHubRepoSummary,
  LedgerAccount,
  LedgerTransaction,
  ModelDefinition,
  ProjectSettings,
  ProviderId,
  RealtimeEvent,
  RoutingPriorityConfig,
  SandboxApp,
  SecretStatus,
  StagedFileChange,
  WorkspaceBootstrapPayload,
  WorkspaceTab,
} from './types';

interface NavItem {
  id: WorkspaceTab;
  label: string;
  shortcut: string;
  icon: typeof MessageSquareCode;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'البناء والمحادثة',
    items: [
      { id: 'chat', label: 'المحادثة والوكيل', shortcut: '1', icon: MessageSquareCode },
      { id: 'sandbox', label: 'المعاينة المعزولة', shortcut: '2', icon: PlaySquare },
    ],
  },
  {
    title: 'المشروع والكود',
    items: [
      { id: 'github', label: 'ملفات GitHub', shortcut: '3', icon: GitCompareArrows },
      { id: 'tools', label: 'الأدوات والرصيد', shortcut: '4', icon: Database },
    ],
  },
  {
    title: 'النظام والنماذج',
    items: [
      { id: 'router', label: 'راوتر النماذج', shortcut: '5', icon: Cpu },
      { id: 'vault', label: 'الخزنة والإعدادات', shortcut: '6', icon: KeyRound },
      { id: 'admin', label: 'لوحة التحكم', shortcut: '7', icon: ShieldCheck },
    ],
  },
];

const TAB_TITLES: Record<WorkspaceTab, string> = {
  chat: 'المحادثة والوكيل',
  sandbox: 'المعاينة المعزولة',
  github: 'ملفات GitHub والفروقات',
  tools: 'الأدوات والرصيد الذري',
  router: 'راوتر النماذج',
  vault: 'الخزنة والإعدادات',
  admin: 'لوحة التحكم المستقلة (Admin Panel)',
};

const ALL_NAV_IDS: WorkspaceTab[] = ['chat', 'sandbox', 'github', 'tools', 'router', 'vault', 'admin'];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showRunSettings, setShowRunSettings] = useState(true);

  const [projectSettings, setProjectSettings] = useState<ProjectSettings | null>(null);
  const [priorities, setPriorities] = useState<RoutingPriorityConfig>({ fast: [], coding: [], review: [] });
  const [models, setModels] = useState<ModelDefinition[]>([]);
  const [secrets, setSecrets] = useState<SecretStatus[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [stagedChanges, setStagedChanges] = useState<StagedFileChange[]>([]);
  const [sandboxApps, setSandboxApps] = useState<SandboxApp[]>([]);
  const [rounds, setRounds] = useState<GameRound[]>([]);
  const [assets, setAssets] = useState<CloudAssetEntry[]>([]);
  const [, setProviderEnabled] = useState<Record<ProviderId, boolean> | null>(null);
  const [connectedClients, setConnectedClients] = useState(1);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [escalationPack, setEscalationPack] = useState<EscalationPack | null>(null);

  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [branches, setBranches] = useState<string[]>(['main']);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);

  const [showNewRepoModal, setShowNewRepoModal] = useState(false);
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDesc, setNewRepoDesc] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [creatingRepo, setCreatingRepo] = useState(false);
  const [newRepoError, setNewRepoError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  // Smooth keyboard navigation (Alt+1..6 or Ctrl+1..6)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.altKey || (e.ctrlKey && e.shiftKey))) return;
      const num = Number(e.key);
      if (num >= 1 && num <= ALL_NAV_IDS.length) {
        e.preventDefault();
        setActiveTab(ALL_NAV_IDS[num - 1]);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const checkAuth = useCallback(async () => {
    const res = await apiRequest<AuthStatus>('/api/auth/status');
    if (res.ok) {
      setAuthStatus(res.data);
    } else {
      setAuthStatus({
        authenticated: false,
        requiresSetup: false,
        envPasscodeActive: false,
        adminLabel: 'أدمن النظام',
      });
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loadRepos = useCallback(async () => {
    setLoadingRepos(true);
    setRepoError(null);
    const res = await apiRequest<{
      ok: boolean;
      repos: GitHubRepoSummary[];
      error?: string;
    }>('/api/github/repos');
    setLoadingRepos(false);
    if (!res.ok) {
      setRepoError(res.error ?? res.data.error ?? 'تعذر جلب المستودعات');
      return;
    }
    setRepos(res.data.repos ?? []);
  }, []);

  const loadBranches = useCallback(async (repoFullName: string) => {
    const res = await apiRequest<{ ok: boolean; branches: string[] }>(
      `/api/github/branches?repo=${encodeURIComponent(repoFullName)}`
    );
    if (res.ok && Array.isArray(res.data.branches) && res.data.branches.length > 0) {
      setBranches(res.data.branches);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    const res = await apiRequest<WorkspaceBootstrapPayload>('/api/workspace/bootstrap');
    if (res.status === 401) {
      setSessionToken(null);
      setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
      return;
    }
    if (!res.ok) return;
    setProjectSettings(res.data.projectSettings);
    setPriorities(res.data.priorities);
    setModels(res.data.models);
    setSecrets(res.data.secrets);
    setAccounts(res.data.accounts);
    setTransactions(res.data.transactions);
    setAuditLogs(res.data.auditLogs);
    setStagedChanges(res.data.stagedChanges);
    setSandboxApps(res.data.sandboxApps);
    setRounds(res.data.rounds ?? []);
    setAssets(res.data.assets ?? []);
    setProviderEnabled(res.data.providerEnabled ?? null);
    setConnectedClients(res.data.connectedClients || 1);
    loadRepos();
    loadBranches(res.data.projectSettings.repoFullName);
  }, [loadRepos, loadBranches]);

  useEffect(() => {
    if (!authStatus?.authenticated) return;
    loadWorkspace();
  }, [authStatus?.authenticated, loadWorkspace]);

  // Authenticated WebSocket for real-time atomic state sync across connected instances
  useEffect(() => {
    if (!authStatus?.authenticated) return;
    const token = getSessionToken();
    if (!token) return;

    let closedByEffect = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (closedByEffect) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (evt) => {
        try {
          const event = JSON.parse(String(evt.data)) as RealtimeEvent;
          if (event.type === 'presence') {
            setConnectedClients(event.connectedClients);
          } else if (event.type === 'ledger:updated') {
            setAccounts(event.accounts);
            setTransactions((prev) =>
              prev.some((t) => t.id === event.transaction.id)
                ? prev
                : [event.transaction, ...prev]
            );
            showDeviceNotification(
              event.transaction.type === 'debit' ? 'خصم رصيد في نواة ستوديو' : 'إيداع رصيد في نواة ستوديو',
              `${event.transaction.ownerName}: ${event.transaction.type === 'debit' ? '-' : '+'}${event.transaction.amount} (الجديد: ${event.transaction.balanceAfter})`,
              `tx-${event.transaction.id}`
            ).catch(() => undefined);
          } else if (event.type === 'audit:created') {
            setAuditLogs((prev) =>
              prev.some((l) => l.id === event.entry.id)
                ? prev
                : [event.entry, ...prev].slice(0, 250)
            );
            if (event.entry.status === 'warning' || event.entry.status === 'error') {
              showDeviceNotification(
                event.entry.action,
                event.entry.details,
                `audit-${event.entry.id}`
              ).catch(() => undefined);
            }
          } else if (event.type === 'staged:updated') {
            setStagedChanges(event.stagedChanges);
          } else if (event.type === 'sandbox:updated') {
            setSandboxApps(event.sandboxApps);
          } else if (event.type === 'settings:updated') {
            setProjectSettings(event.projectSettings);
          } else if (event.type === 'rounds:updated') {
            setRounds(event.rounds);
            if (event.accounts) setAccounts(event.accounts);
          } else if (event.type === 'providers:updated') {
            setProviderEnabled(event.providerEnabled);
          } else if (event.type === 'assets:updated') {
            setAssets(event.assets);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!closedByEffect) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    connect();
    return () => {
      closedByEffect = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [authStatus?.authenticated]);

  async function handleUpdateSettings(patch: Partial<ProjectSettings>) {
    setProjectSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    const res = await apiRequest<{ projectSettings: ProjectSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    if (res.ok && res.data.projectSettings) {
      setProjectSettings(res.data.projectSettings);
      if (patch.repoFullName) {
        loadBranches(patch.repoFullName);
      }
    }
  }

  async function handleCreateRepo(e: FormEvent) {
    e.preventDefault();
    setCreatingRepo(true);
    setNewRepoError(null);
    const res = await apiRequest<{ ok: boolean; repo?: GitHubRepoSummary; error?: string }>(
      '/api/github/repos',
      {
        method: 'POST',
        body: JSON.stringify({
          name: newRepoName,
          description: newRepoDesc,
          isPrivate: newRepoPrivate,
        }),
      }
    );
    setCreatingRepo(false);
    if (!res.ok || !res.data.repo) {
      setNewRepoError(res.error ?? res.data.error ?? 'تعذر إنشاء المستودع.');
      return;
    }
    const created = res.data.repo;
    setRepos((prev) => [created, ...prev]);
    await handleUpdateSettings({ repoFullName: created.fullName, branch: created.defaultBranch });
    setNewRepoName('');
    setNewRepoDesc('');
    setShowNewRepoModal(false);
  }

  async function handleLogout() {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setSessionToken(null);
    wsRef.current?.close();
    setProjectSettings(null);
    setMessages([]);
    checkAuth();
  }

  function handleSelectTab(tab: WorkspaceTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  function handleNewSession() {
    setMessages([]);
    setActiveTab('chat');
    setMobileMenuOpen(false);
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#131314] text-[#9AA0A6] flex items-center justify-center text-sm">
        جاري التحقق من الجلسة...
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <AdminLoginGate
        authStatus={authStatus}
        onAuthenticated={(label) =>
          setAuthStatus({
            authenticated: true,
            requiresSetup: false,
            envPasscodeActive: authStatus.envPasscodeActive,
            adminLabel: label,
          })
        }
      />
    );
  }

  if (!projectSettings) {
    return (
      <div className="min-h-screen bg-[#131314] text-[#9AA0A6] flex items-center justify-center text-sm">
        جاري تحميل بيئة نواة ستوديو...
      </div>
    );
  }

  const repoOptions = repos.some((r) => r.fullName === projectSettings.repoFullName)
    ? repos
    : [
        {
          id: 0,
          fullName: projectSettings.repoFullName,
          name: projectSettings.repoFullName.split('/')[1] ?? projectSettings.repoFullName,
          owner: projectSettings.repoFullName.split('/')[0] ?? '',
          private: false,
          defaultBranch: projectSettings.branch,
          description: null,
          updatedAt: '',
          htmlUrl: '',
        },
        ...repos,
      ];

  const branchOptions = branches.includes(projectSettings.branch)
    ? branches
    : [projectSettings.branch, ...branches];

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex flex-col h-full justify-between p-2.5">
      <div className="space-y-4">
        {/* Prominent AI Studio-style "New Prompt / Session" action */}
        <button
          type="button"
          onClick={handleNewSession}
          title="جلسة جديدة"
          className={`w-full h-10 rounded-full bg-[#1B2A41] hover:bg-[#223552] text-[#A8C7FA] text-xs font-medium flex items-center transition-colors cursor-pointer ${
            collapsed ? 'justify-center px-0' : 'justify-start px-4 gap-2.5'
          }`}
        >
          <Plus className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="whitespace-nowrap">جلسة جديدة</span>}
        </button>

        {/* Grouped Navigation */}
        <nav className="space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-0.5">
              {!collapsed && (
                <div className="px-3 pb-1 text-[11px] font-medium text-[#8E918F]">
                  {group.title}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const badgeCount = item.id === 'github' ? stagedChanges.length : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    title={`${item.label} (Alt+${item.shortcut})`}
                    className={`w-full h-9 rounded-full flex items-center text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                      collapsed ? 'justify-center px-0' : 'justify-between px-3.5'
                    } ${
                      isActive
                        ? 'bg-[#283044] text-[#D3E3FD] font-medium'
                        : 'text-[#C4C7C5] hover:bg-[#282A2C] hover:text-white'
                    }`}
                  >
                    <span className={`flex items-center ${collapsed ? '' : 'gap-3 min-w-0'}`}>
                      <Icon className="w-[18px] h-[18px] shrink-0" />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && (
                      <span className="text-[11px] font-mono tabular-nums text-[#8E918F] shrink-0">
                        {badgeCount > 0 ? badgeCount : ''}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Quiet Footer */}
      {!collapsed && (
        <div className="pt-3 mt-3 border-t border-[#2E3033] px-3 space-y-1.5 text-[11px] text-[#8E918F]">
          <div className="flex items-center justify-between">
            <span>الجلسات المتصلة</span>
            <span className="font-mono text-[#81C995] tabular-nums">{connectedClients}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>عتبة الثقة</span>
            <span className="font-mono text-[#E3E3E3] tabular-nums">
              {projectSettings.confidenceThreshold}%
            </span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="h-screen w-full flex flex-col bg-[#131314] text-[#E3E3E3] overflow-hidden">
      {/* Google AI Studio-inspired Clean Top Bar */}
      <header className="h-14 shrink-0 px-3 sm:px-4 bg-[#131314] flex items-center justify-between gap-4">
        {/* Right Zone (Start in RTL): Toggle + Brand + Breadcrumb */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="فتح القائمة"
            className="lg:hidden h-9 w-9 flex items-center justify-center rounded-full text-[#C4C7C5] hover:bg-[#282A2C] cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
            title={sidebarCollapsed ? 'توسيع القائمة' : 'طي القائمة'}
            className="hidden lg:flex h-9 w-9 items-center justify-center rounded-full text-[#C4C7C5] hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelRightOpen className="w-[18px] h-[18px]" />
            ) : (
              <PanelRightClose className="w-[18px] h-[18px]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('chat')}
            className="text-[17px] font-semibold tracking-tight text-[#E3E3E3] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            نواة ستوديو
          </button>

          <span aria-hidden="true" className="hidden sm:inline text-[#5F6368]">/</span>
          <span className="hidden sm:inline text-sm text-[#9AA0A6] truncate">
            {TAB_TITLES[activeTab]}
          </span>
        </div>

        {/* Center Zone: Effortless GitHub Repo / Branch Controls */}
        <div className="hidden md:flex items-center gap-2 min-w-0">
          <div className="flex items-center bg-[#1E1F20] border border-[#2E3033] rounded-full px-1 h-9">
            <select
              aria-label="اختيار مستودع GitHub"
              dir="ltr"
              value={projectSettings.repoFullName}
              onChange={(e) => handleUpdateSettings({ repoFullName: e.target.value })}
              className="h-7 max-w-[200px] px-2.5 bg-transparent text-xs font-mono text-[#E3E3E3] focus:outline-none cursor-pointer"
            >
              {repoOptions.map((r) => (
                <option key={r.fullName} value={r.fullName} className="bg-[#1E1F20]">
                  {r.fullName}
                </option>
              ))}
            </select>

            <span aria-hidden="true" className="h-4 w-px bg-[#2E3033]" />

            <div className="flex items-center gap-1 px-2">
              <GitBranch className="w-3.5 h-3.5 text-[#9AA0A6] shrink-0" />
              <select
                aria-label="اختيار الفرع"
                dir="ltr"
                value={projectSettings.branch}
                onChange={(e) => handleUpdateSettings({ branch: e.target.value })}
                className="bg-transparent text-xs font-mono text-[#E3E3E3] focus:outline-none cursor-pointer max-w-[110px]"
              >
                {branchOptions.map((b) => (
                  <option key={b} value={b} className="bg-[#1E1F20]">
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={loadRepos}
              title="تحديث مستودعات GitHub"
              className="h-7 w-7 flex items-center justify-center rounded-full text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingRepos ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowNewRepoModal(true)}
            title="إنشاء مستودع جديد"
            className="h-9 px-3 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-[#2E3033] text-xs text-[#E3E3E3] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#A8C7FA]" />
            <span>مستودع جديد</span>
          </button>

          {repoError && (
            <span className="hidden xl:inline text-[11px] text-[#FDD663] truncate max-w-[150px]" title={repoError}>
              يتطلب GITHUB_PAT
            </span>
          )}
        </div>

        {/* Left Zone (End in RTL): PWA Install + Run Settings Toggle + Logout */}
        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton />

          {activeTab === 'chat' && (
            <button
              type="button"
              onClick={() => setShowRunSettings((v) => !v)}
              title="إعدادات التشغيل والنموذج"
              className={`h-9 px-3 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                showRunSettings
                  ? 'bg-[#1B2A41] text-[#A8C7FA]'
                  : 'text-[#C4C7C5] hover:bg-[#282A2C]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">إعدادات التشغيل</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title="تسجيل خروج الأدمن"
            className="h-9 w-9 flex items-center justify-center rounded-full text-[#C4C7C5] hover:text-white hover:bg-[#282A2C] transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-[18px] h-[18px]" />
          </button>
        </div>
      </header>

      {/* Main Studio Body: Collapsible Sidebar + Floating Rounded Stage */}
      <div className="flex-1 flex min-h-0 px-2 pb-2 gap-2">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden lg:flex flex-col shrink-0 transition-[width] duration-200 ease-out overflow-hidden ${
            sidebarCollapsed ? 'w-[60px]' : 'w-[228px]'
          }`}
        >
          {renderSidebarContent(sidebarCollapsed)}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative z-10 w-[260px] h-full bg-[#131314] border-l border-[#2E3033] flex flex-col">
              <div className="h-14 px-4 flex items-center justify-between border-b border-[#2E3033]">
                <span className="text-base font-semibold text-white">نواة ستوديو</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="إغلاق القائمة"
                  className="p-2 rounded-full text-[#C4C7C5] hover:bg-[#282A2C] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">{renderSidebarContent(false)}</div>
            </aside>
          </div>
        )}

        {/* Floating Rounded Main Stage (Signature Google AI Studio Look) */}
        <main className="flex-1 min-w-0 min-h-0 rounded-2xl bg-[#1E1F20] border border-[#2E3033] overflow-hidden">
          {activeTab === 'chat' && (
            <ChatWorkspace
              messages={messages}
              setMessages={setMessages}
              settings={projectSettings}
              models={models}
              showRunSettings={showRunSettings}
              onCloseRunSettings={() => setShowRunSettings(false)}
              onUpdateSettings={handleUpdateSettings}
              onOpenEscalation={(pack) => setEscalationPack(pack)}
              onToolSideEffects={(payload) => {
                if (payload.accounts) setAccounts(payload.accounts);
                if (payload.stagedChanges) setStagedChanges(payload.stagedChanges);
                if (payload.sandboxApps) setSandboxApps(payload.sandboxApps);
              }}
              onSwitchToTab={(tab) => handleSelectTab(tab)}
            />
          )}

          {activeTab === 'github' && (
            <GitHubPanel
              settings={projectSettings}
              stagedChanges={stagedChanges}
              onStagedUpdated={setStagedChanges}
              onOpenEscalation={(pack) => setEscalationPack(pack)}
            />
          )}

          {activeTab === 'router' && (
            <RouterPanel
              models={models}
              secrets={secrets}
              priorities={priorities}
              settings={projectSettings}
              onPrioritiesUpdated={setPriorities}
              onUpdateSettings={handleUpdateSettings}
            />
          )}

          {activeTab === 'tools' && (
            <ToolsAndLedgerPanel
              accounts={accounts}
              transactions={transactions}
              auditLogs={auditLogs}
              connectedClients={connectedClients}
              onLedgerUpdated={(nextAccounts, tx) => {
                setAccounts(nextAccounts);
                if (tx) {
                  setTransactions((prev) => (prev.some((t) => t.id === tx.id) ? prev : [tx, ...prev]));
                }
              }}
            />
          )}

          {activeTab === 'sandbox' && (
            <SandboxPanel sandboxApps={sandboxApps} onSandboxUpdated={setSandboxApps} />
          )}

          {activeTab === 'vault' && (
            <VaultPanel
              secrets={secrets}
              settings={projectSettings}
              onSecretsUpdated={setSecrets}
              onUpdateSettings={handleUpdateSettings}
            />
          )}

          {activeTab === 'admin' && (
            <AdminPanel
              accounts={accounts}
              transactions={transactions}
              auditLogs={auditLogs}
              rounds={rounds}
              assets={assets}
              connectedClients={connectedClients}
              onLedgerUpdated={(nextAccounts, tx) => {
                setAccounts(nextAccounts);
                if (tx) {
                  setTransactions((prev) => (prev.some((t) => t.id === tx.id) ? prev : [tx, ...prev]));
                }
              }}
              onRoundsUpdated={(nextRounds, nextAccounts) => {
                setRounds(nextRounds);
                if (nextAccounts) setAccounts(nextAccounts);
              }}
              onAssetsUpdated={setAssets}
              onProvidersUpdated={setProviderEnabled}
            />
          )}
        </main>
      </div>

      {/* Create GitHub Repo Modal */}
      {showNewRepoModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateRepo}
            className="w-full max-w-md bg-[#1E1F20] border border-[#3C4043] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">إنشاء مستودع GitHub جديد</h2>
              <button
                type="button"
                onClick={() => setShowNewRepoModal(false)}
                className="p-1.5 rounded-full text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label htmlFor="repo-name" className="block text-xs text-[#C4C7C5] mb-1.5">
                اسم المستودع (بالإنجليزية)
              </label>
              <input
                id="repo-name"
                dir="ltr"
                required
                value={newRepoName}
                onChange={(e) => setNewRepoName(e.target.value)}
                placeholder="my-ai-project"
                className="w-full h-10 px-3.5 rounded-xl bg-[#131314] border border-[#3C4043] text-xs font-mono text-white focus:outline-none focus:border-[#8AB4F8]"
              />
            </div>

            <div>
              <label htmlFor="repo-desc" className="block text-xs text-[#C4C7C5] mb-1.5">
                الوصف (اختياري)
              </label>
              <input
                id="repo-desc"
                value={newRepoDesc}
                onChange={(e) => setNewRepoDesc(e.target.value)}
                placeholder="مشروع مُدار عبر نواة ستوديو"
                className="w-full h-10 px-3.5 rounded-xl bg-[#131314] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-[#C4C7C5] cursor-pointer">
              <input
                type="checkbox"
                checked={newRepoPrivate}
                onChange={(e) => setNewRepoPrivate(e.target.checked)}
                className="accent-[#8AB4F8]"
              />
              <span>مستودع خاص (Private)</span>
            </label>

            {newRepoError && (
              <div className="text-xs text-[#F28B82] bg-[#F28B82]/10 border border-[#F28B82]/30 rounded-xl p-3">
                {newRepoError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewRepoModal(false)}
                className="px-4 py-2 text-xs text-[#C4C7C5] hover:bg-[#282A2C] rounded-full cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={creatingRepo}
                className="px-5 py-2 text-xs font-medium bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-50 text-[#062E6F] rounded-full cursor-pointer"
              >
                {creatingRepo ? 'جاري الإنشاء...' : 'إنشاء المستودع'}
              </button>
            </div>
          </form>
        </div>
      )}

      {escalationPack && (
        <EscalationModal pack={escalationPack} onClose={() => setEscalationPack(null)} />
      )}
    </div>
  );
}
