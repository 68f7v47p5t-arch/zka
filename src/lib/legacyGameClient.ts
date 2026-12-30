import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import defaultLegacyConfigJson from '../../legacy-game-firebase-config.json';

export interface LegacyFirebaseConfig {
  apiKey: string;
  authDomain?: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

export interface LegacyAccount {
  id: string;
  phone: string;
  name: string;
  role: 'user' | 'admin';
  refCode: string;
  referredBy?: string;
  balance: number;
  banned: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LegacyTransaction {
  id: string;
  phone: string;
  type:
    | 'deposit'
    | 'withdraw'
    | 'win'
    | 'loss'
    | 'bonus'
    | 'installment_lock'
    | 'installment_payout'
    | 'admin_adjust';
  amount: number;
  note: string;
  voucher?: string;
  carrier?: string;
  createdAtMs: number;
}

export interface LegacyPlatformSettings {
  maintenanceMode: boolean;
  allowRegistration: boolean;
  announcement: string;
  minDeposit: number;
  minWithdraw: number;
  withdrawFeePct: number;
  weeklyPlanRatePct: number;
  referralBonusPct: number;
  crashMaxCap: number;
  crashRigMode: 'fair' | 'low' | 'high' | 'ai';
  disabledGames: string[];
  appVersion?: number;
}

export interface LegacyPaymentRequest {
  id: string;
  phone: string;
  userName: string;
  kind: 'deposit' | 'withdraw';
  status: 'pending' | 'approved' | 'rejected';
  amount: number;
  fee: number;
  netAmount: number;
  carrier?: string;
  voucher?: string;
  destination?: string;
  adminNote?: string;
  createdAtMs: number;
  decidedAt: number;
}

export interface LegacyOtpRequest {
  id: string;
  phone: string;
  userName: string;
  purpose: 'register' | 'recovery';
  code: string;
  status: 'pending' | 'sent';
  createdAtMs: number;
  expiresAt: number;
}

export interface LegacyMatch {
  id: string;
  group: 'iraq' | 'euro' | 'ucl';
  home: string;
  away: string;
  teams: string;
  league: string;
  score: string;
  kickoffAt: number;
  durationMin: number;
  lockMode: 'auto' | 'locked' | 'open';
  oddHome: number;
  oddDraw: number;
  oddAway: number;
  oddOver2: number;
  oddUnder2: number;
  resultWinner?: 'home' | 'draw' | 'away' | 'cancelled';
  resultGoals?: 'over2' | 'under2' | 'none';
  settledAt?: number;
}

export interface LegacyMatchBet {
  id: string;
  phone: string;
  userName: string;
  stake: number;
  totalOdd: number;
  potentialPayout: number;
  payout: number;
  status: 'pending' | 'won' | 'lost' | 'refunded';
  picks: Array<Record<string, unknown>>;
  matchIds: string[];
  picksSummary: string;
  time: string;
  createdAtMs: number;
  settledAt: number;
}

export interface LegacyReferral {
  id: string;
  inviterCode: string;
  inviteePhone: string;
  commissionEarned: number;
  createdAtMs: number;
}

const LEGACY_APP_NAME = 'legacy-live-game';
const CONFIG_STORAGE_KEY = 'nawat_legacy_firebase_config_v1';

let activeApp: FirebaseApp | null = null;
let activeDb: Firestore | null = null;
let activeConfigKey = '';

function sanitizeDocId(raw: string, prefix: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return cleaned || `${prefix}_${Date.now()}`;
}

export function makeLegacyTxId(prefix = 'adm'): string {
  return sanitizeDocId(`${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, 'tx');
}

export function parseLegacyFirebaseConfig(raw: string): LegacyFirebaseConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim());
  } catch {
    throw new Error('صيغة JSON غير صالحة — انسخ محتوى firebase-applet-config.json بالكامل.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('إعدادات Firebase يجب أن تكون كائن JSON صالح.');
  }
  const obj = parsed as Record<string, unknown>;
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '';
  const projectId = typeof obj.projectId === 'string' ? obj.projectId.trim() : '';
  if (!apiKey || !projectId) {
    throw new Error('يجب أن يحتوي الملف على apiKey و projectId على الأقل.');
  }
  return {
    apiKey,
    projectId,
    authDomain: typeof obj.authDomain === 'string' ? obj.authDomain.trim() : undefined,
    storageBucket: typeof obj.storageBucket === 'string' ? obj.storageBucket.trim() : undefined,
    messagingSenderId: typeof obj.messagingSenderId === 'string' ? obj.messagingSenderId.trim() : undefined,
    appId: typeof obj.appId === 'string' ? obj.appId.trim() : undefined,
    firestoreDatabaseId:
      typeof obj.firestoreDatabaseId === 'string' && obj.firestoreDatabaseId.trim()
        ? obj.firestoreDatabaseId.trim()
        : undefined,
  };
}

export const DEFAULT_LEGACY_FIREBASE_CONFIG: LegacyFirebaseConfig = {
  apiKey: defaultLegacyConfigJson.apiKey,
  projectId: defaultLegacyConfigJson.projectId,
  authDomain: defaultLegacyConfigJson.authDomain || undefined,
  storageBucket: defaultLegacyConfigJson.storageBucket || undefined,
  messagingSenderId: defaultLegacyConfigJson.messagingSenderId || undefined,
  appId: defaultLegacyConfigJson.appId || undefined,
  firestoreDatabaseId: defaultLegacyConfigJson.firestoreDatabaseId || undefined,
};

export function loadSavedLegacyConfig(): LegacyFirebaseConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) return parseLegacyFirebaseConfig(raw);
  } catch {
    // Fall back to default bundled live game config
  }
  return DEFAULT_LEGACY_FIREBASE_CONFIG;
}

export function saveLegacyConfig(config: LegacyFirebaseConfig): void {
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
}

export function clearLegacyConfig(): void {
  localStorage.removeItem(CONFIG_STORAGE_KEY);
}

export function getLegacyFirestore(config: LegacyFirebaseConfig): Firestore {
  const key = `${config.projectId}::${config.firestoreDatabaseId ?? '(default)'}::${config.apiKey.slice(-6)}`;
  if (activeDb && activeConfigKey === key) return activeDb;

  const existing = getApps().find((a) => a.name === LEGACY_APP_NAME);
  if (existing) {
    deleteApp(existing).catch(() => undefined);
  }

  activeApp = initializeApp(
    {
      apiKey: config.apiKey,
      authDomain: config.authDomain,
      projectId: config.projectId,
      storageBucket: config.storageBucket,
      messagingSenderId: config.messagingSenderId,
      appId: config.appId,
    },
    `${LEGACY_APP_NAME}-${Date.now()}`
  );
  activeDb = config.firestoreDatabaseId
    ? getFirestore(activeApp, config.firestoreDatabaseId)
    : getFirestore(activeApp);
  activeConfigKey = key;
  return activeDb;
}

export async function testLegacyConnection(db: Firestore): Promise<void> {
  await getDoc(doc(db, 'test', 'connection'));
}

export function toSafeLegacyAccount(data: Record<string, unknown>): LegacyAccount {
  // Intentionally strip passwordHash — never expose password hashes in UI state
  return {
    id: String(data.id ?? ''),
    phone: String(data.phone ?? ''),
    name: String(data.name ?? ''),
    role: data.role === 'admin' ? 'admin' : 'user',
    refCode: String(data.refCode ?? ''),
    referredBy: typeof data.referredBy === 'string' ? data.referredBy : undefined,
    balance: Number(data.balance ?? 0),
    banned: Boolean(data.banned),
    createdAtMs: Number(data.createdAtMs ?? 0),
    updatedAtMs: Number(data.updatedAtMs ?? 0),
  };
}

export async function adjustLegacyAccountBalance(
  db: Firestore,
  params: {
    phone: string;
    delta: number;
    txType: 'admin_adjust' | 'bonus' | 'deposit' | 'withdraw';
    note: string;
    txId?: string;
  }
): Promise<{ balanceAfter: number; duplicate: boolean }> {
  const phone = params.phone.trim();
  if (!/^[0-9]{4,24}$/.test(phone)) throw new Error('رقم الهاتف غير صالح.');
  const delta = Math.round(params.delta);
  if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1_000_000_000) {
    throw new Error('أدخل مبلغاً صحيحاً لا يساوي صفراً.');
  }
  const cleanNote = params.note.trim().slice(0, 220) || 'تعديل مباشر من لوحة نواة';
  const txId = sanitizeDocId(params.txId ?? makeLegacyTxId('adm'), 'adm');
  const nowMs = Date.now();

  const accRef = doc(db, 'accounts', phone);
  const txRef = doc(db, 'accounts', phone, 'transactions', txId);

  return runTransaction(db, async (tx) => {
    const [accSnap, txSnap] = await Promise.all([tx.get(accRef), tx.get(txRef)]);
    if (!accSnap.exists()) throw new Error(`الحساب (${phone}) غير موجود.`);
    if (txSnap.exists()) {
      return { balanceAfter: Number(accSnap.data().balance ?? 0), duplicate: true };
    }
    const currentBalance = Number(accSnap.data().balance ?? 0);
    const nextBalance = currentBalance + delta;
    if (nextBalance < 0) {
      throw new Error(`الرصيد الحالي (${currentBalance}) غير كافٍ للخصم.`);
    }
    if (nextBalance > 1_000_000_000) {
      throw new Error('الرصيد الجديد يتجاوز الحد المسموح به في قواعد اللعبة.');
    }

    tx.update(accRef, {
      balance: nextBalance,
      updatedAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
    tx.set(txRef, {
      id: txId,
      phone,
      type: params.txType,
      amount: delta,
      note: cleanNote,
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    });
    return { balanceAfter: nextBalance, duplicate: false };
  });
}

export async function setLegacyAccountBanned(
  db: Firestore,
  phone: string,
  banned: boolean
): Promise<void> {
  await updateDoc(doc(db, 'accounts', phone), {
    banned,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export async function updateLegacyAccountName(
  db: Firestore,
  phone: string,
  name: string
): Promise<void> {
  const cleanName = name.trim();
  if (cleanName.length < 1 || cleanName.length > 80) {
    throw new Error('الاسم يجب أن يكون بين 1 و80 حرفاً.');
  }
  await updateDoc(doc(db, 'accounts', phone), {
    name: cleanName,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteLegacyAccount(db: Firestore, phone: string): Promise<void> {
  if (phone === '1234') {
    throw new Error('لا يمكن حذف الحساب الرئيسي (1234) بحسب قواعد قاعدة البيانات.');
  }
  await deleteDoc(doc(db, 'accounts', phone));
}

export async function saveLegacyPlatformSettings(
  db: Firestore,
  settings: LegacyPlatformSettings
): Promise<void> {
  const cleanedDisabled = settings.disabledGames
    .map((g) => g.trim())
    .filter(Boolean)
    .slice(0, 12);
  const payload: Record<string, unknown> = {
    maintenanceMode: Boolean(settings.maintenanceMode),
    allowRegistration: Boolean(settings.allowRegistration),
    announcement: settings.announcement.trim().slice(0, 240),
    minDeposit: Math.min(1_000_000, Math.max(100, Number(settings.minDeposit) || 100)),
    minWithdraw: Math.min(10_000_000, Math.max(500, Number(settings.minWithdraw) || 500)),
    withdrawFeePct: Math.min(50, Math.max(0, Number(settings.withdrawFeePct) || 0)),
    weeklyPlanRatePct: Math.min(100, Math.max(1, Number(settings.weeklyPlanRatePct) || 1)),
    referralBonusPct: Math.min(50, Math.max(0, Number(settings.referralBonusPct) || 0)),
    crashMaxCap: Math.min(500, Math.max(2, Number(settings.crashMaxCap) || 2)),
    crashRigMode: settings.crashRigMode,
    disabledGames: cleanedDisabled,
    updatedAt: serverTimestamp(),
  };
  if (settings.appVersion && Number.isFinite(settings.appVersion)) {
    payload.appVersion = Math.min(1_000_000, Math.max(1, Math.round(settings.appVersion)));
  }
  await setDoc(doc(db, 'platform_settings', 'global'), payload, { merge: false });
}

export async function decideLegacyPaymentRequest(
  db: Firestore,
  params: {
    req: LegacyPaymentRequest;
    decision: 'approved' | 'rejected';
    adminNote: string;
    applyBalanceChange: boolean;
  }
): Promise<void> {
  const nowMs = Date.now();
  const reqRef = doc(db, 'payment_requests', params.req.id);
  const accRef = doc(db, 'accounts', params.req.phone);
  const txId = sanitizeDocId(`pay_${params.req.id}_${params.decision}`, 'pay');
  const txRef = doc(db, 'accounts', params.req.phone, 'transactions', txId);

  await runTransaction(db, async (tx) => {
    const reqSnap = await tx.get(reqRef);
    if (!reqSnap.exists()) throw new Error('الطلب غير موجود.');
    if (reqSnap.data().status !== 'pending') {
      throw new Error('تم اتخاذ قرار مسبقاً بشأن هذا الطلب.');
    }

    let delta = 0;
    if (params.applyBalanceChange) {
      if (params.req.kind === 'deposit' && params.decision === 'approved') {
        delta = Math.round(params.req.netAmount || params.req.amount);
      } else if (params.req.kind === 'withdraw' && params.decision === 'approved') {
        delta = -Math.round(params.req.amount);
      } else if (params.req.kind === 'withdraw' && params.decision === 'rejected') {
        delta = Math.round(params.req.amount);
      }
    }

    if (delta !== 0) {
      const accSnap = await tx.get(accRef);
      if (!accSnap.exists()) throw new Error('حساب اللاعب غير موجود.');
      const cur = Number(accSnap.data().balance ?? 0);
      const next = cur + delta;
      if (next < 0) throw new Error('رصيد اللاعب غير كافٍ للخصم.');
      tx.update(accRef, {
        balance: next,
        updatedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });
      tx.set(txRef, {
        id: txId,
        phone: params.req.phone,
        type: params.req.kind === 'deposit' ? 'deposit' : delta > 0 ? 'admin_adjust' : 'withdraw',
        amount: delta,
        note: (
          params.adminNote.trim() ||
          (params.decision === 'approved'
            ? `موافقة ${params.req.kind === 'deposit' ? 'إيداع' : 'سحب'}`
            : `رفض واسترداد سحب`)
        ).slice(0, 220),
        createdAtMs: nowMs,
        createdAt: serverTimestamp(),
      });
    }

    tx.update(reqRef, {
      status: params.decision,
      adminNote: params.adminNote.trim().slice(0, 200),
      decidedAt: nowMs,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function markLegacyOtpSent(db: Firestore, otpId: string): Promise<void> {
  await updateDoc(doc(db, 'otp_requests', otpId), {
    status: 'sent',
    updatedAt: serverTimestamp(),
  });
}

export async function deleteLegacyOtp(db: Firestore, otpId: string): Promise<void> {
  await deleteDoc(doc(db, 'otp_requests', otpId));
}

export async function upsertLegacyMatch(
  db: Firestore,
  match: Omit<LegacyMatch, 'teams' | 'id'> & { id?: string }
): Promise<string> {
  const id = sanitizeDocId(match.id ?? `m_${Date.now()}`, 'm');
  const home = match.home.trim().slice(0, 60);
  const away = match.away.trim().slice(0, 60);
  if (!home || !away) throw new Error('أدخل اسمَي الفريقين.');
  const clampOdd = (v: number) => Math.min(15, Math.max(1.05, Number(v) || 1.5));

  const payload: Record<string, unknown> = {
    id,
    group: match.group,
    home,
    away,
    teams: `${home} vs ${away}`.slice(0, 130),
    league: match.league.trim().slice(0, 80) || 'الدوري',
    score: match.score.trim().slice(0, 20),
    kickoffAt: Math.max(1, Number(match.kickoffAt) || Date.now()),
    durationMin: Math.min(180, Math.max(30, Number(match.durationMin) || 90)),
    lockMode: match.lockMode,
    oddHome: clampOdd(match.oddHome),
    oddDraw: clampOdd(match.oddDraw),
    oddAway: clampOdd(match.oddAway),
    oddOver2: clampOdd(match.oddOver2),
    oddUnder2: clampOdd(match.oddUnder2),
    updatedAt: serverTimestamp(),
  };
  if (match.resultWinner) payload.resultWinner = match.resultWinner;
  if (match.resultGoals) payload.resultGoals = match.resultGoals;
  if (typeof match.settledAt === 'number' && match.settledAt >= 0) payload.settledAt = match.settledAt;

  await setDoc(doc(db, 'matches', id), payload, { merge: false });
  return id;
}

export async function updateLegacyMatchFields(
  db: Firestore,
  matchId: string,
  fields: Partial<
    Pick<
      LegacyMatch,
      'lockMode' | 'score' | 'resultWinner' | 'resultGoals' | 'settledAt' | 'oddHome' | 'oddDraw' | 'oddAway'
    >
  >
): Promise<void> {
  await updateDoc(doc(db, 'matches', matchId), {
    ...fields,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteLegacyMatch(db: Firestore, matchId: string): Promise<void> {
  await deleteDoc(doc(db, 'matches', matchId));
}

export async function settleLegacyMatchBet(
  db: Firestore,
  params: { bet: LegacyMatchBet; outcome: 'won' | 'lost' | 'refunded'; payout: number }
): Promise<void> {
  const nowMs = Date.now();
  const betRef = doc(db, 'match_bets', params.bet.id);
  const accRef = doc(db, 'accounts', params.bet.phone);
  const txId = sanitizeDocId(`bet_${params.bet.id}_${params.outcome}`, 'bet');
  const txRef = doc(db, 'accounts', params.bet.phone, 'transactions', txId);

  const creditAmount =
    params.outcome === 'won'
      ? Math.max(0, Math.round(params.payout))
      : params.outcome === 'refunded'
        ? Math.max(0, Math.round(params.bet.stake))
        : 0;

  await runTransaction(db, async (tx) => {
    const betSnap = await tx.get(betRef);
    if (!betSnap.exists()) throw new Error('التذكرة غير موجودة.');
    if (betSnap.data().status !== 'pending') {
      throw new Error('تمت تسوية هذه التذكرة مسبقاً.');
    }
    if (creditAmount > 0) {
      const accSnap = await tx.get(accRef);
      if (!accSnap.exists()) throw new Error('حساب اللاعب غير موجود.');
      const nextBal = Number(accSnap.data().balance ?? 0) + creditAmount;
      tx.update(accRef, {
        balance: nextBal,
        updatedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });
      tx.set(txRef, {
        id: txId,
        phone: params.bet.phone,
        type: params.outcome === 'won' ? 'win' : 'admin_adjust',
        amount: creditAmount,
        note: (
          params.outcome === 'won'
            ? `فوز تذكرة مباريات (${params.bet.id})`
            : `استرداد تذكرة مباريات (${params.bet.id})`
        ).slice(0, 220),
        createdAtMs: nowMs,
        createdAt: serverTimestamp(),
      });
    }
    tx.update(betRef, {
      status: params.outcome,
      payout: creditAmount,
      settledAt: nowMs,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function deleteLegacyReferral(db: Firestore, refId: string): Promise<void> {
  await deleteDoc(doc(db, 'referrals', refId));
}
