import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  type Firestore,
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Link2,
  Link2Off,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  Trash2,
  Trophy,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import {
  adjustLegacyAccountBalance,
  clearLegacyConfig,
  DEFAULT_LEGACY_FIREBASE_CONFIG,
  decideLegacyPaymentRequest,
  deleteLegacyAccount,
  deleteLegacyMatch,
  deleteLegacyOtp,
  deleteLegacyReferral,
  getLegacyFirestore,
  loadSavedLegacyConfig,
  markLegacyOtpSent,
  parseLegacyFirebaseConfig,
  saveLegacyConfig,
  saveLegacyPlatformSettings,
  setLegacyAccountBanned,
  settleLegacyMatchBet,
  testLegacyConnection,
  toSafeLegacyAccount,
  updateLegacyAccountName,
  updateLegacyMatchFields,
  upsertLegacyMatch,
  type LegacyAccount,
  type LegacyFirebaseConfig,
  type LegacyMatch,
  type LegacyMatchBet,
  type LegacyOtpRequest,
  type LegacyPaymentRequest,
  type LegacyPlatformSettings,
  type LegacyReferral,
  type LegacyTransaction,
} from '../lib/legacyGameClient';
import { apiRequest } from '../lib/api';
import { showDeviceNotification } from '../lib/notifications';

type LegacyTab = 'accounts' | 'payments' | 'settings' | 'matches' | 'otp';

const DEFAULT_SETTINGS: LegacyPlatformSettings = {
  maintenanceMode: false,
  allowRegistration: true,
  announcement: '',
  minDeposit: 1000,
  minWithdraw: 5000,
  withdrawFeePct: 0,
  weeklyPlanRatePct: 10,
  referralBonusPct: 5,
  crashMaxCap: 50,
  crashRigMode: 'fair',
  disabledGames: [],
};

const MATCH_GROUP_LABELS: Record<LegacyMatch['group'], string> = {
  iraq: 'العراق',
  euro: 'أوروبا',
  ucl: 'الأبطال',
};

const LOCK_LABELS: Record<LegacyMatch['lockMode'], string> = {
  open: 'مفتوحة',
  locked: 'مقفلة',
  auto: 'تلقائي',
};

const TX_TYPE_LABELS: Record<LegacyTransaction['type'], string> = {
  deposit: 'إيداع',
  withdraw: 'سحب',
  win: 'فوز',
  loss: 'خسارة',
  bonus: 'مكافأة',
  installment_lock: 'قفل خطة',
  installment_payout: 'صرف خطة',
  admin_adjust: 'تعديل أدمن',
};

function pushAlert(title: string, body: string) {
  showDeviceNotification(title, body, `legacy-${Date.now()}`).catch(() => undefined);
  apiRequest('/api/notifications/dispatch', {
    method: 'POST',
    body: JSON.stringify({ title, body, severity: 'info' }),
  }).catch(() => undefined);
}

