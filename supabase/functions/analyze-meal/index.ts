// Deno Edge Function: تحليل صورة وجبة.
// الأسرار (VISION_API_KEY) تعيش هنا فقط، مش في التطبيق.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk@1';
import { buildMealItems, dailyLimit, DETECTED_SCHEMA, isPremium, parseDetected, type FoodRow } from '../_shared/logic.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const VISION_MODEL = Deno.env.get('VISION_MODEL') ?? 'claude-opus-5-5';

const anthropic = new Anthropic({ apiKey: Deno.env.get('VISION_API_KEY')! });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const PROMPT = `انت خبير تغذية. حلّل صورة الوجبة دي (غالباً أكل مصري).
لكل صنف في الطبق رجّع:
- name: اسم الصنف بالعربي المصري الشائع، وكل صنف لوحده (مثلاً: أرز أبيض، فراخ مشوية، سلطة خضراء). استخدم الاسم الأدق (مثلاً "أرز بلبن" مش "أرز"، و"فراخ بانيه" مش "فراخ").
- grams: وزن تقديري واقعي بالجرام للكمية اللي في الصورة.
- confidence: من 0 لـ 1، قد إيه انت متأكد من الصنف والكمية.
- kcal_100, protein_100, carbs_100, fat_100: القيم الغذائية التقديرية لكل 100 جرام من الصنف بطريقة الطبخ اللي باينة (مقلي، مشوي، بالصلصة...).
لو الصورة مفيهاش أكل رجّع items فاضية.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // 1) هوية المستخدم من التوكن
  const auth = req.headers.get('Authorization') ?? '';
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: u, error: uerr } = await userClient.auth.getUser();
  if (uerr || !u?.user) return json({ error: 'unauthorized' }, 401);
  const userId = u.user.id;

  const admin = createClient(SUPABASE_URL, SERVICE_KEY);

  // 2) الصورة: base64 JPEG في الجسم
  let image: string;
  try {
    const body = await req.json();
    image = String(body.image_base64 ?? '');
  } catch {
    return json({ error: 'bad_request' }, 400);
  }
  if (!image || image.length > 4_000_000) return json({ error: 'image_invalid_or_too_large' }, 400);

  // 3) الاشتراك + الحد اليومي (ذرّي)
  const { data: ent } = await admin.from('entitlements').select('is_premium, expires_at').eq('user_id', userId).maybeSingle();
  const premium = isPremium(ent);
  const { data: lim, error: lerr } = await admin.rpc('consume_scan', { p_user: userId, p_limit: dailyLimit(premium) });
  if (lerr) return json({ error: 'limit_check_failed' }, 500);
  const row = Array.isArray(lim) ? lim[0] : lim;
  if (!row?.allowed) return json({ error: 'limit_reached', used: row?.used ?? 0 }, 402);

  // 4) النموذج
  try {
    const msg = await anthropic.beta.messages.create({
      model: VISION_MODEL,
      max_tokens: 16000,
      // fallbacks: لو النموذج رفض الطلب، السيرفر يعيده على النموذج البديل المناسب تلقائياً
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: DETECTED_SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });
    if (msg.stop_reason === 'refusal' || msg.stop_reason === 'max_tokens') throw new Error(`vision_${msg.stop_reason}`);
    let text = '';
    for (const block of msg.content) if (block.type === 'text') text += block.text;
    const detected = parseDetected(text);

    const { data: foods } = await admin
      .from('foods')
      .select('id,name_ar,kcal_100,protein_100,carbs_100,fat_100');
    const { items, unmatched } = buildMealItems(detected, (foods ?? []) as FoodRow[]);

    return json({ items, unmatched, used: row.used, premium });
  } catch (_e) {
    await admin.rpc('refund_scan', { p_user: userId }); // ما نخصمش مسحة لو فشل التحليل
    return json({ error: 'analysis_failed' }, 502);
  }
});
