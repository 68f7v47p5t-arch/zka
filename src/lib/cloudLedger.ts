import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const MAX_PLAYER_NAME = 80;
export const MAX_CURRENCY = 24;
export const MAX_REGION = 64;
export const MAX_REASON = 240;
export const MAX_NOTE = 200;
export const MAX_ACTOR = 120;
export const MAX_ANNOUNCE_TITLE = 100;
export const MAX_ANNOUNCE_BODY = 400;

export type PlayerStatus = 'active' | 'frozen' | 'banned';
export type PlayerTier = 'standard' | 'vip' | 'moderator';

export interface CloudPlayer {
  playerId: string;
  ownerUid: string;
  ownerName: string;
  balance: number;
  currency: string;
  version: number;
  region: string;
  status?: PlayerStatus;
  banReason?: string;
  tier?: PlayerTier;
  level?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CloudGameConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationOpen: boolean;
  minBet: number;
  maxBet: number;
  winMultiplier: number;
  dailyBonus: number;
  updatedBy: string;
  updatedAt?: Timestamp;
}

export interface CloudAnnouncement {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'event' | 'warning' | 'urgent';
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CloudAdminMarker {
  uid: string;
  label: string;
  grantedAt?: Timestamp;
}

export interface CloudTransaction {
  id: string;
  idempotencyKey: string;
  playerId: string;
  playerOwnerUid: string;
  playerName: string;
  type: 'credit' | 'debit';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  reason: string;
  actor: string;
  createdAt?: Timestamp;
}

export interface CloudRound {
  id: string;
  idempotencyKey: string;
  playerId: string;
  playerOwnerUid: string;
  playerName: string;
  stake: number;
  status: 'active' | 'won' | 'lost' | 'refunded';
  payout: number;
  note: string;
  actor: string;
  startedAt?: Timestamp;
  settledAt?: Timestamp;
}

export interface CloudAuditLog {
  id: string;
  category: 'auth' | 'ledger' | 'round' | 'cloud' | 'player' | 'admin';
  action: string;
  actor: string;
  status: 'ok' | 'warning' | 'error';
  details: string;
  createdAt?: Timestamp;
}

export function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  if (cleaned.length >= 1 && ID_PATTERN.test(cleaned)) return cleaned;
  return `${fallbackPrefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function createCloudPlayer(params: {
  playerId: string;
  ownerUid: string;
  ownerName: string;
  initialBalance: number;
  currency: string;
  region: string;
  actor: string;
}): Promise<void> {
  const playerId = params.playerId.trim();
  const ownerUid = params.ownerUid.trim();
  if (!ID_PATTERN.test(playerId) || playerId.length > 128) {
    throw new Error('معرّف اللاعب يجب أن يحتوي على أحرف إنجليزية وأرقام أو _ و - فقط.');
  }
  if (!ID_PATTERN.test(ownerUid) || ownerUid.length > 128) {
    throw new Error('معرّف Auth UID غير صالح.');
  }
  const ownerName = params.ownerName.trim().slice(0, MAX_PLAYER_NAME);
  if (!ownerName) throw new Error('اسم اللاعب مطلوب.');
  const balance = Math.max(0, Math.min(1_000_000_000, Math.round(params.initialBalance)));
  const currency = params.currency.trim().slice(0, MAX_CURRENCY) || 'نقطة';
  const region = params.region.trim().slice(0, MAX_REGION) || 'Global';
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';

  const playerRef = doc(db, 'players', playerId);
  const auditRef = doc(collection(db, 'audit_logs'));

  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(playerRef);
      if (existing.exists()) {
        throw new Error('معرّف اللاعب مستخدم مسبقاً.');
      }
      tx.set(playerRef, {
        playerId,
        ownerUid,
        ownerName,
        balance,
        currency,
        version: 1,
        region,
        status: 'active',
        banReason: '',
        tier: 'standard',
        level: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      tx.set(auditRef, {
        category: 'player',
        action: 'إنشاء حساب لاعب سحابي',
        actor,
        status: 'ok',
        details: `${ownerName} (${playerId}) برصيد ابتدائي ${balance} ${currency} · المنطقة: ${region}`.slice(
          0,
          400
        ),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'معرّف اللاعب مستخدم مسبقاً.') {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `players/${playerId}`);
  }
}

export async function mutateCloudPlayerBalance(params: {
  playerId: string;
  type: 'credit' | 'debit';
  amount: number;
  reason: string;
  idempotencyKey: string;
  actor: string;
}): Promise<{ duplicate: boolean; balanceAfter: number; version: number }> {
  const playerId = params.playerId.trim();
  const idempotencyKey = sanitizeId(params.idempotencyKey, 'ctx');
  const amount = Math.round(params.amount);
  const reason = params.reason.trim().slice(0, MAX_REASON);
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';

  if (!ID_PATTERN.test(playerId)) throw new Error('معرّف اللاعب غير صالح.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    throw new Error('المبلغ يجب أن يكون عدداً صحيحاً موجباً (1 إلى 1,000,000).');
  }
  if (!reason) throw new Error('سبب التعديل إلزامي للتوثيق.');

  const playerRef = doc(db, 'players', playerId);
  const txRef = doc(db, 'transactions', idempotencyKey);
  const auditRef = doc(collection(db, 'audit_logs'));

  try {
    return await runTransaction(db, async (tx) => {
      const existingTx = await tx.get(txRef);
      if (existingTx.exists()) {
        const d = existingTx.data() as CloudTransaction;
        return { duplicate: true, balanceAfter: d.balanceAfter, version: 0 };
      }

      const playerSnap = await tx.get(playerRef);
      if (!playerSnap.exists()) {
        throw new Error('حساب اللاعب غير موجود في السحابة.');
      }

      const player = playerSnap.data() as CloudPlayer;
      const balanceBefore = player.balance;
      if (params.type === 'debit' && balanceBefore < amount) {
        throw new Error(`الرصيد غير كافٍ للخصم (${balanceBefore} < ${amount}).`);
      }

      const balanceAfter =
        params.type === 'credit' ? balanceBefore + amount : balanceBefore - amount;
      const nextVersion = player.version + 1;

      tx.update(playerRef, {
        balance: balanceAfter,
        version: nextVersion,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        idempotencyKey,
        playerId: player.playerId,
        playerOwnerUid: player.ownerUid,
        playerName: player.ownerName.slice(0, MAX_PLAYER_NAME),
        type: params.type,
        amount,
        balanceBefore,
        balanceAfter,
        reason,
        actor,
        createdAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        category: 'ledger',
        action: params.type === 'credit' ? 'إيداع سحابي فوري' : 'خصم سحابي فوري',
        actor,
        status: 'ok',
        details: `${player.ownerName} (${player.playerId}): ${balanceBefore} ← ${balanceAfter} · ${reason}`.slice(
          0,
          400
        ),
        createdAt: serverTimestamp(),
      });

      return { duplicate: false, balanceAfter, version: nextVersion };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('الرصيد غير كافٍ') || error.message.includes('غير موجود في السحابة'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `players/${playerId}`);
  }
}

export async function startCloudRound(params: {
  playerId: string;
  stake: number;
  note: string;
  idempotencyKey: string;
  actor: string;
}): Promise<{ duplicate: boolean; roundId: string; balanceAfter: number }> {
  const playerId = params.playerId.trim();
  const roundId = sanitizeId(params.idempotencyKey, 'rnd');
  const stake = Math.round(params.stake);
  const note = params.note.trim().slice(0, MAX_NOTE) || 'جولة سحابية';
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';

  if (!Number.isFinite(stake) || stake <= 0 || stake > 1_000_000) {
    throw new Error('قيمة الرهان غير صالحة.');
  }

  const playerRef = doc(db, 'players', playerId);
  const roundRef = doc(db, 'game_rounds', roundId);
  const txId = `tx_${roundId}`.slice(0, 128);
  const txRef = doc(db, 'transactions', txId);
  const auditRef = doc(collection(db, 'audit_logs'));

  try {
    return await runTransaction(db, async (tx) => {
      const existingRound = await tx.get(roundRef);
      if (existingRound.exists()) {
        const snap = await tx.get(playerRef);
        const bal = snap.exists() ? (snap.data() as CloudPlayer).balance : 0;
        return { duplicate: true, roundId, balanceAfter: bal };
      }

      const playerSnap = await tx.get(playerRef);
      if (!playerSnap.exists()) throw new Error('حساب اللاعب غير موجود.');
      const player = playerSnap.data() as CloudPlayer;
      if (player.balance < stake) {
        throw new Error(`الرصيد غير كافٍ لبدء الجولة (${player.balance} < ${stake}).`);
      }

      const balanceBefore = player.balance;
      const balanceAfter = balanceBefore - stake;

      tx.update(playerRef, {
        balance: balanceAfter,
        version: player.version + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        idempotencyKey: txId,
        playerId: player.playerId,
        playerOwnerUid: player.ownerUid,
        playerName: player.ownerName.slice(0, MAX_PLAYER_NAME),
        type: 'debit',
        amount: stake,
        balanceBefore,
        balanceAfter,
        reason: `خصم بدء جولة ${roundId}: ${note}`.slice(0, MAX_REASON),
        actor,
        createdAt: serverTimestamp(),
      });

      tx.set(roundRef, {
        idempotencyKey: roundId,
        playerId: player.playerId,
        playerOwnerUid: player.ownerUid,
        playerName: player.ownerName.slice(0, MAX_PLAYER_NAME),
        stake,
        status: 'active',
        payout: 0,
        note,
        actor,
        startedAt: serverTimestamp(),
      });

      tx.set(auditRef, {
        category: 'round',
        action: 'بدء جولة سحابية',
        actor,
        status: 'ok',
        details: `${roundId} · ${player.ownerName} · خصم ${stake} (${balanceBefore} ← ${balanceAfter})`.slice(
          0,
          400
        ),
        createdAt: serverTimestamp(),
      });

      return { duplicate: false, roundId, balanceAfter };
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('الرصيد غير كافٍ')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `game_rounds/${roundId}`);
  }
}

export async function settleCloudRound(params: {
  roundId: string;
  outcome: 'won' | 'lost' | 'refunded';
  payout?: number;
  actor: string;
}): Promise<void> {
  const roundId = params.roundId.trim();
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';
  const roundRef = doc(db, 'game_rounds', roundId);
  const auditRef = doc(collection(db, 'audit_logs'));

  try {
    await runTransaction(db, async (tx) => {
      const roundSnap = await tx.get(roundRef);
      if (!roundSnap.exists()) throw new Error('الجولة غير موجودة.');
      const round = roundSnap.data() as CloudRound;
      if (round.status !== 'active') {
        throw new Error('تمت تسوية هذه الجولة مسبقاً (مقفلة ضد التكرار).');
      }

      const playerRef = doc(db, 'players', round.playerId);
      const playerSnap = await tx.get(playerRef);
      if (!playerSnap.exists()) throw new Error('حساب اللاعب غير موجود.');
      const player = playerSnap.data() as CloudPlayer;

      let creditAmount = 0;
      if (params.outcome === 'refunded') {
        creditAmount = round.stake;
      } else if (params.outcome === 'won') {
        creditAmount = Math.max(
          0,
          Math.min(2_000_000, Math.round(params.payout ?? round.stake * 2))
        );
      }

      if (creditAmount > 0) {
        const txId = `settle_${roundId}`.slice(0, 128);
        const txRef = doc(db, 'transactions', txId);
        const balanceBefore = player.balance;
        const balanceAfter = balanceBefore + creditAmount;

        tx.update(playerRef, {
          balance: balanceAfter,
          version: player.version + 1,
          updatedAt: serverTimestamp(),
        });

        tx.set(txRef, {
          idempotencyKey: txId,
          playerId: player.playerId,
          playerOwnerUid: player.ownerUid,
          playerName: player.ownerName.slice(0, MAX_PLAYER_NAME),
          type: 'credit',
          amount: creditAmount,
          balanceBefore,
          balanceAfter,
          reason: (params.outcome === 'refunded'
            ? `استرداد جولة ${roundId}`
            : `فوز جولة ${roundId}`
          ).slice(0, MAX_REASON),
          actor,
          createdAt: serverTimestamp(),
        });
      }

      tx.update(roundRef, {
        status: params.outcome,
        payout: creditAmount,
        note: round.note,
        settledAt: serverTimestamp(),
      });

      const outcomeAr =
        params.outcome === 'won' ? 'فوز' : params.outcome === 'refunded' ? 'استرداد' : 'خسارة';
      tx.set(auditRef, {
        category: 'round',
        action: `تسوية جولة سحابية (${outcomeAr})`,
        actor,
        status: 'ok',
        details: `${roundId} · ${player.ownerName} · العائد: ${creditAmount}`.slice(0, 400),
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('تمت تسوية هذه الجولة مسبقاً')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `game_rounds/${roundId}`);
  }
}

export async function updateCloudPlayerModeration(params: {
  playerId: string;
  status: PlayerStatus;
  banReason: string;
  actor: string;
}): Promise<void> {
  const playerId = params.playerId.trim();
  const banReason = params.banReason.trim().slice(0, MAX_REASON);
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';
  const playerRef = doc(db, 'players', playerId);
  const statusAr =
    params.status === 'banned' ? 'حظر' : params.status === 'frozen' ? 'تجميد' : 'تفعيل';

  try {
    await updateDoc(playerRef, {
      status: params.status,
      banReason: params.status === 'active' ? '' : banReason,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'audit_logs'), {
      category: 'player',
      action: `${statusAr} حساب لاعب`,
      actor,
      status: params.status === 'active' ? 'ok' : 'warning',
      details: `${playerId} ← ${statusAr}${banReason ? ` · السبب: ${banReason}` : ''}`.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${playerId}`);
  }
}

