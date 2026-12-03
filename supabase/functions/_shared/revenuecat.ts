// مزامنة حالة الاشتراك من RevenueCat مباشرة (مصدر الحقيقة) إلى جدول entitlements.
// بتُستخدم بعد الشراء/الاسترجاع، وفي حدث TRANSFER من الـ webhook.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { entitlementFromSubscriber } from './logic.ts';

// لازم يطابق ENTITLEMENT في src/lib/purchases.ts
export const ENTITLEMENT_ID = 'plus';

export async function syncEntitlement(admin: SupabaseClient, userId: string) {
  const key = Deno.env.get('REVENUECAT_API_KEY');
  if (!key) throw new Error('missing_REVENUECAT_API_KEY');
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error(`revenuecat_${res.status}`);
  const ent = entitlementFromSubscriber(await res.json(), ENTITLEMENT_ID);
  const { error } = await admin
    .from('entitlements')
    .upsert({ user_id: userId, ...ent, updated_at: new Date().toISOString() });
  if (error) throw error;
  return ent;
}
