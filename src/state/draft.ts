import type { Item } from '../lib/meals';
// مسودة الوجبة اللي بتتعدّل في شاشة النتيجة (أسهل من تمرير بيانات كبيرة في الـ params)
export type Draft = { title: string; items: Item[]; photoUri?: string; photoBase64?: string; source: 'scan' | 'manual'; unmatched: string[] };
let current: Draft | null = null;
export const setDraft = (d: Draft | null) => { current = d; };
export const getDraft = () => current;
