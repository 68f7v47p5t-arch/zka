import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  Ban,
  Download,
  Eye,
  EyeOff,
  Gift,
  Megaphone,
  Save,
  Settings2,
  Shield,
  ShieldCheck,
  ShieldOff,
  Snowflake,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { apiRequest } from '../lib/api';
import {
  createCloudAnnouncement,
  deleteCloudAnnouncement,
  exportRowsToCsv,
  grantBulkBonusToPlayers,
  grantSubAdmin,
  revokeSubAdmin,
  saveCloudGameConfig,
  toggleCloudAnnouncement,
  updateCloudPlayerModeration,
  updateCloudPlayerProfile,
  type CloudAdminMarker,
  type CloudAnnouncement,
  type CloudAuditLog,
  type CloudGameConfig,
  type CloudPlayer,
  type CloudTransaction,
  type PlayerStatus,
  type PlayerTier,
} from '../lib/cloudLedger';
import { showDeviceNotification } from '../lib/notifications';

interface GameAdminPrivilegesProps {
  actorLabel: string;
  currentUid: string;
  isOwnerAdmin: boolean;
  players: CloudPlayer[];
  selectedPlayer: CloudPlayer | null;
  transactions: CloudTransaction[];
  auditLogs: CloudAuditLog[];
}

type PrivilegeTab = 'moderation' | 'config' | 'broadcast' | 'admins';

const STATUS_LABELS: Record<PlayerStatus, string> = {
  active: 'نشط',
  frozen: 'مجمّد',
  banned: 'محظور',
};

const TIER_LABELS: Record<PlayerTier, string> = {
  standard: 'عادي',
  vip: 'VIP',
  moderator: 'مشرف لعبة',
};

const DEFAULT_CONFIG: Omit<CloudGameConfig, 'updatedBy' | 'updatedAt'> = {
  maintenanceMode: false,
  maintenanceMessage: 'اللعبة قيد الصيانة السريعة، سنعود خلال دقائق.',
  registrationOpen: true,
  minBet: 10,
  maxBet: 10000,
  winMultiplier: 2,
  dailyBonus: 100,
};

function notifyEverywhere(title: string, body: string, severity: 'info' | 'warning' | 'error' = 'info') {
  showDeviceNotification(title, body, `priv-${Date.now()}`).catch(() => undefined);
  apiRequest('/api/notifications/dispatch', {
    method: 'POST',
    body: JSON.stringify({ title, body, severity }),
  }).catch(() => undefined);
}

