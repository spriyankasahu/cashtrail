import fs from 'fs';
import { cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const firebaseConfig = JSON.parse(
  fs.readFileSync(new URL('../../firebase-applet-config.json', import.meta.url), 'utf8'),
) as { projectId?: string };

function initAdminApp() {
  if (getApps().length) return getApp();
  const projectId = process.env['FIREBASE_PROJECT_ID'] || firebaseConfig.projectId;
  const serviceAccountRaw = process.env['FIREBASE_SERVICE_ACCOUNT_JSON'];
  if (serviceAccountRaw) {
    const parsed = JSON.parse(serviceAccountRaw) as ServiceAccount;
    return initializeApp({
      credential: cert(parsed),
      projectId: parsed.projectId || projectId,
    });
  }
  return initializeApp({ projectId });
}

const adminApp = initAdminApp();

export const adminAuth = getAuth(adminApp);
