// Client for the Snapbite API (Cloudflare Worker). The session token lives in the
// phone's secure storage (Keychain / Android Keystore), not in plain storage.
import * as SecureStore from 'expo-secure-store';

const BASE = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');
export const configured = Boolean(BASE);

const TOKEN_KEY = 'snapbite.session';
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

export async function loadToken(): Promise<string | null> {
  token = await SecureStore.getItemAsync(TOKEN_KEY);
  return token;
}

export async function setToken(t: string | null) {
  token = t;
  if (t) await SecureStore.setItemAsync(TOKEN_KEY, t);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

// Called when the server rejects the token (expired, signed out elsewhere, account deleted).
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: opts.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `http_${res.status}`);
  }
  return data as T;
}

// Arabic messages for the error codes the API returns.
const MESSAGES: Record<string, string> = {
  network: 'مفيش اتصال. اتأكد من النت وجرّب تاني.',
  invalid_email: 'الإيميل مش مظبوط.',
  weak_password: 'كلمة السر لازم 8 حروف على الأقل.',
  email_taken: 'الإيميل ده عليه حساب بالفعل. سجّل دخول.',
  invalid_credentials: 'الإيميل أو كلمة السر غلط.',
  too_many_attempts: 'محاولات كتير غلط. استنى ربع ساعة وجرّب تاني.',
  email_not_configured: 'استرجاع كلمة السر مش متاح حالياً.',
  invalid_code: 'الكود غلط أو انتهت صلاحيته.',
  invalid_google_token: 'ما قدرناش نتأكد من حساب Google. جرّب تاني.',
  google_not_configured: 'الدخول بـ Google مش متاح حالياً.',
};
export const errorMessage = (e: unknown) =>
  (e instanceof ApiError && MESSAGES[e.code]) || 'حصلت مشكلة. جرّب تاني.';
