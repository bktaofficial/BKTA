import { type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  BKTA_AGENCY_INFO,
  type ArtistProfile,
  type StaffRoleRecord,
} from '../types/bkta';

export type PortalTarget = 'artist' | 'staff' | 'admin' | 'production';

export interface ResolvedSessionContext {
  user: User;
  isSuperAdmin: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  staffRole: StaffRoleRecord | null;
  artistProfile: ArtistProfile | null;
}

const inFlightSessionResolutions = new Map<string, Promise<ResolvedSessionContext>>();

export const SUPER_ADMIN_EMAILS = new Set([
  BKTA_AGENCY_INFO.superAdminEmail.toLowerCase(),
]);

export function isSuperAdminEmail(email?: string | null, emailVerified = false): boolean {
  if (!emailVerified || !email) return false;
  return SUPER_ADMIN_EMAILS.has(email.toLowerCase());
}

export async function resolveUserSession(user: User): Promise<ResolvedSessionContext> {
  const existingPromise = inFlightSessionResolutions.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const work = (async (): Promise<ResolvedSessionContext> => {
    try {
      await auth.authStateReady();
      await user.getIdToken();
    } catch {
      // Proceed and let Firestore surface any fatal auth issue if token cannot be fetched
    }

    const emailMatch = isSuperAdminEmail(user.email, Boolean(user.emailVerified));

    let adminDocData: Record<string, unknown> | null = null;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      if (adminSnap.exists()) {
        adminDocData = adminSnap.data() as Record<string, unknown>;
      }
    } catch {
      adminDocData = null;
    }

    let staffRole: StaffRoleRecord | null = null;
    try {
      const staffSnap = await getDoc(doc(db, 'staff_roles', user.uid));
      if (staffSnap.exists()) {
        const data = staffSnap.data() as StaffRoleRecord;
        if (data.active) {
          staffRole = { id: staffSnap.id, ...data };
        }
      }
    } catch {
      staffRole = null;
    }

    const adminDocRole = typeof adminDocData?.role === 'string' ? adminDocData.role : '';
    const isSuperAdmin = emailMatch || adminDocRole === 'super_admin';
    const isOwner =
      isSuperAdmin ||
      staffRole?.role === 'owner' ||
      (adminDocData !== null && adminDocRole !== 'super_admin');
    const isAdmin = isSuperAdmin || isOwner;

    let artistProfile: ArtistProfile | null = null;
    try {
      const artistSnap = await getDoc(doc(db, 'artists', user.uid));
      if (artistSnap.exists()) {
        artistProfile = { id: artistSnap.id, ...(artistSnap.data() as ArtistProfile) };
      }
    } catch {
      artistProfile = null;
    }

    // Ensure /users/{uid} record exists cleanly without racing concurrent callers
    const userRef = doc(db, 'users', user.uid);
    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (firstErr) {
      try {
        await user.getIdToken(true);
        userSnap = await getDoc(userRef);
      } catch (retryErr) {
        handleFirestoreError(retryErr || firstErr, OperationType.GET, `users/${user.uid}`);
      }
    }

    if (!userSnap.exists()) {
      const derivedPortalRole = isAdmin
        ? 'admin'
        : staffRole?.role === 'production_house'
          ? 'production_house'
          : staffRole
            ? 'staff'
            : 'artist';
      try {
        await setDoc(userRef, {
          uid: user.uid,
          displayName: (user.displayName || user.email || 'BKTA User').slice(0, 120),
          email: (user.email || 'user@bkta.local').slice(0, 180),
          portalRole: derivedPortalRole === 'artist' || isAdmin ? derivedPortalRole : 'artist',
          artistId: artistProfile?.id || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}`);
      }
    }

    return { user, isSuperAdmin, isOwner, isAdmin, staffRole, artistProfile };
  })();

  inFlightSessionResolutions.set(user.uid, work);
  try {
    return await work;
  } finally {
    inFlightSessionResolutions.delete(user.uid);
  }
}
