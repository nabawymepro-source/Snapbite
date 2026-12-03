import { supabase } from './supabase';

export type Item = {
  name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number;
  food_id: string | null; confidence: number;
};
export type MealRow = {
  id: string; title: string; eaten_at: string; photo_path: string | null;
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

export async function mealsForDay(d = new Date()): Promise<MealRow[]> {
  const { from, to } = dayRange(d);
  const { data, error } = await supabase
    .from('meals')
    .select('id,title,eaten_at,photo_path,meal_items(name,grams,kcal,protein,carbs,fat,food_id,confidence)')
    .gte('eaten_at', from).lt('eaten_at', to)
    .order('eaten_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as MealRow[];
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

export async function deleteMeal(id: string) {
  const { error } = await supabase.from('meals').delete().eq('id', id);
  if (error) throw error;
}

export async function searchFoods(q: string) {
  const { data } = await supabase.from('foods').select('*').ilike('name_ar', `%${q}%`).limit(15);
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

export async function todayScanCount(userId: string): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  const { data } = await supabase.from('scan_usage').select('count').eq('user_id', userId).eq('day', day).maybeSingle();
  return data?.count ?? 0;
}

// أيام التسجيل في آخر 30 يوم (بتوقيت الجهاز) + السلسلة الحالية
export { dayKey, streakFrom };
import { dayKey, streakFrom } from './dates';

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
