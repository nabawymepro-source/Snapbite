// حذف الحساب (مطلوب من App Store). كل الجداول بـ on delete cascade على auth.users.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const userClient = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data?.user) return new Response('unauthorized', { status: 401, headers: cors });

  const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const id = data.user.id;

  // امسح صور المستخدم من التخزين
  const { data: files } = await admin.storage.from('meal-photos').list(id, { limit: 1000 });
  if (files?.length) await admin.storage.from('meal-photos').remove(files.map((f) => `${id}/${f.name}`));

  const { error: derr } = await admin.auth.admin.deleteUser(id);
  if (derr) return new Response('failed', { status: 500, headers: cors });
  return new Response('ok', { status: 200, headers: cors });
});
