import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  sanitizeDisplayName,
  sanitizeRoomCodeStrict,
} from '../firebase';

export type PlayerPresenceStatus = 'lobby' | 'hosting' | 'in-game';

export interface OnlinePlayerRecord {
  uid: string;
  displayName: string;
  photoURL: string;
  online: boolean;
  status: PlayerPresenceStatus;
  activeServerCode: string;
  lastSeenMs: number;
}

interface AuthPresenceContextValue {
  authReady: boolean;
  user: User | null;
  isSigningIn: boolean;
  authError: string | null;
  onlinePlayers: OnlinePlayerRecord[];
  displayName: string;
  setDisplayNameDraft: (name: string) => void;
  commitDisplayName: (name: string) => Promise<void>;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
  updatePresenceStatus: (status: PlayerPresenceStatus, activeServerCode?: string) => Promise<void>;
}

const AuthPresenceContext = createContext<AuthPresenceContextValue | null>(null);

const STORAGE_PLAYER_NAME_KEY = 'cubik_player_name_v1';
const PRESENCE_HEARTBEAT_MS = 25_000;

function readInitialDisplayName(): string {
  try {
    return sanitizeDisplayName(localStorage.getItem(STORAGE_PLAYER_NAME_KEY), 'Player');
  } catch {
    return 'Player';
  }
}

