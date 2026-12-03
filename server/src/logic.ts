// منطق نقي (من غير Cloudflare) علشان يتختبر بسهولة بـ node --test.

export const FREE_DAILY_SCANS = 3;

// تقدير النموذج للقيم الغذائية لكل 100 جرام (احتياطي لو الصنف مش في القاعدة)
export type Per100 = { kcal_100: number; protein_100: number; carbs_100: number; fat_100: number };
export type DetectedItem = { name: string; grams: number; confidence: number; estimate?: Per100 };
export type FoodRow = {
  id: string;
  name_ar: string;
  kcal_100: number;
  protein_100: number;
  carbs_100: number;
  fat_100: number;
};
export type MealItem = {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  food_id: string | null;
  confidence: number;
};

export function isPremium(ent: { is_premium: boolean; expires_at: string | null } | null, now = new Date()): boolean {
  if (!ent || !ent.is_premium) return false;
  if (!ent.expires_at) return true;
  return new Date(ent.expires_at).getTime() > now.getTime();
}

// -1 = بلا حد
export function dailyLimit(premium: boolean): number {
  return premium ? -1 : FREE_DAILY_SCANS;
}

// JSON Schema لرد النموذج (structured outputs)
export const DETECTED_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'grams', 'confidence', 'kcal_100', 'protein_100', 'carbs_100', 'fat_100'],
        properties: {
          name: { type: 'string' },
          grams: { type: 'number' },
          confidence: { type: 'number' },
          kcal_100: { type: 'number' },
          protein_100: { type: 'number' },
          carbs_100: { type: 'number' },
          fat_100: { type: 'number' },
        },
      },
    },
  },
} as const;

const num = (v: unknown, min: number, max: number): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

// يقرأ تقدير النموذج لكل 100 جرام. لو أي قيمة مش منطقية يتجاهل التقدير كله.
function parseEstimate(it: Record<string, unknown>): Per100 | undefined {
  const kcal = num(it.kcal_100, 0, 900);
  const p = num(it.protein_100, 0, 100);
  const c = num(it.carbs_100, 0, 100);
  const f = num(it.fat_100, 0, 100);
  if (kcal === null || p === null || c === null || f === null) return undefined;
  if (p + c + f > 100.5) return undefined; // أكتر من 100 جرام ماكروز في 100 جرام أكل = غلط
  return { kcal_100: kcal, protein_100: p, carbs_100: c, fat_100: f };
}

// يقبل رد النموذج حتى لو جاء داخل ```json ... ``` ويتأكد من الشكل
export function parseDetected(raw: string): DetectedItem[] {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('no_json');
  const obj = JSON.parse(text.slice(start, end + 1));
  const items = Array.isArray(obj.items) ? obj.items : [];
  const out: DetectedItem[] = [];
  for (const it of items) {
    const name = typeof it?.name === 'string' ? it.name.trim() : '';
    const grams = Number(it?.grams);
    const conf = Number(it?.confidence);
    if (!name || !Number.isFinite(grams) || grams <= 0 || grams > 3000) continue;
    const d: DetectedItem = {
      name: name.slice(0, 60),
      grams: Math.round(grams),
      confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0.5,
    };
    const estimate = parseEstimate(it);
    if (estimate) d.estimate = estimate;
    out.push(d);
  }
  return out.slice(0, 12);
}

// توحيد الكتابة العربي: تشكيل، همزات، تاء مربوطة، ألف مقصورة، "ال" التعريف
export const normAr = (s: string) =>
  s
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w))
    .join(' ');

const words = (s: string) => normAr(s).split(' ').filter(Boolean);
const subset = (a: string[], b: Set<string>) => a.length > 0 && a.every((w) => b.has(w));