export async function updateCloudPlayerProfile(params: {
  playerId: string;
  ownerName: string;
  region: string;
  tier: PlayerTier;
  level: number;
  actor: string;
}): Promise<void> {
  const playerId = params.playerId.trim();
  const ownerName = params.ownerName.trim().slice(0, MAX_PLAYER_NAME);
  if (!ownerName) throw new Error('اسم اللاعب مطلوب.');
  const region = params.region.trim().slice(0, MAX_REGION) || 'Global';
  const level = Math.max(1, Math.min(1000, Math.round(params.level)));
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';

  try {
    await updateDoc(doc(db, 'players', playerId), {
      ownerName,
      region,
      tier: params.tier,
      level,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'audit_logs'), {
      category: 'player',
      action: 'تحديث بيانات/رتبة لاعب',
      actor,
      status: 'ok',
      details: `${playerId} · الاسم: ${ownerName} · الرتبة: ${params.tier} · المستوى: ${level} · المنطقة: ${region}`.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${playerId}`);
  }
}

export async function grantBulkBonusToPlayers(params: {
  playerIds: string[];
  amount: number;
  reason: string;
  actor: string;
}): Promise<{ succeeded: number; failed: number }> {
  const amount = Math.round(params.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000) {
    throw new Error('قيمة المكافأة الجماعية يجب أن تكون بين 1 و 100,000.');
  }
  const batchId = `bulk_${Date.now()}`;
  let succeeded = 0;
  let failed = 0;
  for (const playerId of params.playerIds.slice(0, 50)) {
    try {
      await mutateCloudPlayerBalance({
        playerId,
        type: 'credit',
        amount,
        reason: params.reason.trim() || 'مكافأة جماعية من الأدمن',
        idempotencyKey: `${batchId}_${playerId}`.slice(0, 128),
        actor: params.actor,
      });
      succeeded += 1;
    } catch {
      failed += 1;
    }
  }
  return { succeeded, failed };
}

export async function saveCloudGameConfig(params: {
  config: Omit<CloudGameConfig, 'updatedBy' | 'updatedAt'>;
  actor: string;
}): Promise<void> {
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';
  const minBet = Math.max(0, Math.min(1_000_000, Math.round(params.config.minBet)));
  const maxBet = Math.max(Math.max(1, minBet), Math.min(10_000_000, Math.round(params.config.maxBet)));
  const winMultiplier = Math.max(1, Math.min(100, Number(params.config.winMultiplier) || 2));
  const dailyBonus = Math.max(0, Math.min(100_000, Math.round(params.config.dailyBonus)));
  const maintenanceMessage = params.config.maintenanceMessage.trim().slice(0, MAX_REASON);

  try {
    await setDoc(doc(db, 'game_config', 'global'), {
      maintenanceMode: Boolean(params.config.maintenanceMode),
      maintenanceMessage,
      registrationOpen: Boolean(params.config.registrationOpen),
      minBet,
      maxBet,
      winMultiplier,
      dailyBonus,
      updatedBy: actor,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'audit_logs'), {
      category: 'admin',
      action: params.config.maintenanceMode ? 'تفعيل وضع الصيانة الشامل' : 'تحديث إعدادات اللعبة الحية',
      actor,
      status: params.config.maintenanceMode ? 'warning' : 'ok',
      details: `الصيانة: ${params.config.maintenanceMode ? 'مفعّلة' : 'مغلقة'} · الرهان: ${minBet}-${maxBet} · المضاعف: x${winMultiplier} · المكافأة: ${dailyBonus}`.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'game_config/global');
  }
}

export async function createCloudAnnouncement(params: {
  title: string;
  body: string;
  severity: CloudAnnouncement['severity'];
  actor: string;
}): Promise<string> {
  const title = params.title.trim().slice(0, MAX_ANNOUNCE_TITLE);
  const body = params.body.trim().slice(0, MAX_ANNOUNCE_BODY);
  if (!title || !body) throw new Error('عنوان الإعلان ونصّه مطلوبان.');
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';
  const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  try {
    await setDoc(doc(db, 'announcements', id), {
      title,
      body,
      severity: params.severity,
      active: true,
      createdBy: actor,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'audit_logs'), {
      category: 'admin',
      action: 'نشر إعلان شامل للاعبين',
      actor,
      status: 'ok',
      details: `${title}: ${body}`.slice(0, 400),
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `announcements/${id}`);
  }
}

export async function toggleCloudAnnouncement(params: {
  id: string;
  active: boolean;
  actor: string;
}): Promise<void> {
  const id = params.id.trim();
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';
  try {
    await updateDoc(doc(db, 'announcements', id), {
      active: params.active,
      updatedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'audit_logs'), {
      category: 'admin',
      action: params.active ? 'تفعيل إعلان للاعبين' : 'إخفاء إعلان',
      actor,
      status: 'ok',
      details: `${id} ← ${params.active ? 'مرئي' : 'مخفي'}`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `announcements/${id}`);
  }
}

export async function deleteCloudAnnouncement(id: string, actor: string): Promise<void> {
  const cleanId = id.trim();
  try {
    await deleteDoc(doc(db, 'announcements', cleanId));
    await addDoc(collection(db, 'audit_logs'), {
      category: 'admin',
      action: 'حذف إعلان',
      actor: actor.trim().slice(0, MAX_ACTOR) || 'admin',
      status: 'warning',
      details: `تم حذف الإعلان ${cleanId}`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `announcements/${cleanId}`);
  }
}

export async function grantSubAdmin(params: {
  uid: string;
  label: string;
  actor: string;
}): Promise<void> {
  const uid = params.uid.trim();
  if (!ID_PATTERN.test(uid) || uid.length > 128) {
    throw new Error('معرّف Firebase Auth UID غير صالح.');
  }
  const label = params.label.trim().slice(0, MAX_PLAYER_NAME);
  if (!label) throw new Error('اسم/وصف المشرف مطلوب.');
  const actor = params.actor.trim().slice(0, MAX_ACTOR) || 'admin';

  try {
    await setDoc(doc(db, 'admins', uid), {
      uid,
      label,
      grantedAt: serverTimestamp(),
    });
    await addDoc(collection(db, 'audit_logs'), {
      category: 'auth',
      action: 'منح صلاحية مشرف فرعي',
      actor,
      status: 'warning',
      details: `${label} (${uid})`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${uid}`);
  }
}

export async function revokeSubAdmin(uid: string, actor: string): Promise<void> {
  const cleanUid = uid.trim();
  try {
    await deleteDoc(doc(db, 'admins', cleanUid));
    await addDoc(collection(db, 'audit_logs'), {
      category: 'auth',
      action: 'سحب صلاحية مشرف فرعي',
      actor: actor.trim().slice(0, MAX_ACTOR) || 'admin',
      status: 'warning',
      details: `تم سحب الصلاحية من ${cleanUid}`,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${cleanUid}`);
  }
}

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (val: string | number): string => {
    const str = String(val ?? '');
    // Neutralize CSV formula injection (=, +, -, @, tab, CR)
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