export function AuthPresenceProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [onlinePlayers, setOnlinePlayers] = useState<OnlinePlayerRecord[]>([]);
  const [displayName, setDisplayName] = useState<string>(readInitialDisplayName);

  const displayNameRef = useRef(displayName);
  displayNameRef.current = displayName;
  const lastSyncedNameRef = useRef<string>('');
  const currentStatusRef = useRef<PlayerPresenceStatus>('lobby');
  const currentCodeRef = useRef<string>('');
  const nameSaveTimerRef = useRef<number | null>(null);

  const persistLocalName = useCallback((name: string) => {
    try {
      localStorage.setItem(STORAGE_PLAYER_NAME_KEY, name);
    } catch {
      // ignore storage errors
    }
  }, []);

  const syncUserAndPlayerDocs = useCallback(
    async (firebaseUser: User, preferredName?: string) => {
      const uid = firebaseUser.uid;
      const userPath = `users/${uid}`;
      const playerPath = `players/${uid}`;
      const email = (firebaseUser.email || `${uid}@users.local`).slice(0, 200);
      const photoURL = (firebaseUser.photoURL || '').slice(0, 512);

      let resolvedName = sanitizeDisplayName(
        preferredName ?? displayNameRef.current,
        sanitizeDisplayName(firebaseUser.displayName, 'Player'),
      );

      // Keep local custom name if user already customized it, otherwise check Firestore user doc
      const storedLocal = (() => {
        try {
          return localStorage.getItem(STORAGE_PLAYER_NAME_KEY);
        } catch {
          return null;
        }
      })();

      try {
        const userSnap = await getDoc(doc(db, 'users', uid));
        if (!userSnap.exists()) {
          if ((!storedLocal || storedLocal === 'Player') && firebaseUser.displayName) {
            resolvedName = sanitizeDisplayName(firebaseUser.displayName, 'Player');
          }
          await setDoc(doc(db, 'users', uid), {
            uid,
            email,
            displayName: resolvedName,
            photoURL,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const data = userSnap.data();
          if (
            (!storedLocal || storedLocal === 'Player') &&
            typeof data.displayName === 'string' &&
            data.displayName.trim()
          ) {
            resolvedName = sanitizeDisplayName(data.displayName, resolvedName);
          } else if (data.displayName !== resolvedName || data.photoURL !== photoURL) {
            await updateDoc(doc(db, 'users', uid), {
              displayName: resolvedName,
              photoURL,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        console.error('Firestore Error syncUser:', err);
        setAuthError('Could not sync your Google profile to Firestore. Playing with local profile.');
      }

      displayNameRef.current = resolvedName;
      lastSyncedNameRef.current = resolvedName;
      setDisplayName(resolvedName);
      persistLocalName(resolvedName);

      try {
        const playerSnap = await getDoc(doc(db, 'players', uid));
        if (!playerSnap.exists()) {
          await setDoc(doc(db, 'players', uid), {
            uid,
            displayName: resolvedName,
            photoURL,
            online: true,
            status: currentStatusRef.current,
            activeServerCode: currentCodeRef.current,
            lastSeen: serverTimestamp(),
            createdAt: serverTimestamp(),
          });
        } else {
          await updateDoc(doc(db, 'players', uid), {
            displayName: resolvedName,
            photoURL,
            online: true,
            status: currentStatusRef.current,
            activeServerCode: currentCodeRef.current,
            lastSeen: serverTimestamp(),
          });
        }
      } catch (err) {
        console.error('Firestore Error syncPlayer:', err);
        setAuthError('Could not update online player presence.');
      }
    },
    [persistLocalName],
  );

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void syncUserAndPlayerDocs(nextUser).catch((err) => {
          console.error('Failed to sync profile:', err);
        });
      } else {
        setOnlinePlayers([]);
      }
    });
    return unsub;
  }, [syncUserAndPlayerDocs]);

  // Live online players query (gated on authReady + user?.uid, bounded with limit(50))
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) {
      setOnlinePlayers([]);
      return;
    }

    const path = 'players';
    const q = query(collection(db, path), where('online', '==', true), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: OnlinePlayerRecord[] = [];
        const now = Date.now();
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          const lastSeenMs =
            d.lastSeen instanceof Timestamp ? d.lastSeen.toMillis() : now;
          // Exclude stale records older than 3 minutes unless it's our own account
          if (docSnap.id !== uid && now - lastSeenMs > 180_000) return;
          list.push({
            uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
            displayName: sanitizeDisplayName(d.displayName, 'Player'),
            photoURL: typeof d.photoURL === 'string' ? d.photoURL : '',
            online: Boolean(d.online),
            status:
              d.status === 'hosting' || d.status === 'in-game' ? d.status : 'lobby',
            activeServerCode:
              typeof d.activeServerCode === 'string' ? d.activeServerCode : '',
            lastSeenMs,
          });
        });
        list.sort((a, b) => {
          if (a.uid === uid) return -1;
          if (b.uid === uid) return 1;
          return a.displayName.localeCompare(b.displayName);
        });
        setOnlinePlayers(list);
      },
      (error) => {
        console.error('Firestore players listener error:', error);
        setOnlinePlayers([]);
      },
    );

    return unsubscribe;
  }, [authReady, uid]);

  // Gentle presence heartbeat + clean offline signal on tab hide/unload
  useEffect(() => {
    if (!authReady || !uid) return;

    const timer = window.setInterval(() => {
      updateDoc(doc(db, 'players', uid), {
        online: true,
        status: currentStatusRef.current,
        activeServerCode: currentCodeRef.current,
        lastSeen: serverTimestamp(),
      }).catch(() => {
        // Silent retry on next interval
      });
    }, PRESENCE_HEARTBEAT_MS);

    const markOffline = () => {
      updateDoc(doc(db, 'players', uid), {
        online: false,
        status: 'lobby',
        activeServerCode: '',
        lastSeen: serverTimestamp(),
      }).catch(() => {});
    };

    window.addEventListener('pagehide', markOffline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', markOffline);
    };
  }, [authReady, uid]);

  const commitDisplayName = useCallback(
    async (rawName: string) => {
      const cleaned = sanitizeDisplayName(rawName, 'Player');
      displayNameRef.current = cleaned;
      setDisplayName(cleaned);
      persistLocalName(cleaned);

      const curUid = auth.currentUser?.uid;
      if (!curUid || cleaned === lastSyncedNameRef.current) return;
      lastSyncedNameRef.current = cleaned;

      try {
        await updateDoc(doc(db, 'users', curUid), {
          displayName: cleaned,
          photoURL: (auth.currentUser?.photoURL || '').slice(0, 512),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${curUid}`);
      }

      try {
        await updateDoc(doc(db, 'players', curUid), {
          displayName: cleaned,
          lastSeen: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `players/${curUid}`);
      }
    },
    [persistLocalName],
  );

  const setDisplayNameDraft = useCallback(
    (rawName: string) => {
      const cleanedDraft = rawName.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 24);
      setDisplayName(cleanedDraft);
      displayNameRef.current = cleanedDraft;
      persistLocalName(cleanedDraft);

      if (nameSaveTimerRef.current !== null) {
        window.clearTimeout(nameSaveTimerRef.current);
      }
      if (auth.currentUser) {
        nameSaveTimerRef.current = window.setTimeout(() => {
          nameSaveTimerRef.current = null;
          void commitDisplayName(cleanedDraft);
        }, 1100);
      }
    },
    [commitDisplayName, persistLocalName],
  );

  useEffect(() => {
    return () => {
      if (nameSaveTimerRef.current !== null) {
        window.clearTimeout(nameSaveTimerRef.current);
      }
    };
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await syncUserAndPlayerDocs(cred.user);
      return cred.user;
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('popup-closed-by-user')
          ? 'Google sign-in popup was closed before completing.'
          : err instanceof Error
            ? err.message
            : 'Failed to sign in with Google.';
      setAuthError(msg);
      return null;
    } finally {
      setIsSigningIn(false);
    }
  }, [syncUserAndPlayerDocs]);

  const signOutUser = useCallback(async () => {
    const curUid = auth.currentUser?.uid;
    if (curUid) {
      try {
        await updateDoc(doc(db, 'players', curUid), {
          online: false,
          status: 'lobby',
          activeServerCode: '',
          lastSeen: serverTimestamp(),
        });
      } catch {
        // Proceed with sign out
      }
    }
    await signOut(auth);
  }, []);

  const updatePresenceStatus = useCallback(
    async (status: PlayerPresenceStatus, activeServerCode = '') => {
      const cleanCode = sanitizeRoomCodeStrict(activeServerCode);
      currentStatusRef.current = status;
      currentCodeRef.current = cleanCode;

      const curUid = auth.currentUser?.uid;
      if (!curUid) return;
      try {
        await updateDoc(doc(db, 'players', curUid), {
          online: true,
          status,
          activeServerCode: cleanCode,
          lastSeen: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `players/${curUid}`);
      }
    },
    [],
  );

  const value = useMemo<AuthPresenceContextValue>(
    () => ({
      authReady,
      user,
      isSigningIn,
      authError,
      onlinePlayers,
      displayName,
      setDisplayNameDraft,
      commitDisplayName,
      signInWithGoogle,
      signOutUser,
      updatePresenceStatus,
    }),
    [
      authReady,
      user,
      isSigningIn,
      authError,
      onlinePlayers,
      displayName,
      setDisplayNameDraft,
      commitDisplayName,
      signInWithGoogle,
      signOutUser,
      updatePresenceStatus,
    ],
  );

  return <AuthPresenceContext.Provider value={value}>{children}</AuthPresenceContext.Provider>;
}

export function useAuthPresence(): AuthPresenceContextValue {
  const ctx = useContext(AuthPresenceContext);
  if (!ctx) {
    throw new Error('useAuthPresence must be used inside AuthPresenceProvider');
  }
  return ctx;
}