export function GameAdminPrivileges({
  actorLabel,
  currentUid,
  isOwnerAdmin,
  players,
  selectedPlayer,
  transactions,
  auditLogs,
}: GameAdminPrivilegesProps) {
  const [tab, setTab] = useState<PrivilegeTab>('moderation');

  // Moderation & Profile form
  const [modReason, setModReason] = useState('');
  const [modBusy, setModBusy] = useState(false);
  const [editName, setEditName] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editTier, setEditTier] = useState<PlayerTier>('standard');
  const [editLevel, setEditLevel] = useState('1');
  const [profileBusy, setProfileBusy] = useState(false);
  const [modNotice, setModNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Bulk Bonus
  const [bulkAmount, setBulkAmount] = useState('50');
  const [bulkReason, setBulkReason] = useState('مكافأة فعالية من الإدارة');
  const [bulkBusy, setBulkBusy] = useState(false);

  // Live Game Config
  const [config, setConfig] = useState<Omit<CloudGameConfig, 'updatedBy' | 'updatedAt'>>(DEFAULT_CONFIG);
  const [configLoadedFromDb, setConfigLoadedFromDb] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Live Broadcast Announcements
  const [announcements, setAnnouncements] = useState<CloudAnnouncement[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annSeverity, setAnnSeverity] = useState<CloudAnnouncement['severity']>('info');
  const [annBusy, setAnnBusy] = useState(false);
  const [annNotice, setAnnNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Sub-Admins RBAC
  const [subAdmins, setSubAdmins] = useState<CloudAdminMarker[]>([]);
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminLabel, setNewAdminLabel] = useState('');
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminNotice, setAdminNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Sync profile inputs when selected player changes
  useEffect(() => {
    if (!selectedPlayer) return;
    setEditName(selectedPlayer.ownerName);
    setEditRegion(selectedPlayer.region || 'Global');
    setEditTier(selectedPlayer.tier ?? 'standard');
    setEditLevel(String(selectedPlayer.level ?? 1));
    setModReason(selectedPlayer.banReason ?? '');
  }, [selectedPlayer?.playerId]);

  // Live Firestore subscriptions for game_config, announcements, and admins
  useEffect(() => {
    const unsubConfig = onSnapshot(
      doc(db, 'game_config', 'global'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as CloudGameConfig;
          setConfig({
            maintenanceMode: Boolean(data.maintenanceMode),
            maintenanceMessage: data.maintenanceMessage ?? '',
            registrationOpen: Boolean(data.registrationOpen),
            minBet: Number(data.minBet ?? 10),
            maxBet: Number(data.maxBet ?? 10000),
            winMultiplier: Number(data.winMultiplier ?? 2),
            dailyBonus: Number(data.dailyBonus ?? 100),
          });
          setConfigLoadedFromDb(true);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'game_config/global')
    );

    const unsubAnn = onSnapshot(
      query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(25)),
      (snap) => {
        setAnnouncements(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CloudAnnouncement, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'announcements')
    );

    const unsubAdmins = onSnapshot(
      query(collection(db, 'admins'), limit(30)),
      (snap) => {
        setSubAdmins(snap.docs.map((d) => d.data() as CloudAdminMarker));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'admins')
    );

    return () => {
      unsubConfig();
      unsubAnn();
      unsubAdmins();
    };
  }, []);

  async function handleModeration(nextStatus: PlayerStatus) {
    if (!selectedPlayer) return;
    if (nextStatus !== 'active' && !modReason.trim()) {
      setModNotice({ ok: false, text: 'يرجى كتابة سبب الحظر أو التجميد للتوثيق في السجل.' });
      return;
    }
    setModBusy(true);
    setModNotice(null);
    try {
      await updateCloudPlayerModeration({
        playerId: selectedPlayer.playerId,
        status: nextStatus,
        banReason: modReason,
        actor: actorLabel,
      });
      const msg = `تم تغيير حالة ${selectedPlayer.ownerName} إلى: ${STATUS_LABELS[nextStatus]}`;
      setModNotice({ ok: true, text: msg });
      notifyEverywhere(`رقابة لاعب: ${STATUS_LABELS[nextStatus]}`, `${msg}${modReason ? ` · ${modReason}` : ''}`, nextStatus === 'banned' ? 'warning' : 'info');
    } catch (err) {
      setModNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل تحديث حالة اللاعب.' });
    } finally {
      setModBusy(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!selectedPlayer) return;
    setProfileBusy(true);
    setModNotice(null);
    try {
      await updateCloudPlayerProfile({
        playerId: selectedPlayer.playerId,
        ownerName: editName,
        region: editRegion,
        tier: editTier,
        level: Number(editLevel),
        actor: actorLabel,
      });
      setModNotice({
        ok: true,
        text: `تم تحديث ملف ${editName} (الرتبة: ${TIER_LABELS[editTier]} · المستوى: ${editLevel}).`,
      });
    } catch (err) {
      setModNotice({ ok: false, text: err instanceof Error ? err.message : 'تعذر حفظ بيانات اللاعب.' });
    } finally {
      setProfileBusy(false);
    }
  }

  async function handleBulkBonus(e: FormEvent) {
    e.preventDefault();
    const activeIds = players.filter((p) => (p.status ?? 'active') === 'active').map((p) => p.playerId);
    if (activeIds.length === 0) {
      setModNotice({ ok: false, text: 'لا يوجد لاعبون نشطون لتوزيع المكافأة.' });
      return;
    }
    setBulkBusy(true);
    setModNotice(null);
    try {
      const res = await grantBulkBonusToPlayers({
        playerIds: activeIds,
        amount: Number(bulkAmount),
        reason: bulkReason,
        actor: actorLabel,
      });
      const msg = `تم إرسال مكافأة ${bulkAmount} نقطة لـ ${res.succeeded} لاعب نشط (فشل: ${res.failed}).`;
      setModNotice({ ok: true, text: msg });
      notifyEverywhere('مكافأة جماعية للاعبين', msg, 'info');
    } catch (err) {
      setModNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل توزيع المكافأة.' });
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    setConfigNotice(null);
    try {
      await saveCloudGameConfig({ config, actor: actorLabel });
      setConfigNotice({
        ok: true,
        text: config.maintenanceMode
          ? 'تم حفظ الإعدادات وتفعيل وضع الصيانة فوراً على جميع الأجهزة.'
          : 'تم حفظ قواعد اللعبة الحية ومزامنتها سحابياً فوراً.',
      });
      notifyEverywhere(
        config.maintenanceMode ? 'تفعيل وضع الصيانة' : 'تحديث قواعد اللعبة',
        `الرهان: ${config.minBet}-${config.maxBet} · المضاعف: x${config.winMultiplier} · المكافأة اليومية: ${config.dailyBonus}`,
        config.maintenanceMode ? 'warning' : 'info'
      );
    } catch (err) {
      setConfigNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل حفظ إعدادات اللعبة.' });
    } finally {
      setSavingConfig(false);
    }
  }

  async function handlePublishAnnouncement(e: FormEvent) {
    e.preventDefault();
    setAnnBusy(true);
    setAnnNotice(null);
    try {
      await createCloudAnnouncement({
        title: annTitle,
        body: annBody,
        severity: annSeverity,
        actor: actorLabel,
      });
      setAnnNotice({ ok: true, text: 'تم نشر الإعلان وبثّه مباشرة لجميع اللاعبين.' });
      notifyEverywhere(`إعلان جديد: ${annTitle}`, annBody, annSeverity === 'urgent' ? 'warning' : 'info');
      setAnnTitle('');
      setAnnBody('');
    } catch (err) {
      setAnnNotice({ ok: false, text: err instanceof Error ? err.message : 'تعذر نشر الإعلان.' });
    } finally {
      setAnnBusy(false);
    }
  }

  async function handleGrantAdmin(e: FormEvent) {
    e.preventDefault();
    setAdminBusy(true);
    setAdminNotice(null);
    try {
      await grantSubAdmin({ uid: newAdminUid, label: newAdminLabel, actor: actorLabel });
      setAdminNotice({ ok: true, text: `تم منح صلاحية مشرف فرعي لـ ${newAdminLabel}.` });
      notifyEverywhere('منح صلاحية مشرف فرعي', `${newAdminLabel} (${newAdminUid})`, 'warning');
      setNewAdminUid('');
      setNewAdminLabel('');
    } catch (err) {
      setAdminNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل منح الصلاحية.' });
    } finally {
      setAdminBusy(false);
    }
  }

  async function handleRevokeAdmin(marker: CloudAdminMarker) {
    setAdminBusy(true);
    setAdminNotice(null);
    try {
      await revokeSubAdmin(marker.uid, actorLabel);
      setAdminNotice({ ok: true, text: `تم سحب الصلاحية من ${marker.label}.` });
    } catch (err) {
      setAdminNotice({ ok: false, text: err instanceof Error ? err.message : 'تعذر سحب الصلاحية (متاح للمالك فقط).' });
    } finally {
      setAdminBusy(false);
    }
  }

  function handleExportTransactions() {
    exportRowsToCsv(
      `nawat-transactions-${Date.now()}.csv`,
      ['idempotencyKey', 'playerId', 'playerName', 'type', 'amount', 'balanceBefore', 'balanceAfter', 'reason', 'actor'],
      transactions.map((t) => [
        t.idempotencyKey,
        t.playerId,
        t.playerName,
        t.type,
        t.amount,
        t.balanceBefore,
        t.balanceAfter,
        t.reason,
        t.actor,
      ])
    );
  }

  function handleExportAudit() {
    exportRowsToCsv(
      `nawat-audit-${Date.now()}.csv`,
      ['category', 'action', 'actor', 'status', 'details'],
      auditLogs.map((l) => [l.category, l.action, l.actor, l.status, l.details])
    );
  }

  const tabs: Array<{ id: PrivilegeTab; label: string; icon: typeof Shield }> = [
    { id: 'moderation', label: 'الرقابة والرتب والمكافآت', icon: Shield },
    { id: 'config', label: 'الصيانة وقواعد اللعبة', icon: Settings2 },
    { id: 'broadcast', label: 'البث والإعلانات', icon: Megaphone },
    { id: 'admins', label: 'المشرفون والتقارير', icon: ShieldCheck },
  ];

  const currentStatus: PlayerStatus = selectedPlayer?.status ?? 'active';

  return (
    <div className="bg-[#131314] border border-[#2E3033] rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Section Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2E3033] pb-3">
        <div>
          <h4 className="text-sm font-semibold text-white">مركز امتيازات أدمن اللعبة الكاملة</h4>
          <p className="text-[11px] text-[#9AA0A6]">
            حظر، تجميد، رتب VIP، مكافآت جماعية، وضع الصيانة، قواعد الرهان، بث إعلانات، وإدارة المشرفين.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#1E1F20] border border-[#2E3033] rounded-xl">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`h-8 px-3 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  active ? 'bg-[#1B2A41] text-[#A8C7FA]' : 'text-[#9AA0A6] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Moderation, Rank/Profile & Bulk Bonus */}
      {tab === 'moderation' && (
        <div className="space-y-4">
          {modNotice && (
            <div
              className={`text-xs rounded-lg p-2.5 border ${
                modNotice.ok
                  ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                  : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
              }`}
            >
              {modNotice.text}
            </div>
          )}

          {!selectedPlayer ? (
            <div className="text-xs text-[#8E918F] py-6 text-center bg-[#18191B] rounded-xl border border-[#2E3033]">
              اختر لاعباً من القائمة أعلاه لتطبيق إجراءات الحظر، التجميد، أو تعديل الرتبة والمستوى.
            </div>
          ) : (
            <div className="grid lg:grid-cols-2 gap-4">
              {/* Ban / Freeze Controls */}
              <div className="bg-[#18191B] border border-[#2E3033] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    التحكم بحالة حساب {selectedPlayer.ownerName}
                  </span>
                  <span
                    className={
                      currentStatus === 'active'
                        ? 'text-[#81C995]'
                        : currentStatus === 'frozen'
                          ? 'text-[#FDD663]'
                          : 'text-[#F28B82]'
                    }
                  >
                    {STATUS_LABELS[currentStatus]}
                  </span>
                </div>

                <input
                  value={modReason}
                  onChange={(e) => setModReason(e.target.value)}
                  placeholder="سبب الحظر أو التجميد (إلزامي عند الإيقاف)"
                  className="w-full h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
                />

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={modBusy}
                    onClick={() => handleModeration('active')}
                    className="h-9 rounded-lg bg-[#1E8E3E]/25 hover:bg-[#1E8E3E]/40 text-[#81C995] text-xs font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>تفعيل</span>
                  </button>
                  <button
                    type="button"
                    disabled={modBusy}
                    onClick={() => handleModeration('frozen')}
                    className="h-9 rounded-lg bg-[#FDD663]/20 hover:bg-[#FDD663]/35 text-[#FDD663] text-xs font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Snowflake className="w-3.5 h-3.5" />
                    <span>تجميد</span>
                  </button>
                  <button
                    type="button"
                    disabled={modBusy}
                    onClick={() => handleModeration('banned')}
                    className="h-9 rounded-lg bg-[#D93025]/25 hover:bg-[#D93025]/40 text-[#F28B82] text-xs font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>حظر</span>
                  </button>
                </div>
              </div>

              {/* Edit Profile, Rank Tier & Level */}
              <form
                onSubmit={handleSaveProfile}
                className="bg-[#18191B] border border-[#2E3033] rounded-xl p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-white">تعديل الملف والرتبة والمستوى</div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="اسم اللاعب"
                    className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
                  />
                  <input
                    value={editRegion}
                    onChange={(e) => setEditRegion(e.target.value)}
                    placeholder="المنطقة / الدولة"
                    className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
                  />
                  <select
                    value={editTier}
                    onChange={(e) => setEditTier(e.target.value as PlayerTier)}
                    className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
                  >
                    <option value="standard" className="bg-[#131314]">عادي (Standard)</option>
                    <option value="vip" className="bg-[#131314]">VIP</option>
                    <option value="moderator" className="bg-[#131314]">مشرف لعبة (Moderator)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={editLevel}
                    onChange={(e) => setEditLevel(e.target.value)}
                    placeholder="المستوى (1-1000)"
                    className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={profileBusy}
                  className="w-full h-9 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] text-[#062E6F] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{profileBusy ? 'جاري الحفظ...' : 'حفظ بيانات ورتبة اللاعب'}</span>
                </button>
              </form>
            </div>
          )}

          {/* Bulk Bonus Distribution */}
          <form
            onSubmit={handleBulkBonus}
            className="bg-[#18191B] border border-[#2E3033] rounded-xl p-4 flex flex-wrap items-end gap-3"
          >
            <div className="space-y-1">
              <label className="block text-[11px] text-[#9AA0A6]">مكافأة جماعية لكل اللاعبين النشطين</label>
              <input
                type="number"
                min={1}
                max={100000}
                required
                value={bulkAmount}
                onChange={(e) => setBulkAmount(e.target.value)}
                className="h-9 w-28 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
              />
            </div>
            <div className="flex-1 min-w-[200px] space-y-1">
              <label className="block text-[11px] text-[#9AA0A6]">سبب التوزيع</label>
              <input
                required
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={bulkBusy || players.length === 0}
              className="h-9 px-4 rounded-full bg-[#282A2C] hover:bg-[#333639] border border-[#3C4043] text-xs text-[#81C995] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Gift className="w-3.5 h-3.5" />
              <span>
                {bulkBusy
                  ? 'جاري التوزيع...'
                  : `توزيع (${players.filter((p) => (p.status ?? 'active') === 'active').length} لاعب)`}
              </span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: Maintenance Mode & Live Game Config */}
      {tab === 'config' && (
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between bg-[#18191B] border border-[#2E3033] rounded-xl p-3.5 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-white">وضع الصيانة الشامل</div>
                <div className="text-[11px] text-[#9AA0A6]">يوقف اللعب مؤقتاً على جميع الهواتف فوراً</div>
              </div>
              <input
                type="checkbox"
                checked={config.maintenanceMode}
                onChange={(e) => setConfig((c) => ({ ...c, maintenanceMode: e.target.checked }))}
                className="w-4 h-4 accent-[#F28B82]"
              />
            </label>

            <label className="flex items-center justify-between bg-[#18191B] border border-[#2E3033] rounded-xl p-3.5 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-white">فتح تسجيل لاعبين جدد</div>
                <div className="text-[11px] text-[#9AA0A6]">السماح بإنشاء حسابات جديدة داخل اللعبة</div>
              </div>
              <input
                type="checkbox"
                checked={config.registrationOpen}
                onChange={(e) => setConfig((c) => ({ ...c, registrationOpen: e.target.checked }))}
                className="w-4 h-4 accent-[#81C995]"
              />
            </label>
          </div>

          <div>
            <label className="block text-[11px] text-[#C4C7C5] mb-1">رسالة وضع الصيانة للاعبين</label>
            <input
              value={config.maintenanceMessage}
              onChange={(e) => setConfig((c) => ({ ...c, maintenanceMessage: e.target.value }))}
              className="w-full h-9 px-3 rounded-lg bg-[#18191B] border border-[#3C4043] text-xs text-white"
            />
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-[#9AA0A6] mb-1">الحد الأدنى للرهان</label>
              <input
                type="number"
                min={0}
                max={1000000}
                value={config.minBet}
                onChange={(e) => setConfig((c) => ({ ...c, minBet: Number(e.target.value) }))}
                className="w-full h-9 px-3 rounded-lg bg-[#18191B] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9AA0A6] mb-1">الحد الأعلى للرهان</label>
              <input
                type="number"
                min={1}
                max={10000000}
                value={config.maxBet}
                onChange={(e) => setConfig((c) => ({ ...c, maxBet: Number(e.target.value) }))}
                className="w-full h-9 px-3 rounded-lg bg-[#18191B] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9AA0A6] mb-1">مضاعف الفوز (x)</label>
              <input
                type="number"
                step="0.1"
                min={1}
                max={100}
                value={config.winMultiplier}
                onChange={(e) => setConfig((c) => ({ ...c, winMultiplier: Number(e.target.value) }))}
                className="w-full h-9 px-3 rounded-lg bg-[#18191B] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9AA0A6] mb-1">المكافأة اليومية</label>
              <input
                type="number"
                min={0}
                max={100000}
                value={config.dailyBonus}
                onChange={(e) => setConfig((c) => ({ ...c, dailyBonus: Number(e.target.value) }))}
                className="w-full h-9 px-3 rounded-lg bg-[#18191B] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
              />
            </div>
          </div>

          {configNotice && (
            <div
              className={`text-xs rounded-lg p-2.5 border ${
                configNotice.ok
                  ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                  : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
              }`}
            >
              {configNotice.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#8E918F]">
              المسار السحابي: <code className="font-mono text-[#A8C7FA]" dir="ltr">game_config/global</code>
              {configLoadedFromDb ? ' · متزامن' : ' · لم يُحفظ بعد'}
            </span>
            <button
              type="submit"
              disabled={savingConfig}
              className="h-9 px-5 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] text-[#062E6F] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingConfig ? 'جاري النشر...' : 'حفظ ومزامنة قواعد اللعبة'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: Live Broadcast Announcements */}
      {tab === 'broadcast' && (
        <div className="space-y-4">
          <form onSubmit={handlePublishAnnouncement} className="bg-[#18191B] border border-[#2E3033] rounded-xl p-4 space-y-3">
            <div className="grid sm:grid-cols-3 gap-2.5">
              <input
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="عنوان الإعلان"
                className="sm:col-span-2 h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
              />
              <select
                value={annSeverity}
                onChange={(e) => setAnnSeverity(e.target.value as CloudAnnouncement['severity'])}
                className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
              >
                <option value="info" className="bg-[#131314]">معلومة</option>
                <option value="event" className="bg-[#131314]">فعالية / عرض</option>
                <option value="warning" className="bg-[#131314]">تحذير</option>
                <option value="urgent" className="bg-[#131314]">عاجل</option>
              </select>
            </div>
            <textarea
              required
              rows={2}
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              placeholder="اكتب الرسالة التي ستظهر مباشرة داخل اللعبة لجميع اللاعبين..."
              className="w-full p-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white resize-none"
            />
            {annNotice && (
              <div
                className={`text-xs rounded-lg p-2.5 border ${
                  annNotice.ok
                    ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                    : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                }`}
              >
                {annNotice.text}
              </div>
            )}
            <button
              type="submit"
              disabled={annBusy}
              className="h-9 px-5 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] text-[#062E6F] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>{annBusy ? 'جاري البث...' : 'بث الإعلان لجميع اللاعبين'}</span>
            </button>
          </form>

          <div className="space-y-2">
            {announcements.length === 0 ? (
              <div className="text-xs text-[#8E918F] py-5 text-center bg-[#18191B] rounded-xl border border-[#2E3033]">
                لا توجد إعلانات منشورة حالياً.
              </div>
            ) : (
              announcements.map((a) => (
                <div
                  key={a.id}
                  className="bg-[#18191B] border border-[#2E3033] rounded-xl p-3.5 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-white">{a.title}</span>
                      <span className={a.active ? 'text-[#81C995]' : 'text-[#8E918F]'}>
                        {a.active ? 'مرئي' : 'مخفي'}
                      </span>
                    </div>
                    <p className="text-xs text-[#9AA0A6] leading-relaxed">{a.body}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        toggleCloudAnnouncement({ id: a.id, active: !a.active, actor: actorLabel }).catch(
                          () => undefined
                        )
                      }
                      className="h-8 px-2.5 rounded-lg bg-[#282A2C] hover:bg-[#333639] text-[#E3E3E3] text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      {a.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{a.active ? 'إخفاء' : 'إظهار'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCloudAnnouncement(a.id, actorLabel).catch(() => undefined)}
                      className="h-8 px-2.5 rounded-lg bg-[#D93025]/20 hover:bg-[#D93025]/35 text-[#F28B82] text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Sub-Admins RBAC & CSV Exports */}
      {tab === 'admins' && (
        <div className="space-y-4">
          <form onSubmit={handleGrantAdmin} className="bg-[#18191B] border border-[#2E3033] rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-white">إضافة مشرف فرعي (صلاحيات إدارية كاملة على السحابة)</div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input
                required
                dir="ltr"
                value={newAdminUid}
                onChange={(e) => setNewAdminUid(e.target.value)}
                placeholder="Firebase Auth UID"
                className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs font-mono text-white"
              />
              <input
                required
                value={newAdminLabel}
                onChange={(e) => setNewAdminLabel(e.target.value)}
                placeholder="اسم المشرف (مثال: مراقب الفترة المسائية)"
                className="h-9 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white"
              />
            </div>
            {adminNotice && (
              <div
                className={`text-xs rounded-lg p-2.5 border ${
                  adminNotice.ok
                    ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                    : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                }`}
              >
                {adminNotice.text}
              </div>
            )}
            <button
              type="submit"
              disabled={adminBusy}
              className="h-9 px-4 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] text-[#062E6F] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{adminBusy ? 'جاري المنح...' : 'منح صلاحية مشرف'}</span>
            </button>
          </form>

          <div className="bg-[#18191B] border border-[#2E3033] rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-semibold text-white">المشرفون الفرعيون المسجّلون ({subAdmins.length})</div>
            {subAdmins.length === 0 ? (
              <p className="text-xs text-[#8E918F]">
                المالك الرئيسي فقط (<span dir="ltr" className="font-mono">ahmedhussam077@gmail.com</span>) يملك صلاحية الإدارة حالياً.
              </p>
            ) : (
              <div className="space-y-2">
                {subAdmins.map((m) => (
                  <div
                    key={m.uid}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#131314] rounded-lg px-3 py-2 border border-[#2E3033]"
                  >
                    <div>
                      <span className="text-white font-medium">{m.label}</span>
                      <span className="block font-mono text-[10px] text-[#8E918F]" dir="ltr">
                        {m.uid}
                      </span>
                    </div>
                    {isOwnerAdmin && m.uid !== currentUid && (
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => handleRevokeAdmin(m)}
                        className="h-7 px-2.5 rounded-lg bg-[#D93025]/20 hover:bg-[#D93025]/35 text-[#F28B82] text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldOff className="w-3 h-3" />
                        <span>سحب</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#18191B] border border-[#2E3033] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-white">تصدير التقارير المالية وسجل الرقابة (CSV)</div>
              <div className="text-[11px] text-[#9AA0A6]">محمي ضد حقن صيغ الجداول (Formula Injection Safe).</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportTransactions}
                className="h-9 px-3.5 rounded-full bg-[#282A2C] hover:bg-[#333639] text-xs text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#81C995]" />
                <span>تصدير الحركات ({transactions.length})</span>
              </button>
              <button
                type="button"
                onClick={handleExportAudit}
                className="h-9 px-3.5 rounded-full bg-[#282A2C] hover:bg-[#333639] text-xs text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#A8C7FA]" />
                <span>تصدير سجل المراقبة ({auditLogs.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
