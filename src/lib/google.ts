// Google sign-in on the phone. It returns an ID token that the server verifies (/auth/google).
// Needs a dev build (not Expo Go), like RevenueCat.
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';

// The *Web* OAuth client ID from Google Cloud Console. Google issues the ID token for it,
// and the server only accepts tokens issued for the IDs in its GOOGLE_CLIENT_IDS.
const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
export const googleEnabled = Boolean(WEB_CLIENT_ID);

let configured = false;
function ensureConfigured() {
  if (configured) return;
  GoogleSignin.configure({ webClientId: WEB_CLIENT_ID });
  configured = true;
}

export type GoogleResult =
  | { ok: true; idToken: string }
  | { ok: false; reason: 'cancelled' | 'no_play_services' | 'failed' };

export async function googleIdToken(): Promise<GoogleResult> {
  ensureConfigured();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Always show the account picker, so someone with two accounts can choose.
    await GoogleSignin.signOut().catch(() => {});
    const res = await GoogleSignin.signIn();
    if (!isSuccessResponse(res)) return { ok: false, reason: 'cancelled' };
    if (!res.data.idToken) return { ok: false, reason: 'failed' };
    return { ok: true, idToken: res.data.idToken };
  } catch (e) {
    if (isErrorWithCode(e)) {
      if (e.code === statusCodes.IN_PROGRESS) return { ok: false, reason: 'cancelled' };
      if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) return { ok: false, reason: 'no_play_services' };
    }
    return { ok: false, reason: 'failed' };
  }
}

// Forget the Google account on this phone (on logout and account deletion).
export async function googleSignOut() {
  if (!googleEnabled) return;
  ensureConfigured();
  await GoogleSignin.signOut().catch(() => {});
}
