// RevenueCat → entitlements. اضبط Authorization header في لوحة RevenueCat بقيمة REVENUECAT_WEBHOOK_SECRET.
// RevenueCat app_user_id لازم يساوي Supabase user id (بنعمل Purchases.logIn(userId) في التطبيق).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { entitlementFromEvent } from '../_shared/logic.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const SECRET = Deno.env.get('REVENUECAT_WEBHOOK_SECRET')!;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  if (req.headers.get('Authorization') !== `Bearer ${SECRET}`) return new Response('unauthorized', { status: 401 });

  const { event } = await req.json().catch(() => ({ event: null }));
  if (!event) return new Response('bad request', { status: 400 });

  const userId: string | undefined = event.app_user_id;
  if (!userId || !UUID.test(userId)) return new Response('ignored', { status: 200 }); // مستخدم مجهول

  const ent = entitlementFromEvent(event);
  if (!ent) return new Response('ignored', { status: 200 });

  const { error } = await admin
    .from('entitlements')
    .upsert({ user_id: userId, ...ent, updated_at: new Date().toISOString() });
  if (error) return new Response('db error', { status: 500 }); // RevenueCat هيعيد المحاولة
  return new Response('ok', { status: 200 });
});
