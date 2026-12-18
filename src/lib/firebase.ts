import type { Auth, User as FirebaseAuthUser } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export type { FirebaseAuthUser };

const env = import.meta.env;
const resolvedConfig = {
  ...firebaseConfig,
  apiKey: env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || firebaseConfig.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfig.messagingSenderId,
  appId: env.VITE_FIREBASE_APP_ID || firebaseConfig.appId,
};

let cachedAuth: Auth | null = null;
let authLoadPromise: Promise<Auth> | null = null;

/**
 * Lazily load Firebase App + Auth SDKs so the 350 KB Firebase bundle stays off the
 * critical local-first IndexedDB paint path.
 */
async function loadFirebaseAuth(): Promise<Auth> {
  if (cachedAuth) return cachedAuth;
  if (!authLoadPromise) {
    authLoadPromise = Promise.all([import('firebase/app'), import('firebase/auth')])
      .then(([{ initializeApp, getApps, getApp }, { getAuth }]) => {
        const app = getApps().length ? getApp() : initializeApp(resolvedConfig);
        cachedAuth = getAuth(app);
        return cachedAuth;
      })
      .catch((err) => {
        authLoadPromise = null;
        throw err;
      });
  }
  return authLoadPromise;
}

export const auth = {
  get currentUser(): FirebaseAuthUser | null {
    return cachedAuth?.currentUser ?? null;
  },
  async authStateReady(): Promise<void> {
    const a = await loadFirebaseAuth();
    await a.authStateReady();
  },
};

export function subscribeAuthState(cb: (user: FirebaseAuthUser | null) => void): () => void {
  let active = true;
  let unsubscribe: (() => void) | null = null;

  void Promise.all([loadFirebaseAuth(), import('firebase/auth')])
    .then(([a, { onAuthStateChanged }]) => {
      if (!active) return;
      unsubscribe = onAuthStateChanged(a, cb);
    })
    .catch(() => {
      if (active) cb(null);
    });

  return () => {
    active = false;
    unsubscribe?.();
  };
}

export async function signInWithGoogle() {
  const [a, { GoogleAuthProvider, signInWithPopup }] = await Promise.all([
    loadFirebaseAuth(),
    import('firebase/auth'),
  ]);
  return signInWithPopup(a, new GoogleAuthProvider());
}

export async function logOutFirebase() {
  const [a, { signOut }] = await Promise.all([loadFirebaseAuth(), import('firebase/auth')]);
  return signOut(a);
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const a = await loadFirebaseAuth();
  await a.authStateReady();
  const user = a.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
