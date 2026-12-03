import { Platform } from 'react-native';
import Purchases, { type PurchasesPackage, type CustomerInfo } from 'react-native-purchases';

// اسم الـ entitlement في لوحة RevenueCat
export const ENTITLEMENT = 'plus';

let ready = false;

export async function initPurchases(userId: string) {
  const key = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_RC_IOS_KEY : process.env.EXPO_PUBLIC_RC_ANDROID_KEY;
  if (!key) return false; // بدون مفتاح: التطبيق يشتغل والدفع يبان "غير متاح"
  try {
    if (!ready) {
      Purchases.configure({ apiKey: key, appUserID: userId });
      ready = true;
    } else {
      await Purchases.logIn(userId); // app_user_id = Supabase user id → الـ webhook يربط الاشتراك بالمستخدم
    }
    return true;
  } catch {
    return false;
  }
}

export async function logoutPurchases() {
  if (!ready) return;
  try {
    await Purchases.logOut();
  } catch {}
}

export async function getPackages(): Promise<{ monthly?: PurchasesPackage; annual?: PurchasesPackage } | null> {
  if (!ready) return null;
  try {
    const offerings = await Purchases.getOfferings();
    const cur = offerings.current;
    if (!cur) return null;
    return { monthly: cur.monthly ?? undefined, annual: cur.annual ?? undefined };
  } catch {
    return null;
  }
}

export const hasPlus = (info: CustomerInfo) => Boolean(info.entitlements.active[ENTITLEMENT]);

export type PurchaseResult = 'ok' | 'cancelled' | 'error';

export async function buy(pkg: PurchasesPackage): Promise<PurchaseResult> {
  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return hasPlus(customerInfo) ? 'ok' : 'error';
  } catch (e: unknown) {
    if ((e as { userCancelled?: boolean })?.userCancelled) return 'cancelled';
    return 'error';
  }
}

export async function restore(): Promise<boolean> {
  if (!ready) return false;
  try {
    return hasPlus(await Purchases.restorePurchases());
  } catch {
    return false;
  }
}
