import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import {
  clampText,
  sanitizeConversationForFirestore,
  sanitizeFirestoreId,
  sanitizeLibraryAssetForFirestore,
  sanitizeProjectForFirestore,
} from '../lib/ai/multimodalUtils';
import type { Conversation, LibraryAsset, ProjectFolder } from '../lib/types';
import type { UserPreferences } from '../lib/storage/store';

export interface SavedResearchReport {
  id: string;
  interactionId: string;
  query: string;
  status: 'in_progress' | 'completed' | 'failed';
  reportText: string;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  firestoreConnected: boolean;
  authBusy: boolean;
  authError: string | null;
  syncError: string | null;
  syncedConversations: Conversation[] | null;
  syncedProjects: ProjectFolder[] | null;
  syncedLibrary: LibraryAsset[] | null;
  syncedResearch: SavedResearchReport[];
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  syncPreferences: (prefs: UserPreferences) => Promise<void>;
  syncConversation: (conv: Conversation) => Promise<void>;
  deleteConversationDoc: (convId: string) => Promise<void>;
  syncProject: (proj: ProjectFolder) => Promise<void>;
  deleteProjectDoc: (projId: string) => Promise<void>;
  syncLibraryAsset: (asset: LibraryAsset) => Promise<void>;
  deleteLibraryAssetDoc: (assetId: string) => Promise<void>;
  syncResearchReport: (report: SavedResearchReport) => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firestoreConnected, setFirestoreConnected] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [syncedConversations, setSyncedConversations] = useState<Conversation[] | null>(null);
  const [syncedProjects, setSyncedProjects] = useState<ProjectFolder[] | null>(null);
  const [syncedLibrary, setSyncedLibrary] = useState<LibraryAsset[] | null>(null);
  const [syncedResearch, setSyncedResearch] = useState<SavedResearchReport[]>([]);

  // Per-document write queue prevents concurrent setDoc/updateDoc races
  const writeQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const enqueueDocWrite = useCallback((path: string, task: () => Promise<void>): Promise<void> => {
    const prev = writeQueueRef.current.get(path) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    writeQueueRef.current.set(path, next);
    return next.finally(() => {
      if (writeQueueRef.current.get(path) === next) {
        writeQueueRef.current.delete(path);
      }
    });
  }, []);

  useEffect(() => {
    let active = true;
    void getDocFromServer(doc(db, 'test', 'connection'))
      .then(() => {
        if (active) setFirestoreConnected(true);
      })
      .catch((error) => {
        const offline = error instanceof Error && error.message.includes('the client is offline');
        if (active) setFirestoreConnected(!offline);
      });

    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setSyncedConversations(null);
        setSyncedProjects(null);
        setSyncedLibrary(null);
        setSyncedResearch([]);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Attach Firestore listeners only when auth is ready and user email is verified
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;

    const uid = sanitizeFirestoreId(user.uid);
    const unsubscribers: Array<() => void> = [];

    // Ensure private profile exists on login
    const profilePath = `users/${uid}/profile/private`;
    const ensureProfile = async () => {
      await enqueueDocWrite(profilePath, async () => {
        try {
          const ref = doc(db, 'users', uid, 'profile', 'private');
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, {
              ownerId: uid,
              displayName: clampText((user.displayName || user.email || 'ASTRA User').trim() || 'ASTRA User', 100, 'ASTRA User'),
              email: clampText((user.email || 'user@astra.local').trim() || 'user@astra.local', 160, 'user@astra.local'),
              photoURL: clampText(user.photoURL || '', 500),
              theme: 'dark',
              accessMode: 'free_cloud',
              allowPaidFallback: false,
              defaultProvider: 'gemini',
              defaultModelId: 'gemini-4-hydrogen',
              ollamaEndpoint: 'http://127.0.0.1:11434',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : 'Profile sync error');
          handleFirestoreError(err, OperationType.WRITE, profilePath);
        }
      });
    };
    void ensureProfile().catch(() => undefined);

    const convPath = `users/${uid}/conversations`;
    unsubscribers.push(
      onSnapshot(
        query(collection(db, convPath), where('ownerId', '==', uid), limit(100)),
        (snapshot) => {
          const docs: Conversation[] = snapshot.docs.map((d) => {
            const data = d.data();
            const createdMs =
              typeof data.createdAt?.toMillis === 'function' ? data.createdAt.toMillis() : Date.now();
            const updatedMs =
              typeof data.updatedAt?.toMillis === 'function' ? data.updatedAt.toMillis() : Date.now();
            return {
              id: d.id,
              title: String(data.title || 'New Conversation'),
              projectId: data.projectId ? String(data.projectId) : undefined,
              pinned: Boolean(data.pinned),
              createdAt: createdMs,
              updatedAt: updatedMs,
              provider: (data.provider || 'gemini') as Conversation['provider'],
              modelId: String(data.modelId || 'gemini-4-hydrogen'),
              thinkingConfig: { level: 'auto', responseLength: 'balanced', streaming: true },
              messages: Array.isArray(data.messages) ? data.messages : [],
            };
          });
          setSyncedConversations(docs);
        },
        (err) => {
          setSyncError(err.message);
          handleFirestoreError(err, OperationType.LIST, convPath);
        },
      ),
    );

    const projPath = `users/${uid}/projects`;
    unsubscribers.push(
      onSnapshot(
        query(collection(db, projPath), where('ownerId', '==', uid), limit(50)),
        (snapshot) => {
          const docs: ProjectFolder[] = snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: String(data.name || 'Project'),
              description: String(data.description || ''),
              systemInstruction: String(data.systemInstruction || ''),
              defaultProvider: (data.defaultProvider || 'gemini') as ProjectFolder['defaultProvider'],
              defaultModelId: String(data.defaultModelId || 'gemini-4-hydrogen'),
              createdAt:
                typeof data.createdAt?.toMillis === 'function' ? data.createdAt.toMillis() : Date.now(),
              updatedAt:
                typeof data.updatedAt?.toMillis === 'function' ? data.updatedAt.toMillis() : Date.now(),
            };
          });
          setSyncedProjects(docs);
        },
        (err) => {
          setSyncError(err.message);
          handleFirestoreError(err, OperationType.LIST, projPath);
        },
      ),
    );

    const libPath = `users/${uid}/library`;
    unsubscribers.push(
      onSnapshot(
        query(collection(db, libPath), where('ownerId', '==', uid), limit(100)),
        (snapshot) => {
          const docs: LibraryAsset[] = snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: String(data.name || 'Asset'),
              kind: (data.kind || 'document') as LibraryAsset['kind'],
              mimeType: String(data.mimeType || 'application/octet-stream'),
              size: Number(data.size || 0),
              textSnippet: data.textSnippet ? String(data.textSnippet) : undefined,
              conversationId: data.conversationId ? String(data.conversationId) : undefined,
              source: (data.source || 'upload') as LibraryAsset['source'],
              createdAt:
                typeof data.createdAt?.toMillis === 'function' ? data.createdAt.toMillis() : Date.now(),
            };
          });
          setSyncedLibrary(docs);
        },
        (err) => {
          setSyncError(err.message);
          handleFirestoreError(err, OperationType.LIST, libPath);
        },
      ),
    );

    const resPath = `users/${uid}/research`;
    unsubscribers.push(
      onSnapshot(
        query(collection(db, resPath), where('ownerId', '==', uid), limit(50)),
        (snapshot) => {
          const docs: SavedResearchReport[] = snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              interactionId: String(data.interactionId || d.id),
              query: String(data.query || ''),
              status: (data.status || 'completed') as SavedResearchReport['status'],
              reportText: String(data.reportText || ''),
            };
          });
          setSyncedResearch(docs);
        },
        (err) => {
          setSyncError(err.message);
          handleFirestoreError(err, OperationType.LIST, resPath);
        },
      ),
    );

    return () => {
      unsubscribers.forEach((u) => u());
    };
  }, [authReady, user, enqueueDocWrite]);

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In could not be completed.';
      setAuthError(msg);
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setSyncError(null);
    try {
      await signOut(auth);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-Out failed.';
      setAuthError(msg);
      throw err;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const syncPreferences = useCallback(
    async (prefs: UserPreferences) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const path = `users/${uid}/profile/private`;
      await enqueueDocWrite(path, async () => {
        try {
          const ref = doc(db, 'users', uid, 'profile', 'private');
          const snap = await getDoc(ref);
          const mutablePayload = {
            displayName: clampText(
              (prefs.guestDisplayName || user.displayName || 'ASTRA User').trim() || 'ASTRA User',
              100,
              'ASTRA User',
            ),
            photoURL: clampText(user.photoURL || '', 500),
            theme: prefs.theme === 'light' ? 'light' : 'dark',
            accessMode:
              prefs.accessMode === 'free_local' || prefs.accessMode === 'personal_key'
                ? prefs.accessMode
                : 'free_cloud',
            allowPaidFallback: Boolean(prefs.allowPaidFallback),
            defaultProvider: clampText((prefs.defaultProvider || '').trim() || 'gemini', 40, 'gemini'),
            defaultModelId: clampText(
              (prefs.defaultModelId || '').trim() || 'gemini-4-hydrogen',
              120,
              'gemini-4-hydrogen',
            ),
            ollamaEndpoint: clampText(
              (prefs.ollamaEndpoint || '').trim() || 'http://127.0.0.1:11434',
              200,
              'http://127.0.0.1:11434',
            ),
            updatedAt: serverTimestamp(),
          };
          if (snap.exists()) {
            await updateDoc(ref, mutablePayload);
          } else {
            await setDoc(ref, {
              ownerId: uid,
              email: clampText((user.email || 'user@astra.local').trim() || 'user@astra.local', 160, 'user@astra.local'),
              ...mutablePayload,
              createdAt: serverTimestamp(),
            });
          }
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : 'Preferences sync failed');
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  const syncConversation = useCallback(
    async (conv: Conversation) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const docId = sanitizeFirestoreId(conv.id);
      const path = `users/${uid}/conversations/${docId}`;
      await enqueueDocWrite(path, async () => {
        try {
          const ref = doc(db, 'users', uid, 'conversations', docId);
          const snap = await getDoc(ref);
          const sanitized = sanitizeConversationForFirestore(conv, uid);
          if (snap.exists()) {
            await updateDoc(ref, {
              title: sanitized.title,
              projectId: sanitized.projectId,
              pinned: sanitized.pinned,
              provider: sanitized.provider,
              modelId: sanitized.modelId,
              messageCount: sanitized.messageCount,
              messages: sanitized.messages,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ...sanitized,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  const deleteConversationDoc = useCallback(
    async (convId: string) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const docId = sanitizeFirestoreId(convId);
      const path = `users/${uid}/conversations/${docId}`;
      await enqueueDocWrite(path, async () => {
        try {
          await deleteDoc(doc(db, 'users', uid, 'conversations', docId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  const syncProject = useCallback(
    async (proj: ProjectFolder) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const docId = sanitizeFirestoreId(proj.id);
      const path = `users/${uid}/projects/${docId}`;
      await enqueueDocWrite(path, async () => {
        try {
          const ref = doc(db, 'users', uid, 'projects', docId);
          const snap = await getDoc(ref);
          const sanitized = sanitizeProjectForFirestore(proj, uid);
          if (snap.exists()) {
            await updateDoc(ref, {
              name: sanitized.name,
              description: sanitized.description,
              systemInstruction: sanitized.systemInstruction,
              defaultProvider: sanitized.defaultProvider,
              defaultModelId: sanitized.defaultModelId,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ...sanitized,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  const deleteProjectDoc = useCallback(
    async (projId: string) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const docId = sanitizeFirestoreId(projId);
      const path = `users/${uid}/projects/${docId}`;
      await enqueueDocWrite(path, async () => {
        try {
          await deleteDoc(doc(db, 'users', uid, 'projects', docId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  const syncLibraryAsset = useCallback(
    async (asset: LibraryAsset) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const docId = sanitizeFirestoreId(asset.id);
      const path = `users/${uid}/library/${docId}`;
      await enqueueDocWrite(path, async () => {
        try {
          const ref = doc(db, 'users', uid, 'library', docId);
          const snap = await getDoc(ref);
          const sanitized = sanitizeLibraryAssetForFirestore(asset, uid);
          if (snap.exists()) {
            await updateDoc(ref, {
              name: sanitized.name,
              textSnippet: sanitized.textSnippet,
              conversationId: sanitized.conversationId,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ...sanitized,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  const deleteLibraryAssetDoc = useCallback(
    async (assetId: string) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const docId = sanitizeFirestoreId(assetId);
      const path = `users/${uid}/library/${docId}`;
      await enqueueDocWrite(path, async () => {
        try {
          await deleteDoc(doc(db, 'users', uid, 'library', docId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  const syncResearchReport = useCallback(
    async (report: SavedResearchReport) => {
      if (!user || !user.emailVerified) return;
      const uid = sanitizeFirestoreId(user.uid);
      const docId = sanitizeFirestoreId(report.id);
      const path = `users/${uid}/research/${docId}`;
      await enqueueDocWrite(path, async () => {
        try {
          const ref = doc(db, 'users', uid, 'research', docId);
          const snap = await getDoc(ref);
          const safeInteractionId = clampText((report.interactionId || '').trim() || docId, 200, docId);
          const safeQuery = clampText((report.query || '').trim() || 'Research Query', 2000, 'Research Query');
          const safeReportText = clampText(report.reportText, 80000, '');
          if (snap.exists()) {
            if (snap.data().status !== 'in_progress') return;
            await updateDoc(ref, {
              interactionId: safeInteractionId,
              status: report.status,
              reportText: safeReportText,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ownerId: uid,
              interactionId: safeInteractionId,
              query: safeQuery,
              status: report.status,
              reportText: safeReportText,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      });
    },
    [user, enqueueDocWrite],
  );

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        firestoreConnected,
        authBusy,
        authError,
        syncError,
        syncedConversations,
        syncedProjects,
        syncedLibrary,
        syncedResearch,
        signInWithGoogle,
        signOutUser,
        syncPreferences,
        syncConversation,
        deleteConversationDoc,
        syncProject,
        deleteProjectDoc,
        syncLibraryAsset,
        deleteLibraryAssetDoc,
        syncResearchReport,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used inside FirebaseProvider');
  return ctx;
}
