import { supabase } from './supabase';
import { dayKey, streakFrom } from './dates';

export { dayKey, streakFrom };

export type Item = {
  name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number;
  food_id: string | null; confidence: number;
};
export type MealRow = {
  id: string; title: string; eaten_at: string; photo_path: string | null;
  photo_url?: string | null;
  meal_items: Item[];
};

export const sum = (items: Pick<Item, 'kcal' | 'protein' | 'carbs' | 'fat'>[]) =>
  items.reduce(
    (a, i) => ({ kcal: a.kcal + i.kcal, protein: a.protein + i.protein, carbs: a.carbs + i.carbs, fat: a.fat + i.fat }),
    { kcal: 0, protein: 0, carbs: 0, fat: 0 },
  );

// إعادة حساب عنصر لما الجرامات تتغير (نسبة من القيم الأصلية)
export function rescale(it: Item, grams: number): Item {
  const k = it.grams > 0 ? grams / it.grams : 1;
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return { ...it, grams, kcal: Math.round(it.kcal * k), protein: r1(it.protein * k), carbs: r1(it.carbs * k), fat: r1(it.fat * k) };
}

export function dayRange(d = new Date()) {
  const a = new Date(d); a.setHours(0, 0, 0, 0);
  const b = new Date(a); b.setDate(b.getDate() + 1);
  return { from: a.toISOString(), to: b.toISOString() };
}

const PHOTOS = 'meal-photos';

export async function mealsForDay(d = new Date()): Promise<MealRow[]> {
  const { from, to } = dayRange(d);
  const { data, error } = await supabase
    .from('meals')
    .select('id,title,eaten_at,photo_path,meal_items(name,grams,kcal,protein,carbs,fat,food_id,confidence)')
    .gte('eaten_at', from).lt('eaten_at', to)
    .order('eaten_at', { ascending: false });
  if (error) throw error;
  const meals = (data ?? []) as MealRow[];

  // الصور خاصة، فبنعمل لينكات مؤقتة (ساعة) للعرض. لو فشلت الوجبة تتعرض بأيقونة.
  const paths = meals.map((m) => m.photo_path).filter((p): p is string => Boolean(p));
  if (paths.length) {
    const { data: signed } = await supabase.storage.from(PHOTOS).createSignedUrls(paths, 3600);
    const byPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    for (const m of meals) m.photo_url = m.photo_path ? byPath.get(m.photo_path) ?? null : null;
  }
  return meals;
}

export async function saveMeal(userId: string, title: string, items: Item[], source: 'scan' | 'manual', photoPath?: string | null) {
  const { data: meal, error } = await supabase
    .from('meals').insert({ user_id: userId, title, source, photo_path: photoPath ?? null }).select('id').single();
  if (error) throw error;
  const { error: e2 } = await supabase.from('meal_items').insert(items.map((i) => ({ ...i, meal_id: meal.id, user_id: userId })));
  if (e2) {
    await supabase.from('meals').delete().eq('id', meal.id); // لا نترك وجبة فاضية
    throw e2;
  }
  return meal.id as string;
}

export async function deleteMeal(meal: Pick<MealRow, 'id' | 'photo_path'>) {
  const { error } = await supabase.from('meals').delete().eq('id', meal.id);
  if (error) throw error;
  if (meal.photo_path) await supabase.storage.from(PHOTOS).remove([meal.photo_path]); // ما نسيبش صور يتيمة
}

// البحث على السيرفر بيتجاهل الهمزات والتشكيل والتاء المربوطة و"ال" (search_foods في 0002_fixes.sql)
export async function searchFoods(q: string) {
  const { data } = await supabase.rpc('search_foods', { q });
  return data ?? [];
}

export async function analyzePhoto(base64: string): Promise<
  { ok: true; items: Item[]; unmatched: string[]; used: number } | { ok: false; reason: 'limit' | 'failed' }
> {
  const { data, error } = await supabase.functions.invoke('analyze-meal', { body: { image_base64: base64 } });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    return { ok: false, reason: status === 402 ? 'limit' : 'failed' };
  }
  return { ok: true, items: data.items, unmatched: data.unmatched ?? [], used: data.used };
}

// بنفس تعريف "النهارده" اللي السيرفر بيحسب بيه الحد (توقيت مصر)
export async function todayScanCount(): Promise<number> {
  const { data } = await supabase.rpc('scans_used_today');
  return typeof data === 'number' ? data : 0;
}

// أيام التسجيل في آخر 35 يوم (بتوقيت الجهاز)
export async function loggedDays(): Promise<Set<string>> {
  const since = new Date(); since.setDate(since.getDate() - 35);
  const { data } = await supabase.from('meals').select('eaten_at').gte('eaten_at', since.toISOString());
  return new Set((data ?? []).map((m: { eaten_at: string }) => dayKey(new Date(m.eaten_at))));
}

export async function kcalByDay(days = 14): Promise<{ day: string; kcal: number }[]> {
  const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
  const { data } = await supabase.from('meals').select('eaten_at,meal_items(kcal)').gte('eaten_at', since.toISOString());
  const map = new Map<string, number>();
  for (const m of (data ?? []) as { eaten_at: string; meal_items: { kcal: number }[] }[]) {
    const k = dayKey(new Date(m.eaten_at));
    map.set(k, (map.get(k) ?? 0) + m.meal_items.reduce((a, i) => a + i.kcal, 0));
  }
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(since); d.setDate(d.getDate() + i);
    return { day: dayKey(d), kcal: Math.round(map.get(dayKey(d)) ?? 0) };
  });
}
