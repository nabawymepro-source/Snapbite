// دوال تواريخ نقية
export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

export function streakFrom(days: Set<string>, today = new Date()): number {
  let n = 0;
  const d = new Date(today);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // اليوم لسه ما اتسجلش؟ السلسلة لسه حية من إمبارح
  while (days.has(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// تاريخ اليوم بتوقيت الجهاز بصيغة YYYY-MM-DD (toISOString بيرجّع تاريخ UTC، وده بيغلط بعد نص الليل في مصر)
export const localDateISO = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
