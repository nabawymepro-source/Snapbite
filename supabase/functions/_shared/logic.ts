// منطق نقي (بدون Deno/Supabase) علشان يتختبر بسهولة.

export const FREE_DAILY_SCANS = 3;

export type DetectedItem = { name: string; grams: number; confidence: number };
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
    out.push({
      name: name.slice(0, 60),
      grams: Math.round(grams),
      confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0.5,
    });
  }
  return out.slice(0, 12);
}

const norm = (s: string) =>
  s
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// أقرب أكلة في القاعدة بالاسم (تطابق تام > احتواء)
export function matchFood(name: string, foods: FoodRow[]): FoodRow | null {
  const n = norm(name);
  if (!n) return null;
  let best: FoodRow | null = null;
  let bestScore = 0;
  for (const f of foods) {
    const fn = norm(f.name_ar);
    let score = 0;
    if (fn === n) score = 3;
    else if (fn.includes(n) || n.includes(fn)) score = 2;
    else {
      const a = new Set(n.split(' '));
      const shared = fn.split(' ').filter((w) => a.has(w)).length;
      if (shared > 0) score = 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return bestScore >= 1 ? best : null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

// تحويل الأصناف المكتشفة لعناصر وجبة بقيم غذائية. اللي ملهوش تطابق بيرجع بـ kcal من تقدير النموذج (إن وُجد) أو 0 ويُعلّم لمراجعة المستخدم.
export function buildMealItems(
  detected: (DetectedItem & { kcal_100?: number })[],
  foods: FoodRow[],
): { items: MealItem[]; unmatched: string[] } {
  const items: MealItem[] = [];
  const unmatched: string[] = [];
  for (const d of detected) {
    const f = matchFood(d.name, foods);
    if (f) {
      const k = d.grams / 100;
      items.push({
        name: f.name_ar,
        grams: d.grams,
        kcal: Math.round(f.kcal_100 * k),
        protein: r1(f.protein_100 * k),
        carbs: r1(f.carbs_100 * k),
        fat: r1(f.fat_100 * k),
        food_id: f.id,
        confidence: d.confidence,
      });
    } else {
      unmatched.push(d.name);
      const k = d.grams / 100;
      items.push({
        name: d.name,
        grams: d.grams,
        kcal: Math.round((d.kcal_100 ?? 0) * k),
        protein: 0,
        carbs: 0,
        fat: 0,
        food_id: null,
        confidence: Math.min(d.confidence, 0.4),
      });
    }
  }
  return { items, unmatched };
}

// RevenueCat webhook: نحدد حالة الاشتراك من نوع الحدث
const ACTIVE = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE', 'TEST']);
const ENDED = new Set(['EXPIRATION']);
// CANCELLATION: يظل مفعلاً حتى expiration_at_ms. BILLING_ISSUE: نحترم expiration.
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
