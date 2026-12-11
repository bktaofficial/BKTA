// Phase 0 Security Test Specification for BKTA Firestore Rules
// Verifies all "Dirty Dozen" adversarial payloads are rejected by firestore.rules.

export interface DirtyDozenCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  actor: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Privilege Escalation on User Create',
    collectionPath: '/users/attacker_uid',
    operation: 'create',
    actor: 'unprivileged_user',
    payload: { uid: 'attacker_uid', displayName: 'Mallory', email: 'm@example.com', portalRole: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Self-Granting Staff Role',
    collectionPath: '/staff_roles/attacker_uid',
    operation: 'create',
    actor: 'unprivileged_user',
    payload: { uid: 'attacker_uid', role: 'accounts_manager', active: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Admin Spoof',
    collectionPath: '/admins/spoof_uid',
    operation: 'create',
    actor: 'unverified_email_user',
    payload: { uid: 'spoof_uid', email: 'bushrakhantalentagency@gmail.com', label: 'Fake Owner' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Accounts Manager Reading CNIC PII',
    collectionPath: '/artists/artist_1/private/pii',
    operation: 'get',
    actor: 'accounts_manager',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Peer Artist Reading Another Artist PII',
    collectionPath: '/artists/artist_2/private/pii',
    operation: 'get',
    actor: 'artist_1_uid',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow Field Injection on Artist Create',
    collectionPath: '/artists/artist_1',
    operation: 'create',
    actor: 'artist_1_uid',
    payload: { uid: 'artist_1_uid', fullName: 'Ali', isSuperVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Artist Tampering With Rating or Verification',
    collectionPath: '/artists/artist_1',
    operation: 'update',
    actor: 'artist_1_uid',
    payload: { rating: 5, verificationStatus: 'verified', experienceTier: 'Senior' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'ID Poisoning Attack',
    collectionPath: `/artists/${'x'.repeat(200)}`,
    operation: 'create',
    actor: 'artist_1_uid',
    payload: { uid: 'artist_1_uid', fullName: 'Poison' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    collectionPath: '/transactions/tx_1',
    operation: 'create',
    actor: 'accounts_manager',
    payload: { txRef: 'TX-1', createdAt: '2020-01-01T00:00:00Z', amountPkr: 999999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Orphaned Assignment Write',
    collectionPath: '/projects/nonexistent_proj/assignments/assign_1',
    operation: 'create',
    actor: 'casting_manager',
    payload: { projectId: 'nonexistent_proj', artistUid: 'artist_1_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Post-Closure Project Mutation',
    collectionPath: '/projects/closed_proj_1',
    operation: 'update',
    actor: 'casting_manager',
    payload: { artistRatePkr: 100 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Blanket Transaction List Scraping',
    collectionPath: '/transactions',
    operation: 'list',
    actor: 'artist_1_uid',
    expected: 'PERMISSION_DENIED',
  },
];
