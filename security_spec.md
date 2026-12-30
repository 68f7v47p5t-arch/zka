# Security Specification — Nawat Studio Cloud Game Sync (Firestore)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path or operation MUST return `PERMISSION_DENIED`.
2. **No PII in Game Collections**: `players/{playerId}` stores zero email, phone, or address fields.
3. **Admin-Only Balance Authority**: Only verified admins (`request.auth.token.email == 'ahmedhussam077@gmail.com' && request.auth.token.email_verified == true` or `exists(/databases/$(database)/documents/admins/$(request.auth.uid))`) may create/update player balances, adjust `version`, start/settle rounds, or read/write `audit_logs`.
4. **Cross-Region Scoped Read**: A signed-in verified player may `get` or `list` ONLY their own `players`, `transactions`, and `game_rounds` documents (`resource.data.ownerUid == request.auth.uid` / `resource.data.playerOwnerUid == request.auth.uid`).
5. **Immutable Ledger & Audit**: `transactions` and `audit_logs` NEVER allow `update` or `delete`.
6. **Atomicity & Idempotency**: Every `transactions/{txId}` creation requires `txId == incoming().idempotencyKey`, verifies `exists(/players/$(playerId))`, and enforces `getAfter(/players/$(playerId)).data.balance == incoming().balanceAfter`.
7. **Terminal State Lock**: Once `game_rounds/{roundId}.status` becomes `won`, `lost`, or `refunded`, non-admin updates are strictly impossible.
8. **Temporal Integrity**: All `createdAt`, `updatedAt`, `grantedAt`, and `startedAt` fields MUST equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated read of `/players/p1`**: Missing `request.auth`.
2. **Cross-player read**: Player A attempts `get /players/playerB` where `ownerUid != PlayerA.uid`.
3. **Blanket list scraping**: Player A runs `list /players` without `where('ownerUid', '==', PlayerA.uid)`.
4. **Self-credit attack**: Player A updates `/players/playerA` with `{ balance: 999999 }`.
5. **Shadow field injection**: Admin creates `/players/p1` with extra ghost field `{ isVerified: true }`.
6. **Negative balance poisoning**: Admin sets `balance: -50` on `/players/p1`.
7. **ID poisoning**: Document ID longer than 128 chars or containing spaces/`$`.
8. **Email spoofing**: User with `email: 'ahmedhussam077@gmail.com'` and `email_verified: false` calls `create /transactions/t1`.
9. **Orphaned transaction**: Creating `/transactions/t99` referencing non-existent `playerId: 'ghost_999'`.
10. **Non-atomic transaction spoof**: Creating `/transactions/t2` where `balanceAfter` does not match `getAfter(/players/p1).data.balance`.
11. **Double settlement**: Updating `/game_rounds/r1` after `status` is already `'won'`.
12. **Client timestamp forgery**: Creating `/audit_logs/a1` with `createdAt: '2020-01-01T00:00:00Z'` instead of `request.time`.
