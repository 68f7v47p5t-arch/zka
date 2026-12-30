import { useEffect, useState, type FormEvent } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Cloud,
  Copy,
  Globe,
  LogOut,
  Plus,
  RotateCcw,
  Smartphone,
  Trophy,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  auth,
  db,
  firebaseConfig,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../firebase';
import {
  createCloudPlayer,
  mutateCloudPlayerBalance,
  sanitizeId,
  settleCloudRound,
  startCloudRound,
  type CloudAuditLog,
  type CloudPlayer,
  type CloudRound,
  type CloudTransaction,
} from '../lib/cloudLedger';
import { apiRequest } from '../lib/api';
import { showDeviceNotification } from '../lib/notifications';
import { GameAdminPrivileges } from './GameAdminPrivileges';

const BOOTSTRAPPED_ADMIN_EMAIL = 'ahmedhussam077@gmail.com';

const ROUND_LABELS: Record<CloudRound['status'], string> = {
  active: 'نشطة',
  won: 'فوز',
  lost: 'خسارة',
  refunded: 'مستردة',
};

function genKey(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function CloudGameSyncPanel() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [connStatus, setConnStatus] = useState<string>('جاري التحقق من الاتصال...');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Live Firestore collections (bounded with limit for quota efficiency)
  const [players, setPlayers] = useState<CloudPlayer[]>([]);
  const [transactions, setTransactions] = useState<CloudTransaction[]>([]);
  const [rounds, setRounds] = useState<CloudRound[]>([]);
  const [auditLogs, setAuditLogs] = useState<CloudAuditLog[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Selected player for instant mobile mirror preview & quick debit
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>('');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  // Create player form
  const [showNewPlayer, setShowNewPlayer] = useState(false);
  const [newPlayerId, setNewPlayerId] = useState(() => `player_${Math.random().toString(36).slice(2, 6)}`);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [newPlayerOwnerUid, setNewPlayerOwnerUid] = useState('');
  const [newPlayerBalance, setNewPlayerBalance] = useState('500');
  const [newPlayerRegion, setNewPlayerRegion] = useState('IQ / ME');
  const [creatingPlayer, setCreatingPlayer] = useState(false);
  const [playerNotice, setPlayerNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Balance mutation form
  const [txType, setTxType] = useState<'credit' | 'debit'>('debit');
  const [txAmount, setTxAmount] = useState('50');
  const [txReason, setTxReason] = useState('');
  const [txKey, setTxKey] = useState(() => genKey('ctx'));
  const [txBusy, setTxBusy] = useState(false);
  const [txNotice, setTxNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Round start/settle
  const [roundStake, setRoundStake] = useState('25');
  const [roundNote, setRoundNote] = useState('جولة عبر الهاتف');
  const [roundBusy, setRoundBusy] = useState(false);
  const [roundNotice, setRoundNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [settlingId, setSettlingId] = useState<string | null>(null);

  useEffect(() => {
    testConnection().then((res) => setConnStatus(res.message));
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setSyncError(null);
      if (!nextUser) {
        setIsAdmin(false);
        setPlayers([]);
        setTransactions([]);
        setRounds([]);
        setAuditLogs([]);
        setAuthReady(true);
        return;
      }

      setNewPlayerOwnerUid((prev) => prev || nextUser.uid);

      if (nextUser.emailVerified && nextUser.email === BOOTSTRAPPED_ADMIN_EMAIL) {
        setIsAdmin(true);
        setAuthReady(true);
        return;
      }

      try {
        const markerSnap = await getDoc(doc(db, 'admins', nextUser.uid));
        setIsAdmin(Boolean(nextUser.emailVerified && markerSnap.exists()));
      } catch {
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Attach real-time Firestore onSnapshot listeners ONLY when authReady && signed in
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;

    const playersPath = 'players';
    const playersQ = isAdmin
      ? query(collection(db, playersPath), orderBy('updatedAt', 'desc'), limit(50))
      : query(collection(db, playersPath), where('ownerUid', '==', uid), limit(20));

    const unsubPlayers = onSnapshot(
      playersQ,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as CloudPlayer);
        setPlayers(rows);
        setSelectedPlayerId((prev) => (prev && rows.some((r) => r.playerId === prev) ? prev : rows[0]?.playerId ?? ''));
      },
      (error) => {
        setSyncError('تعذر مزامنة قائمة اللاعبين (تحقق من الصلاحيات).');
        handleFirestoreError(error, OperationType.LIST, playersPath);
      }
    );

    const txPath = 'transactions';
    const txQ = isAdmin
      ? query(collection(db, txPath), orderBy('createdAt', 'desc'), limit(30))
      : query(collection(db, txPath), where('playerOwnerUid', '==', uid), limit(20));

    const unsubTx = onSnapshot(
      txQ,
      (snap) => {
        setTransactions(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CloudTransaction, 'id'>) })));
      },
      (error) => {
        setSyncError('تعذر مزامنة سجل الحركات السحابية.');
        handleFirestoreError(error, OperationType.LIST, txPath);
      }
    );

    const roundsPath = 'game_rounds';
    const roundsQ = isAdmin
      ? query(collection(db, roundsPath), orderBy('startedAt', 'desc'), limit(25))
      : query(collection(db, roundsPath), where('playerOwnerUid', '==', uid), limit(15));

    const unsubRounds = onSnapshot(
      roundsQ,
      (snap) => {
        setRounds(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CloudRound, 'id'>) })));
      },
      (error) => {
        setSyncError('تعذر مزامنة سجل الجولات السحابية.');
        handleFirestoreError(error, OperationType.LIST, roundsPath);
      }
    );

    let unsubAudit: (() => void) | undefined;
    if (isAdmin) {
      const auditPath = 'audit_logs';
      const auditQ = query(collection(db, auditPath), orderBy('createdAt', 'desc'), limit(30));
      unsubAudit = onSnapshot(
        auditQ,
        (snap) => {
          setAuditLogs(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CloudAuditLog, 'id'>) }))
          );
        },
        (error) => {
          setSyncError('تعذر مزامنة سجل المراقبة السحابي.');
          handleFirestoreError(error, OperationType.LIST, auditPath);
        }
      );
    }

    return () => {
      unsubPlayers();
      unsubTx();
      unsubRounds();
      unsubAudit?.();
    };
  }, [authReady, uid, isAdmin]);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول بحساب Google.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleCopy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedPath(label);
      setTimeout(() => setCopiedPath(null), 1800);
    } catch {
      // Clipboard blocked in some iframe contexts
    }
  }

  async function handleCreatePlayer(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setCreatingPlayer(true);
    setPlayerNotice(null);
    try {
      const cleanId = sanitizeId(newPlayerId, 'player');
      const ownerUid = newPlayerOwnerUid.trim() || user.uid;
      await createCloudPlayer({
        playerId: cleanId,
        ownerUid,
        ownerName: newPlayerName,
        initialBalance: Number(newPlayerBalance),
        currency: 'نقطة',
        region: newPlayerRegion,
        actor: user.email || user.uid,
      });
      setPlayerNotice({
        ok: true,
        text: `تم إنشاء اللاعب ${newPlayerName} (${cleanId}) وتفعيله للمزامنة الفورية.`,
      });
      setSelectedPlayerId(cleanId);
      setNewPlayerId(`player_${Math.random().toString(36).slice(2, 6)}`);
      setNewPlayerName('');
      setShowNewPlayer(false);
    } catch (err) {
      setPlayerNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل إنشاء اللاعب.' });
    } finally {
      setCreatingPlayer(false);
    }
  }

  async function handleCloudTx(e: FormEvent) {
    e.preventDefault();
    if (!user || !selectedPlayerId) return;
    setTxBusy(true);
    setTxNotice(null);
    try {
      const res = await mutateCloudPlayerBalance({
        playerId: selectedPlayerId,
        type: txType,
        amount: Number(txAmount),
        reason: txReason,
        idempotencyKey: txKey,
        actor: user.email || user.uid,
      });
      setTxNotice({
        ok: true,
        text: res.duplicate
          ? 'تم منع الخصم/الإيداع المزدوج — مفتاح Idempotency مُسجّل مسبقاً في السحابة.'
          : `تم التحديث السحابي الفوري! الرصيد الجديد: ${res.balanceAfter} نقطة (يصل لحظياً لجهاز اللاعب في أي دولة).`,
      });
      if (!res.duplicate) {
        const pName = players.find((p) => p.playerId === selectedPlayerId)?.ownerName ?? selectedPlayerId;
        const alertTitle = txType === 'debit' ? 'خصم سحابي فوري' : 'إيداع سحابي فوري';
        const alertBody = `${pName}: ${txType === 'debit' ? '-' : '+'}${txAmount} نقطة (الرصيد: ${res.balanceAfter}) · ${txReason}`;
        showDeviceNotification(alertTitle, alertBody, `cloud-${txKey}`).catch(() => undefined);
        apiRequest('/api/notifications/dispatch', {
          method: 'POST',
          body: JSON.stringify({ title: alertTitle, body: alertBody, severity: 'info' }),
        }).catch(() => undefined);
      }
      setTxReason('');
      setTxKey(genKey('ctx'));
    } catch (err) {
      setTxNotice({ ok: false, text: err instanceof Error ? err.message : 'فشلت العملية السحابية.' });
    } finally {
      setTxBusy(false);
    }
  }

  async function handleStartRound() {
    if (!user || !selectedPlayerId) return;
    setRoundBusy(true);
    setRoundNotice(null);
    try {
      const res = await startCloudRound({
        playerId: selectedPlayerId,
        stake: Number(roundStake),
        note: roundNote,
        idempotencyKey: genKey('rnd'),
        actor: user.email || user.uid,
      });
      setRoundNotice({
        ok: true,
        text: `بدأت الجولة ${res.roundId} وخُصم الرهان سحابياً. الرصيد المتبقي: ${res.balanceAfter}.`,
      });
      const pName = players.find((p) => p.playerId === selectedPlayerId)?.ownerName ?? selectedPlayerId;
      const alertBody = `${pName}: رهان ${roundStake} نقطة (${res.roundId})`;
      showDeviceNotification('بدء جولة سحابية', alertBody, `rnd-${res.roundId}`).catch(() => undefined);
      apiRequest('/api/notifications/dispatch', {
        method: 'POST',
        body: JSON.stringify({ title: 'بدء جولة سحابية', body: alertBody, severity: 'info' }),
      }).catch(() => undefined);
    } catch (err) {
      setRoundNotice({ ok: false, text: err instanceof Error ? err.message : 'فشل بدء الجولة.' });
    } finally {
      setRoundBusy(false);
    }
  }

  async function handleSettle(round: CloudRound, outcome: 'won' | 'lost' | 'refunded') {
    if (!user) return;
    setSettlingId(round.id);
    setRoundNotice(null);
    try {
      await settleCloudRound({
        roundId: round.id,
        outcome,
        payout: outcome === 'won' ? round.stake * 2 : 0,
        actor: user.email || user.uid,
      });
      setRoundNotice({ ok: true, text: `تمت تسوية الجولة ${round.id} (${ROUND_LABELS[outcome]}).` });
      const alertTitle = `تسوية جولة (${ROUND_LABELS[outcome]})`;
      const alertBody = `${round.playerName} (${round.id})`;
      showDeviceNotification(alertTitle, alertBody, `settle-${round.id}`).catch(() => undefined);
      apiRequest('/api/notifications/dispatch', {
        method: 'POST',
        body: JSON.stringify({ title: alertTitle, body: alertBody, severity: 'info' }),
      }).catch(() => undefined);
    } catch (err) {
      setRoundNotice({ ok: false, text: err instanceof Error ? err.message : 'فشلت تسوية الجولة.' });
    } finally {
      setSettlingId(null);
    }
  }

  const selectedPlayer = players.find((p) => p.playerId === selectedPlayerId) ?? null;

  return (
    <section className="space-y-4 bg-[#18191B] border border-[#2E3033] rounded-2xl p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2E3033] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#81C995] shrink-0" />
            <h3 className="text-base font-semibold text-white">
              المزامنة السحابية العالمية للعبة (Firebase Firestore)
            </h3>
          </div>
          <p className="text-xs text-[#9AA0A6]">{connStatus}</p>
        </div>

        {user ? (
          <div className="flex items-center gap-2">
            <div className="text-left hidden sm:block">
              <div className="text-xs text-white font-medium">{user.displayName || user.email}</div>
              <div className="text-[11px] text-[#81C995]">
                {isAdmin ? 'صلاحية أدمن سحابي' : 'عرض حساب لاعب'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="h-8 px-3 rounded-full bg-[#282A2C] hover:bg-[#333639] text-xs text-[#C4C7C5] flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={signingIn || !authReady}
            onClick={handleGoogleSignIn}
            className="h-9 px-4 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-50 text-[#062E6F] text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Cloud className="w-4 h-4" />
            <span>{signingIn ? 'جاري تسجيل الدخول...' : 'ربط عبر حساب Google'}</span>
          </button>
        )}
      </div>

      {/* Cloud Project Identifiers for Linking Mobile Game */}
      <div className="grid sm:grid-cols-2 gap-3 text-[11px]">
        <div className="bg-[#131314] border border-[#2E3033] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[#8E918F]">Firebase Project ID</div>
            <div className="font-mono text-[#E3E3E3] truncate" dir="ltr">
              {firebaseConfig.projectId}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('proj', firebaseConfig.projectId)}
            className="p-1.5 rounded-md text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer shrink-0"
            title="نسخ معرّف المشروع"
          >
            {copiedPath === 'proj' ? <Check className="w-3.5 h-3.5 text-[#81C995]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="bg-[#131314] border border-[#2E3033] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[#8E918F]">Firestore Database ID</div>
            <div className="font-mono text-[#E3E3E3] truncate" dir="ltr">
              {firebaseConfig.firestoreDatabaseId}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('db', firebaseConfig.firestoreDatabaseId)}
            className="p-1.5 rounded-md text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer shrink-0"
            title="نسخ معرّف قاعدة البيانات"
          >
            {copiedPath === 'db' ? <Check className="w-3.5 h-3.5 text-[#81C995]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {authError && (
        <div className="text-xs text-[#F28B82] bg-[#F28B82]/10 border border-[#F28B82]/30 rounded-xl p-3">
          {authError}
        </div>
      )}

      {syncError && (
        <div className="text-xs text-[#FDD663] bg-[#FDD663]/10 border border-[#FDD663]/30 rounded-xl p-3">
          {syncError}
        </div>
      )}

      {!user ? (
        <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-5 text-center space-y-2">
          <p className="text-xs text-[#C4C7C5]">
            سجّل الدخول بحساب Google المصرّح به لتفعيل المزامنة الحية (`onSnapshot`) مع حسابات اللاعبين على الهواتف في أي دولة أو منطقة.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Players + Live Mobile Preview */}
          <div className="grid lg:grid-cols-5 gap-4">
            <div className="lg:col-span-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-white">
                  حسابات اللاعبين المتزامنة سحابياً ({players.length})
                </h4>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowNewPlayer((v) => !v)}
                    className="h-7 px-3 rounded-full bg-[#1B2A41] hover:bg-[#223552] text-[#A8C7FA] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>لاعب جديد</span>
                  </button>
                )}
              </div>

              {showNewPlayer && isAdmin && (
                <form
                  onSubmit={handleCreatePlayer}
                  className="bg-[#131314] border border-[#3C4043] rounded-xl p-4 space-y-3"
                >
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <input
                      required
                      dir="ltr"
                      value={newPlayerId}
                      onChange={(e) => setNewPlayerId(e.target.value)}
                      placeholder="player_id"
                      className="h-8 px-2.5 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs font-mono text-white"
                    />
                    <input
                      required
                      value={newPlayerName}
                      onChange={(e) => setNewPlayerName(e.target.value)}
                      placeholder="اسم اللاعب"
                      className="h-8 px-2.5 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      max={1000000000}
                      value={newPlayerBalance}
                      onChange={(e) => setNewPlayerBalance(e.target.value)}
                      placeholder="الرصيد الابتدائي"
                      className="h-8 px-2.5 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
                    />
                    <input
                      value={newPlayerRegion}
                      onChange={(e) => setNewPlayerRegion(e.target.value)}
                      placeholder="الدولة / المنطقة"
                      className="h-8 px-2.5 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white"
                    />
                  </div>
                  <input
                    dir="ltr"
                    value={newPlayerOwnerUid}
                    onChange={(e) => setNewPlayerOwnerUid(e.target.value)}
                    placeholder="Firebase Auth UID للاعب على الهاتف (اختياري — افتراضياً حسابك للتجربة)"
                    className="w-full h-8 px-2.5 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-[11px] font-mono text-[#C4C7C5]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewPlayer(false)}
                      className="h-8 px-3 text-xs text-[#9AA0A6] hover:text-white cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={creatingPlayer}
                      className="h-8 px-4 rounded-full bg-[#A8C7FA] text-[#062E6F] text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{creatingPlayer ? 'جاري الإنشاء...' : 'حفظ في السحابة'}</span>
                    </button>
                  </div>
                </form>
              )}

              {playerNotice && (
                <div
                  className={`text-xs rounded-lg p-2.5 border ${
                    playerNotice.ok
                      ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                      : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                  }`}
                >
                  {playerNotice.text}
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-2.5">
                {players.length === 0 ? (
                  <div className="sm:col-span-2 bg-[#131314] border border-[#2E3033] rounded-xl py-8 text-center text-xs text-[#8E918F]">
                    {isAdmin
                      ? 'لا توجد حسابات لاعبين سحابية بعد. اضغط "لاعب جديد" لإضافة أول لاعب ومراقبة التحديث الفوري.'
                      : 'لا يوجد حساب لاعب مرتبط بـ UID الخاص بك حالياً.'}
                  </div>
                ) : (
                  players.map((p) => {
                    const active = p.playerId === selectedPlayerId;
                    return (
                      <button
                        key={p.playerId}
                        type="button"
                        onClick={() => setSelectedPlayerId(p.playerId)}
                        className={`text-right rounded-xl p-3.5 border transition-colors cursor-pointer space-y-1.5 ${
                          active
                            ? 'bg-[#1B2A41]/60 border-[#A8C7FA]/50'
                            : 'bg-[#131314] border-[#2E3033] hover:border-[#3C4043]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-white truncate">{p.ownerName}</span>
                          <span className="font-mono text-[11px] text-[#8E918F] shrink-0">
                            Lv.{p.level ?? 1} · v{p.version}
                          </span>
                        </div>
                        <div className="text-xl font-semibold text-white tabular-nums">
                          {p.balance.toLocaleString('en-US')}{' '}
                          <span className="text-[11px] font-normal text-[#9AA0A6]">{p.currency}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#8E918F]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono truncate max-w-[100px]" dir="ltr">
                              {p.playerId}
                            </span>
                            {p.status === 'banned' && (
                              <span className="text-[#F28B82] shrink-0">محظور</span>
                            )}
                            {p.status === 'frozen' && (
                              <span className="text-[#FDD663] shrink-0">مجمّد</span>
                            )}
                            {p.tier === 'vip' && (
                              <span className="text-[#A8C7FA] shrink-0">VIP</span>
                            )}
                            {p.tier === 'moderator' && (
                              <span className="text-[#A8C7FA] shrink-0">مشرف</span>
                            )}
                          </div>
                          <span className="shrink-0">{p.region || 'Global'}</span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Live Mobile Mirror Card */}
            <div className="lg:col-span-2 bg-[#131314] border border-[#2E3033] rounded-xl p-4 flex flex-col justify-between space-y-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[#9AA0A6]">
                  <span className="flex items-center gap-1.5 text-white font-medium">
                    <Smartphone className="w-4 h-4 text-[#81C995]" />
                    <span>معاينة هاتف اللاعب (بث لحظي)</span>
                  </span>
                  <span className="text-[11px] text-[#81C995]">onSnapshot</span>
                </div>

                {selectedPlayer ? (
                  <div className="bg-[#1E1F20] border border-[#2E3033] rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-[#9AA0A6]">
                      <span className="truncate">{selectedPlayer.ownerName}</span>
                      <span className="text-[11px] shrink-0 text-[#A8C7FA]">
                        {selectedPlayer.tier === 'vip'
                          ? 'VIP'
                          : selectedPlayer.tier === 'moderator'
                            ? 'مشرف'
                            : 'عادي'}{' '}
                        · Lv.{selectedPlayer.level ?? 1}
                      </span>
                    </div>
                    {selectedPlayer.status && selectedPlayer.status !== 'active' && (
                      <div
                        className={`text-[11px] ${
                          selectedPlayer.status === 'banned' ? 'text-[#F28B82]' : 'text-[#FDD663]'
                        }`}
                      >
                        الحالة: {selectedPlayer.status === 'banned' ? 'محظور' : 'مجمّد'}
                        {selectedPlayer.banReason ? ` — ${selectedPlayer.banReason}` : ''}
                      </div>
                    )}
                    <div className="text-3xl font-semibold text-white tabular-nums">
                      {selectedPlayer.balance.toLocaleString('en-US')}{' '}
                      <span className="text-xs font-normal text-[#9AA0A6]">
                        {selectedPlayer.currency}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#8E918F] pt-2 border-t border-[#2E3033]">
                      <span>الإصدار: v{selectedPlayer.version}</span>
                      <span>المنطقة: {selectedPlayer.region || 'Global'}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <code className="text-[10px] font-mono text-[#A8C7FA] truncate" dir="ltr">
                        players/{selectedPlayer.playerId}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy('doc', `players/${selectedPlayer.playerId}`)}
                        className="text-[11px] text-[#9AA0A6] hover:text-white cursor-pointer shrink-0"
                      >
                        {copiedPath === 'doc' ? 'نُسخ' : 'نسخ المسار'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#1E1F20] border border-[#2E3033] rounded-xl p-6 text-center text-xs text-[#8E918F]">
                    اختر لاعباً لعرض رصيده المتزامن لحظياً.
                  </div>
                )}
              </div>

              <p className="text-[11px] text-[#8E918F] leading-relaxed">
                أي خصم أو تعديل يُنفّذ من هنا يُكتب ذرياً في Firestore ويصل فوراً إلى تطبيق اللاعب على هاتفه من أي دولة.
              </p>
            </div>
          </div>

          {/* Admin Instant Mutation & Round Start */}
          {isAdmin && selectedPlayer && (
            <div className="grid lg:grid-cols-2 gap-4">
              <form
                onSubmit={handleCloudTx}
                className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-white">
                  خصم / إيداع سحابي فوري لـ {selectedPlayer.ownerName}
                </div>

                <div className="grid grid-cols-2 gap-2 p-1 bg-[#1E1F20] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setTxType('debit')}
                    className={`py-1.5 text-xs font-medium rounded-md flex items-center justify-center gap-1 cursor-pointer ${
                      txType === 'debit' ? 'bg-[#D93025] text-white' : 'text-[#9AA0A6] hover:text-white'
                    }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>خصم فوري</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxType('credit')}
                    className={`py-1.5 text-xs font-medium rounded-md flex items-center justify-center gap-1 cursor-pointer ${
                      txType === 'credit' ? 'bg-[#1E8E3E] text-white' : 'text-[#9AA0A6] hover:text-white'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>إيداع فوري</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    required
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="المبلغ"
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
                  />
                  <input
                    dir="ltr"
                    value={txKey}
                    onChange={(e) => setTxKey(e.target.value)}
                    placeholder="idempotencyKey"
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-[11px] font-mono text-[#9AA0A6]"
                  />
                </div>

                <input
                  required
                  value={txReason}
                  onChange={(e) => setTxReason(e.target.value)}
                  placeholder="السبب الإلزامي (يُسجّل في transactions و audit_logs)"
                  className="w-full h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white"
                />

                {txNotice && (
                  <div
                    className={`text-xs rounded-lg p-2.5 border ${
                      txNotice.ok
                        ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                        : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                    }`}
                  >
                    {txNotice.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={txBusy}
                  className="w-full h-9 rounded-full bg-[#A8C7FA] hover:bg-[#8AB4F8] disabled:opacity-50 text-[#062E6F] text-xs font-semibold cursor-pointer"
                >
                  {txBusy ? 'جاري التنفيذ الذري...' : 'تنفيذ وبث التحديث فوراً'}
                </button>
              </form>

              <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-3">
                <div className="text-xs font-semibold text-white">بدء جولة سحابية متزامنة</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    value={roundStake}
                    onChange={(e) => setRoundStake(e.target.value)}
                    placeholder="قيمة الرهان"
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs font-mono tabular-nums text-white"
                  />
                  <input
                    value={roundNote}
                    onChange={(e) => setRoundNote(e.target.value)}
                    placeholder="وصف الجولة"
                    className="h-9 px-3 rounded-lg bg-[#1E1F20] border border-[#3C4043] text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={roundBusy}
                  onClick={handleStartRound}
                  className="w-full h-9 rounded-full bg-[#282A2C] hover:bg-[#333639] border border-[#3C4043] text-xs text-white font-medium cursor-pointer disabled:opacity-50"
                >
                  {roundBusy ? 'جاري فتح الجولة...' : `بدء جولة وخصم ${roundStake} نقطة`}
                </button>

                {roundNotice && (
                  <div
                    className={`text-xs rounded-lg p-2.5 border ${
                      roundNotice.ok
                        ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                        : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                    }`}
                  >
                    {roundNotice.text}
                  </div>
                )}

                {rounds.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                    {rounds.slice(0, 6).map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#1E1F20] rounded-lg px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <span className="text-white font-medium">{r.playerName}</span>{' '}
                          <span className="font-mono text-[#9AA0A6]">({r.stake})</span>{' '}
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
                            {ROUND_LABELS[r.status]}
                          </span>
                        </div>
                        {r.status === 'active' && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={settlingId === r.id}
                              onClick={() => handleSettle(r, 'won')}
                              className="px-2 py-0.5 rounded bg-[#1E8E3E]/30 text-[#81C995] flex items-center gap-0.5 cursor-pointer"
                            >
                              <Trophy className="w-3 h-3" />
                              <span>فوز</span>
                            </button>
                            <button
                              type="button"
                              disabled={settlingId === r.id}
                              onClick={() => handleSettle(r, 'lost')}
                              className="px-2 py-0.5 rounded bg-[#D93025]/30 text-[#F28B82] flex items-center gap-0.5 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>خسارة</span>
                            </button>
                            <button
                              type="button"
                              disabled={settlingId === r.id}
                              onClick={() => handleSettle(r, 'refunded')}
                              className="px-2 py-0.5 rounded bg-[#1B2A41] text-[#A8C7FA] flex items-center gap-0.5 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>رد</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Full Game Admin Privileges Suite */}
          {isAdmin && (
            <GameAdminPrivileges
              actorLabel={user.email || user.uid}
              currentUid={user.uid}
              isOwnerAdmin={Boolean(user.emailVerified && user.email === BOOTSTRAPPED_ADMIN_EMAIL)}
              players={players}
              selectedPlayer={selectedPlayer}
              transactions={transactions}
              auditLogs={auditLogs}
            />
          )}

          {/* Recent Cloud Transactions & Audit */}
          {(transactions.length > 0 || auditLogs.length > 0) && (
            <div className="grid lg:grid-cols-2 gap-4">
              <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
                <div className="text-xs font-semibold text-white">
                  آخر الحركات السحابية ({transactions.length})
                </div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto text-[11px]">
                  {transactions.slice(0, 12).map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2 border-b border-[#2E3033] pb-1.5 last:border-0">
                      <div className="min-w-0">
                        <span className="text-white">{t.playerName}</span>
                        <span className="text-[#8E918F] mr-1.5 truncate">{t.reason}</span>
                      </div>
                      <span
                        className={`font-mono tabular-nums shrink-0 ${
                          t.type === 'credit' ? 'text-[#81C995]' : 'text-[#F28B82]'
                        }`}
                      >
                        {t.type === 'credit' ? '+' : '-'}{t.amount} → {t.balanceAfter}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {isAdmin && (
                <div className="bg-[#131314] border border-[#2E3033] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-white">
                    سجل المراقبة السحابي ({auditLogs.length})
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto text-[11px]">
                    {auditLogs.slice(0, 12).map((log) => (
                      <div key={log.id} className="border-b border-[#2E3033] pb-1.5 last:border-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white font-medium">{log.action}</span>
                          <span className="text-[#8E918F] font-mono text-[10px] truncate">{log.actor}</span>
                        </div>
                        <div className="text-[#9AA0A6] truncate">{log.details}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
