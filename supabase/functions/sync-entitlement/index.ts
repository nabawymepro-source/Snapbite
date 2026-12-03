// التطبيق بيناديها بعد الشراء أو الاسترجاع عشان حالة الاشتراك تتحدّث فوراً
// من غير ما يستنى الـ webhook. بتقرأ من RevenueCat نفسه، فالمستخدم مش بيقدر يزوّرها.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { syncEntitlement } from '../_shared/revenuecat.ts';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const userClient = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data?.user) return json({ error: 'unauthorized' }, 401);

  const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    const ent = await syncEntitlement(admin, data.user.id);
    return json({ is_premium: ent.is_premium, expires_at: ent.expires_at });
  } catch (_e) {
    return json({ error: 'sync_failed' }, 502);
  }
});
