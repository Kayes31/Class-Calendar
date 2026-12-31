import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";

export function connect() {
  const key = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!key) return null;
  const app = getApps()[0] || initializeApp({ credential: cert(JSON.parse(key)) });
  return { auth: getAuth(app), db: getFirestore(app), messaging: getMessaging(app), remove: (t) => FieldValue.arrayRemove(t) };
}
