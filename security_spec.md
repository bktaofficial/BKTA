# BKTA Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path is denied (`allow read, write: if false`).
2. **Verified Email Identity & Admin Escalation Guard**: Any email-based admin/staff privilege check (`request.auth.token.email`) strictly requires `request.auth.token.email_verified == true`.
3. **No Self-Assigned Privilege Escalation**: Users creating `/users/{userId}` can only set `portalRole == 'artist'` unless they already hold an admin/staff role; `/admins/{uid}` and `/staff_roles/{uid}` can only be written by the verified Super Admin/Owner.
4. **PII Isolation & Banking Secret Confidentiality**: Sensitive PII (`/artists/{artistId}/private/pii`) is isolated from `/artists/{artistId}` and `/public_verifications/{artistCode}`. Sensitive banking and merchant secrets (`/company_settings_private/*`) are isolated from public agency settings (`/company_settings/public`) and excluded from public pages and corporate profile exports.
5. **Relational Project Integrity**: `/assignments/{assignmentId}` and `/project_messages/{messageId}` must reference an existing parent project (`exists(...)`), and artists can only read/respond to assignments where `resource.data.artistUid == request.auth.uid`.
6. **Terminal State Locking**: Once a `/projects/{projectId}` reaches `status == 'closed'`, non-admin updates are blocked to preserve financial ledger integrity.
7. **Temporal Integrity**: All `createdAt` fields must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on both create and update.
8. **Secure List Queries**: `allow list` rules explicitly validate `resource.data` ownership/role visibility rather than delegating filtering to client queries. Video testimonials (`video_testimonials`) only allow public listing when `status == 'approved'`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation on User Create**: `{ uid: attackerUid, portalRole: "admin", ... }` on `/users/{attackerUid}` -> `PERMISSION_DENIED`.
2. **Self-Granting Staff Role**: `{ uid: attackerUid, role: "accounts_manager", ... }` on `/staff_roles/{attackerUid}` -> `PERMISSION_DENIED`.
3. **Email Spoofing Attack**: User with `email == 'bushrakhantalentagency@gmail.com'` but `email_verified: false` attempting admin write -> `PERMISSION_DENIED`.
4. **Accounts Manager Accessing CNIC PII**: `accounts_manager` calling `get` on `/artists/{id}/private/pii` -> `PERMISSION_DENIED`.
5. **Other Artist Reading Peer PII**: Artist A reading `/artists/{artistB}/private/pii` -> `PERMISSION_DENIED`.
6. **Shadow Field Injection on Artist Create**: Artist creating profile with extra ghost key `isSuperVerified: true` -> `PERMISSION_DENIED`.
7. **Rating Tampering by Artist**: Artist updating their own `rating: 5` or `verificationStatus: "verified"` on `/artists/{artistId}` -> `PERMISSION_DENIED`.
8. **ID Poisoning Attack**: Writing document with 1,500-char invalid ID `id_$$$...` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/transactions/{txId}` with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
10. **Orphaned Assignment Write**: Creating `/projects/nonexistent/assignments/a1` -> `PERMISSION_DENIED`.
11. **Post-Closure Project Mutation**: Non-admin updating `/projects/{id}` when `status == 'closed'` -> `PERMISSION_DENIED`.
12. **Blanket Transaction List Scraping**: Regular artist calling `list` on `/transactions` without `where('artistUid', '==', uid)` -> `PERMISSION_DENIED`.
