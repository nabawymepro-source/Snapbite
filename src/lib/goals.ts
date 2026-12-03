// حساب الأهداف (Mifflin-St Jeor). دالة نقية.
export type Profile = {
  sex: 'male' | 'female';
  birth_year: number;
  height_cm: number;
  weight_kg: number;
  goal: 'lose' | 'maintain' | 'gain';
  activity: 'low' | 'light' | 'moderate' | 'high';
};
const FACTOR = { low: 1.2, light: 1.375, moderate: 1.55, high: 1.725 } as const;
const ADJ = { lose: -450, maintain: 0, gain: 350 } as const;

export function computeGoals(p: Profile, year = new Date().getFullYear()) {
  const age = Math.max(14, year - p.birth_year);
  const bmr = 10 * p.weight_kg + 6.25 * p.height_cm - 5 * age + (p.sex === 'male' ? 5 : -161);
  const kcal = Math.max(1200, Math.round((bmr * FACTOR[p.activity] + ADJ[p.goal]) / 10) * 10);
  const protein = Math.round(p.weight_kg * (p.goal === 'lose' ? 2.0 : 1.8));
  const fat = Math.round((kcal * 0.27) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, carbs, fat };
}
