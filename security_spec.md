# Security Specification & Threat Model

## 1. Data Invariants
1. **PII Isolation (`/users/{userId}`)**: Email addresses are stored solely in `/users/{userId}` and are strictly readable and writable only by the authenticated owner (`request.auth.uid == userId` and `email_verified == true`). No `list` permission is granted on `/users`.
2. **Online Player Presence (`/players/{playerId}`)**: Only the owning verified user (`request.auth.uid == playerId`) may create or update their presence document, `uid` must equal `request.auth.uid`, `displayName` must be 1–24 chars, `status` must be one of `lobby`, `hosting`, `in-game`, and `lastSeen` must equal `request.time`. Listing `/players` requires `resource.data.online == true`.
3. **Server Ownership & Integrity (`/servers/{serverId}`)**:
   - Creating a server requires `request.auth.token.email_verified == true`, `ownerUid == request.auth.uid`, `id == serverId`, valid 4–6 char uppercase alphanumeric `code`, `maxPlayers` in `[2, 16]`, `playerCount` in `[0, maxPlayers]`, and server-enforced `createdAt == updatedAt == lastHeartbeat == request.time`.
   - Updating or deleting a server is restricted strictly to `existing().ownerUid == request.auth.uid`.
   - `ownerUid`, `ownerId`, `code`, `id`, and `createdAt` are immutable once created.
   - `list` on `/servers` requires `isSignedIn() && resource.data.maxPlayers >= 2` (no blanket `list`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Identity Spoofing on User Create**: Creating `/users/victim_uid` while signed in as `attacker_uid`.
2. **Unverified Email Write**: Creating `/players/attacker_uid` with `email_verified == false`.
3. **PII Cross-Read**: Calling `get` on `/users/victim_uid` while signed in as `attacker_uid`.
4. **Users Collection Scrape**: Calling `list` on `/users`.
5. **Shadow / Ghost Field on Player Create**: Creating `/players/attacker_uid` with extra field `isAdmin: true`.
6. **Presence Spoofing on Update**: Updating `/players/victim_uid` while signed in as `attacker_uid`.
7. **Timestamp Forgery on Server Create**: Creating `/servers/srv1` with client-supplied `createdAt: Timestamp.fromMillis(1000)` instead of `serverTimestamp()`.
8. **Server Ownership Hijack**: Creating `/servers/srv2` with `ownerUid: "victim_uid"` while signed in as `attacker_uid`.
9. **Unauthorized Server Deletion**: Deleting `/servers/victim_srv` while signed in as `attacker_uid`.
10. **Immutable Field Mutation**: Updating `/servers/my_srv` to alter `ownerUid` or `createdAt`.
11. **Value/Size Poisoning**: Creating `/servers/srv3` with a 500-char `name` or `maxPlayers: 999`.
12. **Blanket Query Bypass**: Calling `list` on `/players` without `where('online', '==', true)` or on `/servers` without `where('maxPlayers', '>=', 2)`.
