import * as FileSystem from 'expo-file-system';
import { api, ApiError } from './api';
import { dayKey, streakFrom } from './dates';

export { dayKey, streakFrom };

export type Item = {
  name: string; grams: number; kcal: number; protein: number; carbs: number; fat: number;
  food_id: string | null; confidence: number;
};
export type MealRow = {
  id: string; title: string; eaten_at: string; photo_uri: string | null;
  meal_items: Item[];
};
export type Food = {
  id: string; name_ar: string; name_en: string | null;
  kcal_100: number; protein_100: number; carbs_100: number; fat_100: number; default_grams: number;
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

// ───────── صور الوجبات: بتتحفظ على الموبايل بس، مش بتترفع ─────────
const PHOTO_DIR = `${FileSystem.documentDirectory}meal-photos/`;

// الصورة اللي بتطلع من الكاميرا في الـ cache وممكن النظام يمسحها، فبننسخها لمكان دايم
export async function keepPhoto(uri: string): Promise<string | null> {
  try {
    await FileSystem.makeDirectoryAsync(PHOTO_DIR, { intermediates: true });
    const dest = `${PHOTO_DIR}${Date.now()}.jpg`;
    await FileSystem.copyAsync({ from: uri, to: dest });
    return dest;
  } catch {
    return null; // نحفظ الوجبة من غير صورة
  }
}

async function removePhoto(uri: string | null) {
  if (uri?.startsWith(PHOTO_DIR)) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
}

export async function removeAllPhotos() {
  await FileSystem.deleteAsync(PHOTO_DIR, { idempotent: true }).catch(() => {});
}

// ───────── API ─────────

export async function mealsForDay(d = new Date()): Promise<MealRow[]> {
  const { from, to } = dayRange(d);
  const { meals } = await api<{ meals: MealRow[] }>(`/meals?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  return meals;
}

export async function saveMeal(title: string, items: Item[], source: 'scan' | 'manual', photoUri?: string | null) {
  const { id } = await api<{ id: string }>('/meals', {
    method: 'POST',
    body: { title, source, photo_uri: photoUri ?? null, items },
  });
  return id;
}

export async function deleteMeal(meal: Pick<MealRow, 'id' | 'photo_uri'>) {
  await api(`/meals/${meal.id}`, { method: 'DELETE' });
  await removePhoto(meal.photo_uri); // ما نسيبش صور يتيمة
}

// البحث على السيرفر بيتجاهل الهمزات والتشكيل والتاء المربوطة و"ال"
export async function searchFoods(q: string): Promise<Food[]> {
  try {
    const { foods } = await api<{ foods: Food[] }>(`/foods?q=${encodeURIComponent(q)}`);
    return foods;
  } catch {
    return [];
  }
}

export async function analyzePhoto(base64: string): Promise<
  { ok: true; items: Item[]; unmatched: string[]; used: number } | { ok: false; reason: 'limit' | 'failed' }
> {
  try {
    const data = await api<{ items: Item[]; unmatched?: string[]; used: number }>('/scan', {
      method: 'POST',
      body: { image_base64: base64 },
    });
    return { ok: true, items: data.items, unmatched: data.unmatched ?? [], used: data.used };
  } catch (e) {
    return { ok: false, reason: e instanceof ApiError && e.status === 402 ? 'limit' : 'failed' };
  }
}

// بنفس تعريف "النهارده" اللي السيرفر بيحسب بيه الحد (توقيت القاهرة)
export async function todayScanCount(): Promise<number> {
  try {
    return (await api<{ used: number }>('/scan/usage')).used;
  } catch {
    return 0;
  }
}

async function summarySince(since: Date) {
  const { meals } = await api<{ meals: { eaten_at: string; kcal: number }[] }>(
    `/meals/summary?since=${encodeURIComponent(since.toISOString())}`,
  );
  return meals;
}

// أيام التسجيل في آخر 35 يوم (بتوقيت الجهاز)
export async function loggedDays(): Promise<Set<string>> {
  const since = new Date(); since.setDate(since.getDate() - 35);
  return new Set((await summarySince(since)).map((m) => dayKey(new Date(m.eaten_at))));
}

export async function kcalByDay(days = 14): Promise<{ day: string; kcal: number }[]> {
  const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
  const map = new Map<string, number>();
  for (const m of await summarySince(since)) {
    const k = dayKey(new Date(m.eaten_at));
    map.set(k, (map.get(k) ?? 0) + m.kcal);
  }
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(since); d.setDate(d.getDate() + i);
    return { day: dayKey(d), kcal: Math.round(map.get(dayKey(d)) ?? 0) };
  });
}
