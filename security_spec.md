# ASTRA AI 6 — Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: Any path not explicitly matched under `/databases/{database}/documents` is rejected.
2. **Verified Identity & Ownership**: All user data lives under `/users/{userId}/...`. Every read and write requires `request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId` and `ownerId == request.auth.uid`.
3. **PII Isolation**: User email, displayName, and photoURL are stored exclusively under `/users/{userId}/profile/private` with strict `isOwner(userId)` reads (never readable by other signed-in users).
4. **Path ID Poisoning Guard**: All document IDs (`userId`, `conversationId`, `projectId`, `assetId`, `researchId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars. Profile document ID must strictly equal `'private'`.
5. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` cannot change after creation; `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
6. **Strict Schema & No Shadow Fields**: Every create enforces `hasAll` + `hasOnly`; every update enforces `isValid[Entity](incoming())` AND action-scoped `affectedKeys().hasOnly(...)`.
7. **Bounded Arrays & Strings**: Every `string` enforces explicit `.size()` bounds; `messages` array is capped at `<= 120` items with map shape checks.
8. **Terminal State Locking**: Once a `ResearchReportDoc` reaches `status == 'completed'` or `status == 'failed'`, no update can change `status` or `reportText`.
9. **Query Enforcer**: `list` rules evaluate `resource.data.ownerId == request.auth.uid` directly without extra `get()` lookups.

## 2. The "Dirty Dozen" Attack Payloads (Must All Yield `PERMISSION_DENIED`)
1. **Unauthenticated Create**: Creating `/users/u1/conversations/conv_1` with `request.auth == null`.
2. **Unverified Email Bypass**: Creating `/users/u1/profile/private` when `request.auth.token.email_verified == false`.
3. **Cross-User PII Read**: Reading `/users/victim_uid/profile/private` as `attacker_uid`.
4. **Identity Spoofing on Create**: Creating `/users/attacker_uid/conversations/c1` with `ownerId: "victim_uid"`.
5. **Shadow Field Injection ("Ghost Field")**: Creating `/users/u1/profile/private` with extra field `isAdmin: true` or `role: "superuser"`.
6. **Path ID Poisoning**: Creating `/users/u1/projects/bad$id..with..150chars...` exceeding 128 chars or failing regex.
7. **Timestamp Forgery on Create**: Creating `/users/u1/projects/p1` with `createdAt` set to a stale client timestamp instead of `request.time`.
8. **Immortal Field Mutation on Update**: Updating `/users/u1/conversations/c1` to modify `ownerId` or `createdAt`.
9. **Value Poisoning on Update**: Updating `/users/u1/profile/private` `theme` to `"neon_hacker"` (not in `['dark', 'light']`) or `displayName` > 100 chars.
10. **Array Exhaustion**: Writing `messages` array with `> 120` entries in `/users/u1/conversations/c1`.
11. **Terminal State Overwrite**: Updating `/users/u1/research/r1` when `existing().status == 'completed'` to reset `status: 'in_progress'` or tamper `reportText`.
12. **Blanket List Scraping**: Listing `/users/victim_uid/conversations` as `attacker_uid` or querying documents whose `ownerId != request.auth.uid`.