export function LegacyGameControlPanel() {
  const [config, setConfig] = useState<LegacyFirebaseConfig | null>(() => loadSavedLegacyConfig());
  const [configDraft, setConfigDraft] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  const [db, setDb] = useState<Firestore | null>(null);
  const [tab, setTab] = useState<LegacyTab>('accounts');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Live collections
  const [accounts, setAccounts] = useState<LegacyAccount[]>([]);
  const [payments, setPayments] = useState<LegacyPaymentRequest[]>([]);
  const [otps, setOtps] = useState<LegacyOtpRequest[]>([]);
  const [matches, setMatches] = useState<LegacyMatch[]>([]);
  const [bets, setBets] = useState<LegacyMatchBet[]>([]);
  const [referrals, setReferrals] = useState<LegacyReferral[]>([]);
  const [settingsDraft, setSettingsDraft] = useState<LegacyPlatformSettings>(DEFAULT_SETTINGS);
  const [disabledGamesText, setDisabledGamesText] = useState('');
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [playerTxs, setPlayerTxs] = useState<LegacyTransaction[]>([]);

  // Accounts tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPhone, setSelectedPhone] = useState('');
  const [txAction, setTxAction] = useState<'debit' | 'credit' | 'bonus'>('debit');
  const [txAmount, setTxAmount] = useState('1000');
  const [txNote, setTxNote] = useState('');
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);

  // Payments tab state
  const [payFilter, setPayFilter] = useState<'pending' | 'all'>('pending');
  const [payNote, setPayNote] = useState('');
  const [applyPayBalance, setApplyPayBalance] = useState(true);

  // Matches tab state
  const [newHome, setNewHome] = useState('');
  const [newAway, setNewAway] = useState('');
  const [newLeague, setNewLeague] = useState('الدوري العراقي');
  const [newGroup, setNewGroup] = useState<LegacyMatch['group']>('iraq');
  const [newOddHome, setNewOddHome] = useState('1.9');
  const [newOddDraw, setNewOddDraw] = useState('3.2');
  const [newOddAway, setNewOddAway] = useState('3.5');
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, string>>({});

  // OTP tab state
  const [revealedOtps, setRevealedOtps] = useState<Record<string, boolean>>({});

  // Connect whenever config changes
  useEffect(() => {
    if (!config) {
      setDb(null);
      setConnected(false);
      return;
    }
    let cancelled = false;
    setConnecting(true);
    setConnError(null);

    try {
      const legacyDb = getLegacyFirestore(config);
      testLegacyConnection(legacyDb)
        .then(() => {
          if (cancelled) return;
          setDb(legacyDb);
          setConnected(true);
          setConnecting(false);
        })
        .catch((err) => {
          if (cancelled) return;
          // Even if test/connection doc doesn't exist, Firestore still connects
          const msg = err instanceof Error ? err.message : '';
          if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('invalid')) {
            setConnError(`تعذر الاتصال بقاعدة اللعبة القديمة: ${msg}`);
            setDb(null);
            setConnected(false);
          } else {
            setDb(legacyDb);
            setConnected(true);
          }
          setConnecting(false);
        });
    } catch (err) {
      setConnError(err instanceof Error ? err.message : 'إعدادات Firebase غير صالحة.');
      setDb(null);
      setConnected(false);
      setConnecting(false);
    }

    return () => {
      cancelled = true;
    };
  }, [config]);

  // Attach live listeners when connected
  useEffect(() => {
    if (!db || !connected) return;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'accounts'), limit(100)),
        (snap) => {
          const rows = snap.docs
            .map((d) => toSafeLegacyAccount(d.data() as Record<string, unknown>))
            .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
          setAccounts(rows);
          setSelectedPhone((prev) =>
            prev && rows.some((r) => r.phone === prev) ? prev : rows[0]?.phone ?? ''
          );
        },
        (err) => setNotice({ ok: false, text: `تعذرت قراءة الحسابات: ${err.message}` })
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'platform_settings', 'global'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as Partial<LegacyPlatformSettings>;
            const next: LegacyPlatformSettings = {
              maintenanceMode: Boolean(d.maintenanceMode),
              allowRegistration: d.allowRegistration !== false,
              announcement: String(d.announcement ?? ''),
              minDeposit: Number(d.minDeposit ?? 1000),
              minWithdraw: Number(d.minWithdraw ?? 5000),
              withdrawFeePct: Number(d.withdrawFeePct ?? 0),
              weeklyPlanRatePct: Number(d.weeklyPlanRatePct ?? 10),
              referralBonusPct: Number(d.referralBonusPct ?? 5),
              crashMaxCap: Number(d.crashMaxCap ?? 50),
              crashRigMode:
                d.crashRigMode === 'low' || d.crashRigMode === 'high' || d.crashRigMode === 'ai'
                  ? d.crashRigMode
                  : 'fair',
              disabledGames: Array.isArray(d.disabledGames) ? d.disabledGames.map(String) : [],
              appVersion: typeof d.appVersion === 'number' ? d.appVersion : undefined,
            };
            setSettingsDraft(next);
            setDisabledGamesText(next.disabledGames.join(', '));
          }
          setSettingsLoaded(true);
        },
        (err) => setNotice({ ok: false, text: `تعذرت قراءة الإعدادات: ${err.message}` })
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'payment_requests'), limit(60)),
        (snap) => {
          const rows = snap.docs
            .map((d) => d.data() as LegacyPaymentRequest)
            .sort((a, b) => b.createdAtMs - a.createdAtMs);
          setPayments(rows);
        },
        (err) => setNotice({ ok: false, text: `تعذرت قراءة طلبات الدفع: ${err.message}` })
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'otp_requests'), limit(40)),
        (snap) => {
          const rows = snap.docs
            .map((d) => d.data() as LegacyOtpRequest)
            .sort((a, b) => b.createdAtMs - a.createdAtMs);
          setOtps(rows);
        },
        () => undefined
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'matches'), limit(60)),
        (snap) => {
          const rows = snap.docs
            .map((d) => d.data() as LegacyMatch)
            .sort((a, b) => b.kickoffAt - a.kickoffAt);
          setMatches(rows);
        },
        () => undefined
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'match_bets'), limit(60)),
        (snap) => {
          const rows = snap.docs
            .map((d) => d.data() as LegacyMatchBet)
            .sort((a, b) => b.createdAtMs - a.createdAtMs);
          setBets(rows);
        },
        () => undefined
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'referrals'), limit(60)),
        (snap) => {
          const rows = snap.docs
            .map((d) => d.data() as LegacyReferral)
            .sort((a, b) => b.createdAtMs - a.createdAtMs);
          setReferrals(rows);
        },
        () => undefined
      )
    );

    return () => {
      for (const u of unsubs) u();
    };
  }, [db, connected]);

  // Selected player transactions listener
  useEffect(() => {
    if (!db || !connected || !selectedPhone) {
      setPlayerTxs([]);
      return;
    }
    const q = query(
      collection(db, 'accounts', selectedPhone, 'transactions'),
      orderBy('createdAtMs', 'desc'),
      limit(20)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPlayerTxs(snap.docs.map((d) => d.data() as LegacyTransaction));
      },
      () => setPlayerTxs([])
    );
    return unsub;
  }, [db, connected, selectedPhone]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.phone === selectedPhone) ?? null,
    [accounts, selectedPhone]
  );

  useEffect(() => {
    if (selectedAccount) {
      setEditName(selectedAccount.name);
    }
  }, [selectedAccount?.phone]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) => a.phone.includes(q) || a.name.toLowerCase().includes(q) || a.refCode.toLowerCase().includes(q)
    );
  }, [accounts, searchQuery]);

  const visiblePayments = useMemo(
    () => (payFilter === 'pending' ? payments.filter((p) => p.status === 'pending') : payments),
    [payments, payFilter]
  );

  const pendingPaymentsCount = payments.filter((p) => p.status === 'pending').length;
  const pendingOtpsCount = otps.filter((o) => o.status === 'pending').length;
  const pendingBetsCount = bets.filter((b) => b.status === 'pending').length;

  function handleConnect(e: FormEvent) {
    e.preventDefault();
    setConnError(null);
    try {
      const parsed = parseLegacyFirebaseConfig(configDraft);
      saveLegacyConfig(parsed);
      setConfig(parsed);
      setConfigDraft('');
      setNotice({ ok: true, text: `تم ربط قاعدة اللعبة القديمة (${parsed.projectId}) بنجاح.` });
    } catch (err) {
      setConnError(err instanceof Error ? err.message : 'تعذر قراءة ملف الإعدادات.');
    }
  }

  function handleDisconnect() {
    clearLegacyConfig();
    setConfig(null);
    setDb(null);
    setConnected(false);
    setAccounts([]);
    setPayments([]);
    setOtps([]);
    setMatches([]);
    setBets([]);
    setReferrals([]);
    setNotice(null);
  }

  async function handleBalanceSubmit(e: FormEvent) {
    e.preventDefault();
    if (!db || !selectedAccount) return;
    setBusy(true);
    setNotice(null);
    try {
      const amt = Math.abs(Math.round(Number(txAmount)));
      const delta = txAction === 'debit' ? -amt : amt;
      const res = await adjustLegacyAccountBalance(db, {
        phone: selectedAccount.phone,
        delta,
        txType: txAction === 'bonus' ? 'bonus' : 'admin_adjust',
        note: txNote || (txAction === 'debit' ? 'خصم إداري مباشر' : txAction === 'bonus' ? 'مكافأة أدمن' : 'إيداع إداري مباشر'),
      });
      const label = txAction === 'debit' ? 'خصم' : txAction === 'bonus' ? 'مكافأة' : 'إيداع';
      setNotice({
        ok: true,
        text: res.duplicate
          ? 'تم تجاهل العملية المكررة.'
          : `تم تنفيذ ${label} مباشر على حساب ${selectedAccount.name} (${selectedAccount.phone}) — الرصيد الجديد: ${res.balanceAfter.toLocaleString('en-US')}.`,
      });
      pushAlert(
        `${label} مباشر (اللعبة الحية)`,
        `${selectedAccount.name} (${selectedAccount.phone}): ${delta > 0 ? '+' : ''}${delta} — الرصيد: ${res.balanceAfter}`
      );
      setTxNote('');
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل تعديل الرصيد.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleBan(acc: LegacyAccount) {
    if (!db) return;
    setBusy(true);
    setNotice(null);
    try {
      await setLegacyAccountBanned(db, acc.phone, !acc.banned);
      const nextText = !acc.banned ? 'حظر' : 'فك حظر';
      setNotice({ ok: true, text: `تم ${nextText} الحساب ${acc.name} (${acc.phone}) فوراً على جميع الأجهزة.` });
      pushAlert(`${nextText} لاعب`, `${acc.name} (${acc.phone})`);
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'تعذر تحديث حالة الحظر.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveName() {
    if (!db || !selectedAccount) return;
    setBusy(true);
    setNotice(null);
    try {
      await updateLegacyAccountName(db, selectedAccount.phone, editName);
      setNotice({ ok: true, text: `تم تحديث اسم اللاعب إلى "${editName}".` });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل تحديث الاسم.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteAccount(acc: LegacyAccount) {
    if (!db) return;
    setBusy(true);
    setNotice(null);
    try {
      await deleteLegacyAccount(db, acc.phone);
      setNotice({ ok: true, text: `تم حذف الحساب (${acc.phone}).` });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'تعذر حذف الحساب.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!db) return;
    setBusy(true);
    setNotice(null);
    try {
      const disabledGames = disabledGamesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await saveLegacyPlatformSettings(db, { ...settingsDraft, disabledGames });
      setNotice({ ok: true, text: 'تم تحديث إعدادات اللعبة الحية (platform_settings/global) فوراً لكل الهواتف!' });
      pushAlert(
        'تحديث إعدادات اللعبة الحية',
        settingsDraft.maintenanceMode ? 'تم تفعيل وضع الصيانة لجميع اللاعبين.' : 'تم حفظ القواعد والإعلان المباشر.'
      );
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل حفظ الإعدادات.' });
    } finally {
      setBusy(false);
    }
  }

  async function handlePaymentDecision(req: LegacyPaymentRequest, decision: 'approved' | 'rejected') {
    if (!db) return;
    setBusy(true);
    setNotice(null);
    try {
      await decideLegacyPaymentRequest(db, {
        req,
        decision,
        adminNote: payNote,
        applyBalanceChange: applyPayBalance,
      });
      setNotice({
        ok: true,
        text: `تم ${decision === 'approved' ? 'اعتماد' : 'رفض'} طلب ${req.kind === 'deposit' ? 'الإيداع' : 'السحب'} لـ ${req.userName}.`,
      });
      pushAlert(
        `${decision === 'approved' ? 'اعتماد' : 'رفض'} طلب ${req.kind === 'deposit' ? 'إيداع' : 'سحب'}`,
        `${req.userName} (${req.phone}) — ${req.amount.toLocaleString('en-US')}`
      );
      setPayNote('');
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'تعذر تنفيذ القرار.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateMatch(e: FormEvent) {
    e.preventDefault();
    if (!db) return;
    setBusy(true);
    setNotice(null);
    try {
      await upsertLegacyMatch(db, {
        group: newGroup,
        home: newHome,
        away: newAway,
        league: newLeague,
        score: '0-0',
        kickoffAt: Date.now() + 3600_000,
        durationMin: 90,
        lockMode: 'open',
        oddHome: Number(newOddHome),
        oddDraw: Number(newOddDraw),
        oddAway: Number(newOddAway),
        oddOver2: 1.85,
        oddUnder2: 1.85,
      });
      setNewHome('');
      setNewAway('');
      setNotice({ ok: true, text: 'تمت إضافة المباراة ونشرها مباشرة على أجهزة اللاعبين.' });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'فشلت إضافة المباراة.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSettleBet(bet: LegacyMatchBet, outcome: 'won' | 'lost' | 'refunded') {
    if (!db) return;
    setBusy(true);
    setNotice(null);
    try {
      await settleLegacyMatchBet(db, {
        bet,
        outcome,
        payout: outcome === 'won' ? bet.potentialPayout : 0,
      });
      setNotice({
        ok: true,
        text: `تمت تسوية تذكرة ${bet.userName} (${outcome === 'won' ? 'فوز' : outcome === 'refunded' ? 'استرداد' : 'خسارة'}).`,
      });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'فشلت تسوية التذكرة.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bg-[#18191B] border border-[#A8C7FA]/30 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2E3033] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link2 className={`w-5 h-5 shrink-0 ${connected ? 'text-[#81C995]' : 'text-[#A8C7FA]'}`} />
            <h3 className="text-base font-semibold text-white">
              التحكم المباشر باللعبة المُطلقة حالياً (القاعدة القديمة)
            </h3>
          </div>
          <p className="text-xs text-[#9AA0A6]">
            {connected && config
              ? `متصل تلقائياً وحياً بـ ${config.projectId} (${config.firestoreDatabaseId ?? 'default'}) — أي تعديل هنا يصل فوراً لجميع هواتف اللاعبين الحاليين بدون تحديث اللعبة.`
              : 'الصق محتوى firebase-applet-config.json من المشروع القديم للتحكم المباشر بجميع الحسابات والإعدادات فوراً.'}
          </p>
        </div>

        {config && (
          <button
            type="button"
            onClick={handleDisconnect}
            className="h-8 px-3 rounded-full bg-[#282A2C] hover:bg-[#3C2222] text-xs text-[#F28B82] flex items-center gap-1.5 cursor-pointer"
          >
            <Link2Off className="w-3.5 h-3.5" />
            <span>فصل القاعدة القديمة</span>
          </button>
        )}
      </div>

      {connError && (
        <div className="text-xs text-[#F28B82] bg-[#F28B82]/10 border border-[#F28B82]/30 rounded-xl p-3">
          {connError}
        </div>
      )}

      {notice && (
        <div
          className={`text-xs rounded-xl p-3 border ${
            notice.ok
              ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
              : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
          }`}
        >
          {notice.text}
        </div>
      )}

      {!config || !connected ? (
        <form onSubmit={handleConnect} className="space-y-3 bg-[#131314] border border-[#2E3033] rounded-xl p-4">
          <label htmlFor="legacy-fb-cfg" className="block text-xs font-medium text-white">
            بيانات الربط العامة (محتوى ملف firebase-applet-config.json من مشروع اللعبة القديم)
          </label>
          <textarea
            id="legacy-fb-cfg"
            dir="ltr"
            rows={5}
            required
            value={configDraft}
            onChange={(e) => setConfigDraft(e.target.value)}
            placeholder={'{\n  "projectId": "...",\n  "apiKey": "...",\n  "firestoreDatabaseId": "..."\n}'}
            className="w-full p-3 rounded-xl bg-[#1E1F20] border border-[#3C4043] text-[11px] font-mono text-[#E3E3E3] focus:outline-none focus:border-[#8AB4F8]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                clearLegacyConfig();
                setConnError(null);
                setConfig(DEFAULT_LEGACY_FIREBASE_CONFIG);
                setNotice({
                  ok: true,
                  text: `تمت إعادة الربط التلقائي بقاعدة اللعبة الحية (${DEFAULT_LEGACY_FIREBASE_CONFIG.projectId}).`,
                });
              }}
              className="h-9 px-4 rounded-full bg-[#282A2C] hover:bg-[#333639] border border-[#3C4043] text-[#E3E3E3] text-xs cursor-pointer"
            >
              إعادة الربط التلقائي بـ {DEFAULT_LEGACY_FIREBASE_CONFIG.projectId}
            </button>
            <button
              type="submit"
              disabled={connecting}
              className="h-9 px-5 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-50 text-[#062E6F] text-xs font-semibold cursor-pointer"
            >
              {connecting ? 'جاري الاتصال...' : 'ربط بالإعدادات أعلاه'}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          {/* Quick Live Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-3">
              <div className="text-[#8E918F]">اللاعبون</div>
              <div className="text-lg font-semibold text-white tabular-nums">{accounts.length}</div>
            </div>
            <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-3">
              <div className="text-[#8E918F]">طلبات دفع معلّقة</div>
              <div className="text-lg font-semibold text-[#FDD663] tabular-nums">{pendingPaymentsCount}</div>
            </div>
            <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-3">
              <div className="text-[#8E918F]">تذاكر معلّقة</div>
              <div className="text-lg font-semibold text-[#A8C7FA] tabular-nums">{pendingBetsCount}</div>
            </div>
            <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-3">
              <div className="text-[#8E918F]">رموز OTP معلّقة</div>
              <div className="text-lg font-semibold text-[#81C995] tabular-nums">{pendingOtpsCount}</div>
            </div>
          </div>

          {/* Sub-navigation */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#131314] rounded-xl border border-[#2E3033]">
            {(
              [
                { id: 'accounts', label: `الحسابات (${accounts.length})`, icon: Users },
                { id: 'payments', label: `طلبات الدفع (${pendingPaymentsCount})`, icon: Wallet },
                { id: 'settings', label: 'إعدادات اللعبة الحية', icon: Settings },
                { id: 'matches', label: `المباريات والتذاكر (${pendingBetsCount})`, icon: Trophy },
                { id: 'otp', label: `OTP والإحالات (${pendingOtpsCount})`, icon: CheckCircle2 },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                    tab === t.id ? 'bg-[#1B2A41] text-[#A8C7FA]' : 'text-[#9AA0A6] hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* TAB 1: ACCOUNTS */}
          {tab === 'accounts' && (
            <div className="grid lg:grid-cols-5 gap-4">
              <div className="lg:col-span-3 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#8E918F] absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="بحث برقم الهاتف أو الاسم أو كود الإحالة..."
                    className="w-full h-9 pr-9 pl-3 rounded-xl bg-[#131314] border border-[#2E3033] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
                  />
                </div>

                <div className="space-y-2 max-h-96 overflow-y-auto pl-1">
                  {filteredAccounts.length === 0 ? (
                    <div className="text-xs text-[#8E918F] text-center py-8 bg-[#131314] rounded-xl border border-[#2E3033]">
                      لا توجد حسابات مطابقة.
                    </div>
                  ) : (
                    filteredAccounts.map((a) => {
                      const active = a.phone === selectedPhone;
                      return (
                        <button
                          key={a.phone}
                          type="button"
                          onClick={() => setSelectedPhone(a.phone)}
                          className={`w-full text-right rounded-xl p-3 border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                            active
                              ? 'bg-[#1B2A41]/60 border-[#A8C7FA]/50'
                              : 'bg-[#131314] border-[#2E3033] hover:border-[#3C4043]'
                          }`}
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-medium text-white truncate">{a.name}</span>
                              {a.role === 'admin' && <span className="text-[#A8C7FA] text-[11px]">أدمن</span>}
                              {a.banned && <span className="text-[#F28B82] text-[11px]">محظور</span>}
                            </div>
                            <div className="text-[11px] font-mono text-[#8E918F]" dir="ltr">
                              {a.phone} · {a.refCode}
                            </div>
                          </div>
                          <div className="text-sm font-semibold text-white tabular-nums shrink-0">
                            {a.balance.toLocaleString('en-US')}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="lg:col-span-2 space-y-3">
                {selectedAccount ? (
                  <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-white">{selectedAccount.name}</div>
                        <div className="text-[11px] font-mono text-[#8E918F]" dir="ltr">
                          {selectedAccount.phone}
                        </div>
                      </div>
                      <div className="text-xl font-semibold text-[#81C995] tabular-nums">
                        {selectedAccount.balance.toLocaleString('en-US')}
                      </div>
                    </div>

                    <form onSubmit={handleBalanceSubmit} className="space-y-2.5 border-t border-[#2E3033] pt-3">
                      <div className="grid grid-cols-3 gap-1 p-1 bg-[#1E1F20] rounded-lg">
                        <button
                          type="button"
                          onClick={() => setTxAction('debit')}
                          className={`py-1.5 text-[11px] font-medium rounded flex items-center justify-center gap-1 cursor-pointer ${
                            txAction === 'debit' ? 'bg-[#D93025] text-white' : 'text-[#9AA0A6]'
                          }`}
                        >
                          <ArrowUpRight className="w-3 h-3" />
                          <span>خصم</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTxAction('credit')}
                          className={`py-1.5 text-[11px] font-medium rounded flex items-center justify-center gap-1 cursor-pointer ${
                            txAction === 'credit' ? 'bg-[#1E8E3E] text-white' : 'text-[#9AA0A6]'
                          }`}
                        >
                          <ArrowDownLeft className="w-3 h-3" />
                          <span>إيداع</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTxAction('bonus')}
                          className={`py-1.5 text-[11px] font-medium rounded cursor-pointer ${
                            txAction === 'bonus' ? 'bg-[#1B2A41] text-[#A8C7FA]' : 'text-[#9AA0A6]'
                          }`}
                        >
                          مكافأة
                        </button>
                      </div>
                      <input
                        type="number"
                        min={1}
                        required
                        value={txAmount}
                        onChange={(e) => setTxAmount(e.target.value)}
                        placeholder="المبلغ"
                        className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
                      />
                      <input
                        value={txNote}
                        onChange={(e) => setTxNote(e.target.value)}
                        placeholder="السبب / الملاحظة"
                        className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full h-9 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-50 text-[#062E6F] text-xs font-semibold cursor-pointer"
                      >
                        تنفيذ مباشر في حساب اللاعب
                      </button>
                    </form>

                    <div className="space-y-2 border-t border-[#2E3033] pt-3">
                      <div className="flex items-center gap-2">
                        <input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="flex-1 h-8 px-2.5 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSaveName}
                          className="h-8 px-3 rounded-lg bg-[#282A2C] hover:bg-[#333639] text-xs text-white cursor-pointer"
                        >
                          حفظ الاسم
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleBan(selectedAccount)}
                          className={`flex-1 h-8 rounded-lg text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                            selectedAccount.banned
                              ? 'bg-[#1E8E3E]/25 text-[#81C995]'
                              : 'bg-[#D93025]/25 text-[#F28B82]'
                          }`}
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>{selectedAccount.banned ? 'فك الحظر' : 'حظر اللاعب'}</span>
                        </button>
                        {selectedAccount.phone !== '1234' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeleteAccount(selectedAccount)}
                            className="h-8 px-3 rounded-lg bg-[#282A2C] hover:bg-[#3C2222] text-[#F28B82] cursor-pointer"
                            title="حذف الحساب"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {playerTxs.length > 0 && (
                      <div className="space-y-1.5 border-t border-[#2E3033] pt-3 max-h-40 overflow-y-auto text-[11px]">
                        <div className="text-[#9AA0A6] font-medium">آخر حركات اللاعب</div>
                        {playerTxs.map((t) => (
                          <div key={t.id} className="flex items-center justify-between gap-2">
                            <span className="text-[#C4C7C5] truncate">
                              {TX_TYPE_LABELS[t.type]} — {t.note}
                            </span>
                            <span
                              className={`font-mono tabular-nums shrink-0 ${
                                t.amount >= 0 ? 'text-[#81C995]' : 'text-[#F28B82]'
                              }`}
                            >
                              {t.amount >= 0 ? '+' : ''}
                              {t.amount}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-6 text-center text-xs text-[#8E918F]">
                    اختر حساب لاعب لإدارته مباشرة.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: PAYMENT REQUESTS */}
          {tab === 'payments' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#131314] rounded-lg border border-[#2E3033]">
                  <button
                    type="button"
                    onClick={() => setPayFilter('pending')}
                    className={`px-3 py-1 rounded text-xs cursor-pointer ${
                      payFilter === 'pending' ? 'bg-[#1B2A41] text-[#A8C7FA]' : 'text-[#9AA0A6]'
                    }`}
                  >
                    معلّقة ({pendingPaymentsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayFilter('all')}
                    className={`px-3 py-1 rounded text-xs cursor-pointer ${
                      payFilter === 'all' ? 'bg-[#1B2A41] text-[#A8C7FA]' : 'text-[#9AA0A6]'
                    }`}
                  >
                    الكل ({payments.length})
                  </button>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#C4C7C5] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyPayBalance}
                    onChange={(e) => setApplyPayBalance(e.target.checked)}
                    className="accent-[#A8C7FA]"
                  />
                  <span>تعديل رصيد اللاعب تلقائياً عند الموافقة/الرفض</span>
                </label>
              </div>

              <input
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="ملاحظة الأدمن المرفقة مع القرار (اختياري)"
                className="w-full h-9 px-3 rounded-xl bg-[#131314] border border-[#2E3033] text-xs text-white"
              />

              <div className="space-y-2 max-h-96 overflow-y-auto">
                {visiblePayments.length === 0 ? (
                  <div className="bg-[#131314] border border-[#2E3033] rounded-xl py-8 text-center text-xs text-[#8E918F]">
                    لا توجد طلبات دفع في هذا القسم.
                  </div>
                ) : (
                  visiblePayments.map((req) => (
                    <div
                      key={req.id}
                      className="bg-[#131314] border border-[#2E3033] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-white font-medium">{req.userName}</span>
                          <span className="font-mono text-[#8E918F]" dir="ltr">
                            {req.phone}
                          </span>
                          <span className={req.kind === 'deposit' ? 'text-[#81C995]' : 'text-[#FDD663]'}>
                            {req.kind === 'deposit' ? 'إيداع' : 'سحب'}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9AA0A6] flex flex-wrap items-center gap-3">
                          <span className="tabular-nums">المبلغ: {req.amount.toLocaleString('en-US')}</span>
                          <span className="tabular-nums">الصافي: {req.netAmount.toLocaleString('en-US')}</span>
                          {req.carrier && <span>الشركة: {req.carrier}</span>}
                          {req.destination && <span dir="ltr">الوجهة: {req.destination}</span>}
                          {req.voucher && <span dir="ltr">البطاقة: ••••{req.voucher.slice(-4)}</span>}
                        </div>
                      </div>

                      {req.status === 'pending' ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handlePaymentDecision(req, 'approved')}
                            className="h-8 px-3 rounded-lg bg-[#1E8E3E]/25 text-[#81C995] flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>موافقة</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handlePaymentDecision(req, 'rejected')}
                            className="h-8 px-3 rounded-lg bg-[#D93025]/25 text-[#F28B82] flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>رفض</span>
                          </button>
                        </div>
                      ) : (
                        <span className={req.status === 'approved' ? 'text-[#81C995]' : 'text-[#F28B82]'}>
                          {req.status === 'approved' ? 'تمت الموافقة' : 'مرفوض'}
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 3: PLATFORM SETTINGS */}
          {tab === 'settings' && (
            <form
              onSubmit={handleSaveSettings}
              className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-4"
            >
              {!settingsLoaded && (
                <div className="text-xs text-[#9AA0A6]">جاري قراءة إعدادات اللعبة الحالية...</div>
              )}

              <div className="flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsDraft.maintenanceMode}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, maintenanceMode: e.target.checked }))
                    }
                    className="accent-[#F28B82]"
                  />
                  <span>تفعيل وضع الصيانة الفوري</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsDraft.allowRegistration}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, allowRegistration: e.target.checked }))
                    }
                    className="accent-[#81C995]"
                  />
                  <span>السماح بتسجيل لاعبين جدد</span>
                </label>
              </div>

              <div>
                <label className="block text-xs text-[#C4C7C5] mb-1">
                  الإعلان العام المباشر على جميع الهواتف
                </label>
                <input
                  maxLength={240}
                  value={settingsDraft.announcement}
                  onChange={(e) => setSettingsDraft((s) => ({ ...s, announcement: e.target.value }))}
                  placeholder="رسالة تظهر لجميع اللاعبين فوراً..."
                  className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white"
                />
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">أقل إيداع</span>
                  <input
                    type="number"
                    min={100}
                    max={1000000}
                    value={settingsDraft.minDeposit}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, minDeposit: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono tabular-nums text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">أقل سحب</span>
                  <input
                    type="number"
                    min={500}
                    max={10000000}
                    value={settingsDraft.minWithdraw}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, minWithdraw: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono tabular-nums text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">عمولة السحب %</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step="0.5"
                    value={settingsDraft.withdrawFeePct}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, withdrawFeePct: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono tabular-nums text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">عائد الخطة الأسبوعية %</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={settingsDraft.weeklyPlanRatePct}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, weeklyPlanRatePct: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono tabular-nums text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">عمولة الإحالة %</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={settingsDraft.referralBonusPct}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, referralBonusPct: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono tabular-nums text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">حد Crash الأقصى</span>
                  <input
                    type="number"
                    min={2}
                    max={500}
                    value={settingsDraft.crashMaxCap}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({ ...s, crashMaxCap: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono tabular-nums text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">وضع Crash</span>
                  <select
                    value={settingsDraft.crashRigMode}
                    onChange={(e) =>
                      setSettingsDraft((s) => ({
                        ...s,
                        crashRigMode: e.target.value as LegacyPlatformSettings['crashRigMode'],
                      }))
                    }
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-white"
                  >
                    <option value="fair">عادل (fair)</option>
                    <option value="low">منخفض (low)</option>
                    <option value="high">مرتفع (high)</option>
                    <option value="ai">ذكي (ai)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#9AA0A6]">ألعاب معطّلة (مفصولة بفاصلة)</span>
                  <input
                    dir="ltr"
                    value={disabledGamesText}
                    onChange={(e) => setDisabledGamesText(e.target.value)}
                    placeholder="crash, dice"
                    className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono text-white"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="h-9 px-5 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-50 text-[#062E6F] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ وتعميم الإعدادات فوراً</span>
              </button>
            </form>
          )}

          {/* TAB 4: MATCHES & BETS */}
          {tab === 'matches' && (
            <div className="space-y-4">
              <form
                onSubmit={handleCreateMatch}
                className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-white">إضافة مباراة جديدة</div>
                <div className="grid sm:grid-cols-4 gap-2.5 text-xs">
                  <input
                    required
                    value={newHome}
                    onChange={(e) => setNewHome(e.target.value)}
                    placeholder="الفريق الأول"
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-white"
                  />
                  <input
                    required
                    value={newAway}
                    onChange={(e) => setNewAway(e.target.value)}
                    placeholder="الفريق الثاني"
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-white"
                  />
                  <input
                    value={newLeague}
                    onChange={(e) => setNewLeague(e.target.value)}
                    placeholder="البطولة"
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-white"
                  />
                  <select
                    value={newGroup}
                    onChange={(e) => setNewGroup(e.target.value as LegacyMatch['group'])}
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-white"
                  >
                    <option value="iraq">العراق</option>
                    <option value="euro">أوروبا</option>
                    <option value="ucl">أبطال أوروبا</option>
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 text-xs">
                  <input
                    type="number"
                    step="0.05"
                    min={1.05}
                    max={15}
                    value={newOddHome}
                    onChange={(e) => setNewOddHome(e.target.value)}
                    className="w-24 h-8 px-2 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono text-white"
                    placeholder="فوز 1"
                  />
                  <input
                    type="number"
                    step="0.05"
                    min={1.05}
                    max={15}
                    value={newOddDraw}
                    onChange={(e) => setNewOddDraw(e.target.value)}
                    className="w-24 h-8 px-2 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono text-white"
                    placeholder="تعادل"
                  />
                  <input
                    type="number"
                    step="0.05"
                    min={1.05}
                    max={15}
                    value={newOddAway}
                    onChange={(e) => setNewOddAway(e.target.value)}
                    className="w-24 h-8 px-2 rounded-lg bg-[#1E1F20] border border-[#3C4043] font-mono text-white"
                    placeholder="فوز 2"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-8 px-4 rounded-full bg-[#A8C7FA] text-[#062E6F] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>نشر المباراة</span>
                  </button>
                </div>
              </form>

              <div className="grid lg:grid-cols-2 gap-4">
                <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-white">المباريات ({matches.length})</div>
                  <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                    {matches.map((m) => (
                      <div key={m.id} className="bg-[#1E1F20] rounded-lg p-2.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-medium truncate">
                            {m.home} × {m.away}
                          </span>
                          <span className="text-[11px] text-[#9AA0A6]">
                            {MATCH_GROUP_LABELS[m.group]} · {LOCK_LABELS[m.lockMode]}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            value={scoreDrafts[m.id] ?? m.score}
                            onChange={(e) => setScoreDrafts((p) => ({ ...p, [m.id]: e.target.value }))}
                            className="w-16 h-7 px-2 rounded bg-[#131314] border border-[#3C4043] font-mono text-[11px] text-white"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              db && updateLegacyMatchFields(db, m.id, { score: scoreDrafts[m.id] ?? m.score })
                            }
                            className="h-7 px-2 rounded bg-[#282A2C] text-[11px] text-white cursor-pointer"
                          >
                            النتيجة
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              db &&
                              updateLegacyMatchFields(db, m.id, {
                                lockMode: m.lockMode === 'locked' ? 'open' : 'locked',
                              })
                            }
                            className="h-7 px-2 rounded bg-[#1B2A41] text-[11px] text-[#A8C7FA] cursor-pointer"
                          >
                            {m.lockMode === 'locked' ? 'فتح' : 'قفل'}
                          </button>
                          <button
                            type="button"
                            onClick={() => db && deleteLegacyMatch(db, m.id)}
                            className="h-7 px-2 rounded bg-[#3C2222] text-[11px] text-[#F28B82] cursor-pointer"
                          >
                            حذف
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-white">تذاكر المباريات ({bets.length})</div>
                  <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                    {bets.map((b) => (
                      <div key={b.id} className="bg-[#1E1F20] rounded-lg p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-medium">{b.userName}</span>
                          <span className="font-mono text-[11px] text-[#9AA0A6]">
                            {b.stake} → {b.potentialPayout}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#8E918F] truncate">{b.picksSummary}</div>
                        {b.status === 'pending' ? (
                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSettleBet(b, 'won')}
                              className="px-2 py-0.5 rounded bg-[#1E8E3E]/30 text-[#81C995] text-[11px] flex items-center gap-1 cursor-pointer"
                            >
                              <Trophy className="w-3 h-3" />
                              <span>فوز</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSettleBet(b, 'lost')}
                              className="px-2 py-0.5 rounded bg-[#D93025]/30 text-[#F28B82] text-[11px] flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>خسارة</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSettleBet(b, 'refunded')}
                              className="px-2 py-0.5 rounded bg-[#1B2A41] text-[#A8C7FA] text-[11px] flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>رد</span>
                            </button>
                          </div>
                        ) : (
                          <div className="text-[11px] text-[#9AA0A6]">الحالة: {b.status}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: OTP & REFERRALS */}
          {tab === 'otp' && (
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
                <div className="text-xs font-semibold text-white">طلبات رموز التحقق ({otps.length})</div>
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {otps.map((o) => {
                    const shown = Boolean(revealedOtps[o.id]);
                    return (
                      <div key={o.id} className="bg-[#1E1F20] rounded-lg p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="text-white">
                            {o.userName} ({o.purpose === 'register' ? 'تسجيل' : 'استعادة'})
                          </div>
                          <div className="font-mono text-[11px] text-[#9AA0A6]" dir="ltr">
                            {o.phone} · الرمز: {shown ? o.code : '••••••'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setRevealedOtps((p) => ({ ...p, [o.id]: !p[o.id] }))}
                            className="p-1.5 rounded bg-[#282A2C] text-[#C4C7C5] cursor-pointer"
                            title="إظهار/إخفاء الرمز"
                          >
                            {shown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          {o.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => db && markLegacyOtpSent(db, o.id)}
                              className="h-7 px-2 rounded bg-[#1E8E3E]/25 text-[#81C995] text-[11px] cursor-pointer"
                            >
                              تم الإرسال
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => db && deleteLegacyOtp(db, o.id)}
                            className="p-1.5 rounded bg-[#3C2222] text-[#F28B82] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
                <div className="text-xs font-semibold text-white">الإحالات ({referrals.length})</div>
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {referrals.map((r) => (
                    <div key={r.id} className="bg-[#1E1F20] rounded-lg p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono text-white" dir="ltr">
                          {r.inviterCode} → {r.inviteePhone}
                        </div>
                        <div className="text-[11px] text-[#81C995] tabular-nums">
                          العمولة: {r.commissionEarned.toLocaleString('en-US')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => db && deleteLegacyReferral(db, r.id)}
                        className="p-1.5 rounded bg-[#3C2222] text-[#F28B82] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