// أقرب أكلة في القاعدة بالاسم.
// تطابق تام، أو كل كلمات اسم منهم موجودة في التاني (مثلاً "أرز" ↔ "أرز أبيض مطبوخ").
// كلمة مشتركة واحدة مش كفاية: "أرز بلبن" مش "أرز أبيض"، و"فراخ بانيه" مش "فراخ مشوية".
export function matchFood(name: string, foods: FoodRow[]): FoodRow | null {
  const nw = words(name);
  if (nw.length === 0) return null;
  const nset = new Set(nw);
  const n = nw.join(' ');
  let best: FoodRow | null = null;
  let bestScore = 0;
  for (const f of foods) {
    const fw = words(f.name_ar);
    let score = 0;
    if (fw.join(' ') === n) score = 100;
    else if (subset(fw, nset) || subset(nw, new Set(fw))) score = 50 - Math.abs(fw.length - nw.length); // الأقرب في الطول أحسن
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

// تحويل الأصناف المكتشفة لعناصر وجبة بقيم غذائية.
// المطابق من القاعدة ياخد قيم القاعدة. غير المطابق ياخد تقدير النموذج (ويتعلّم "تقديري")، ولو مفيش تقدير يبقى صفر ويتعلّم لمراجعة المستخدم.
export function buildMealItems(
  detected: DetectedItem[],
  foods: FoodRow[],
): { items: MealItem[]; unmatched: string[] } {
  const items: MealItem[] = [];
  const unmatched: string[] = [];
  for (const d of detected) {
    const f = matchFood(d.name, foods);
    const src: Per100 | undefined = f ?? d.estimate;
    const k = d.grams / 100;
    if (!f) unmatched.push(d.name);
    items.push({
      name: f ? f.name_ar : d.name,
      grams: d.grams,
      kcal: Math.round((src?.kcal_100 ?? 0) * k),
      protein: r1((src?.protein_100 ?? 0) * k),
      carbs: r1((src?.carbs_100 ?? 0) * k),
      fat: r1((src?.fat_100 ?? 0) * k),
      food_id: f ? f.id : null,
      confidence: f ? d.confidence : Math.min(d.confidence, 0.4),
    });
  }
  return { items, unmatched };
}

// RevenueCat webhook: نحدد حالة الاشتراك من نوع الحدث
const ACTIVE = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'TEST']);
const ENDED = new Set(['EXPIRATION']);
// CANCELLATION: يظل مفعلاً حتى expiration_at_ms. BILLING_ISSUE: نحترم expiration.
// TRANSFER مش هنا: الحدث مفيهوش تاريخ انتهاء، فبنسأل RevenueCat عن الحالة الحقيقية (syncEntitlement في index.ts).
export function entitlementFromEvent(ev: {
  type: string;
  expiration_at_ms?: number | null;
  product_id?: string;
}): { is_premium: boolean; expires_at: string | null; product_id: string | null } | null {
  const exp = ev.expiration_at_ms ? new Date(ev.expiration_at_ms) : null;
  if (ENDED.has(ev.type)) return { is_premium: false, expires_at: exp?.toISOString() ?? null, product_id: ev.product_id ?? null };
  if (ACTIVE.has(ev.type) || ev.type === 'CANCELLATION' || ev.type === 'BILLING_ISSUE') {
    const alive = !exp || exp.getTime() > Date.now();
    return { is_premium: alive, expires_at: exp?.toISOString() ?? null, product_id: ev.product_id ?? null };
  }
  return null; // أحداث لا تغيّر الحالة
}

// رد RevenueCat REST (GET /v1/subscribers/{id}) → حالة الاشتراك
type RcEntitlement = { expires_date?: string | null; grace_period_expires_date?: string | null; product_identifier?: string };
export function entitlementFromSubscriber(
  body: { subscriber?: { entitlements?: Record<string, RcEntitlement> } } | null,
  entitlementId: string,
  now = new Date(),
): { is_premium: boolean; expires_at: string | null; product_id: string | null } {
  const e = body?.subscriber?.entitlements?.[entitlementId];
  if (!e) return { is_premium: false, expires_at: null, product_id: null };
  const dates = [e.expires_date, e.grace_period_expires_date].filter((d): d is string => Boolean(d));
  // expires_date = null يعني اشتراك مدى الحياة
  if (e.expires_date === null || e.expires_date === undefined) {
    return { is_premium: true, expires_at: null, product_id: e.product_identifier ?? null };
  }
  const latest = new Date(Math.max(...dates.map((d) => new Date(d).getTime())));
  return { is_premium: latest.getTime() > now.getTime(), expires_at: latest.toISOString(), product_id: e.product_identifier ?? null };
}

// تاريخ اليوم بتوقيت القاهرة (YYYY-MM-DD). الحد اليومي للمسح بيتصفّر 12 بالليل بتوقيت مصر.
export function cairoDay(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// بحث في الأكلات يتجاهل الهمزات والتشكيل والتاء المربوطة و"ال". الأقرب الأول.
export function searchFoodRows<T extends { name_ar: string; name_en?: string | null }>(foods: T[], q: string, limit = 15): T[] {
  const nq = normAr(q);
  const lq = q.trim().toLowerCase();
  const scored: { f: T; s: number }[] = [];
  for (const f of foods) {
    const n = normAr(f.name_ar);
    let s = -1;
    if (n === nq) s = 3;
    else if (n.startsWith(nq)) s = 2;
    else if (n.includes(nq)) s = 1;
    else if (lq && f.name_en?.toLowerCase().includes(lq)) s = 0;
    if (s >= 0) scored.push({ f, s });
  }
  scored.sort((a, b) => b.s - a.s || a.f.name_ar.localeCompare(b.f.name_ar, 'ar'));
  return scored.slice(0, limit).map((x) => x.f);
}
