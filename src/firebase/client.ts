import { initializeApp, type FirebaseApp } from 'firebase/app'
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  type Auth,
} from 'firebase/auth'
import { getFirestore, type Firestore } from 'firebase/firestore'

const env = import.meta.env

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
  appId: env.VITE_FIREBASE_APP_ID?.trim() || '',
}

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
)

export const firebaseApp: FirebaseApp | null = isFirebaseConfigured
  ? initializeApp(firebaseConfig)
  : null

export const auth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null
export const googleProvider: GoogleAuthProvider | null = firebaseApp
  ? new GoogleAuthProvider()
  : null

if (googleProvider) {
  googleProvider.setCustomParameters({ prompt: 'select_account' })
}

if (auth) {
  void setPersistence(auth, browserLocalPersistence).catch(() => {
    // Fallback to default persistence if restricted environment blocks IndexedDB/localStorage auth
  })
}

export const db: Firestore | null = firebaseApp ? getFirestore(firebaseApp) : null

export function requireFirestoreDb(): Firestore {
  if (!db) {
    throw new Error(
      'Firebase is not configured. Add VITE_FIREBASE_* environment variables.'
    )
  }
  return db
}
