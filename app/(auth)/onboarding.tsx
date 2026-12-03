import { useState } from 'react';
import { Alert, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../src/lib/supabase';
import { computeGoals, type Profile } from '../../src/lib/goals';
import { localDateISO } from '../../src/lib/dates';
import { useSession } from '../../src/state/session';
import { Button, Chips, Field } from '../../src/components/ui';
import { colors, fonts } from '../../src/theme';

const label = (t: string) => <Text style={{ fontFamily: fonts.semibold, fontSize: 15, textAlign: 'left' }}>{t}</Text>;

export default function Onboarding() {
  const { session, refresh } = useSession();
  const [name, setName] = useState('');
  const [sex, setSex] = useState<Profile['sex'] | null>(null);
  const [year, setYear] = useState('');
  const [h, setH] = useState('');
  const [w, setW] = useState('');
  const [goal, setGoal] = useState<Profile['goal'] | null>('maintain');
  const [activity, setActivity] = useState<Profile['activity'] | null>('light');
  const [busy, setBusy] = useState(false);

  async function save() {
    const by = Number(year), hc = Number(h), wk = Number(w);
    if (!sex || !goal || !activity) return Alert.alert('كمّل الاختيارات');
    if (!(by > 1930 && by <= new Date().getFullYear() - 14)) return Alert.alert('سنة الميلاد مش مظبوطة');
    if (!(hc >= 120 && hc <= 230)) return Alert.alert('الطول بالسنتيمتر (120–230)');
    if (!(wk >= 30 && wk <= 300)) return Alert.alert('الوزن بالكيلو (30–300)');
    const g = computeGoals({ sex, birth_year: by, height_cm: hc, weight_kg: wk, goal, activity });
    setBusy(true);
    const uid = session!.user.id;
    const { error } = await supabase.from('profiles').update({
      display_name: name.trim() || null, sex, birth_year: by, height_cm: hc, weight_kg: wk, goal, activity,
      kcal_goal: g.kcal, protein_goal: g.protein, carbs_goal: g.carbs, fat_goal: g.fat, onboarded: true,
    }).eq('id', uid);
    if (!error) await supabase.from('weight_logs').upsert({ user_id: uid, weight_kg: wk, logged_on: localDateISO() }, { onConflict: 'user_id,logged_on' });
    setBusy(false);
    if (error) return Alert.alert('حصلت مشكلة', error.message);
    await refresh();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontFamily: fonts.bold, fontSize: 26, textAlign: 'left' }}>خلّينا نظبط هدفك</Text>
        <Field label="اسمك (اختياري، بيظهر في المجتمع)" value={name} onChangeText={setName} maxLength={30} />
        {label('النوع')}
        <Chips value={sex} onChange={setSex} options={[{ v: 'male', label: 'ذكر' }, { v: 'female', label: 'أنثى' }]} />
        <Field label="سنة الميلاد" value={year} onChangeText={setYear} keyboardType="number-pad" maxLength={4} placeholder="1996" />
        <Field label="الطول (سم)" value={h} onChangeText={setH} keyboardType="number-pad" maxLength={3} />
        <Field label="الوزن (كجم)" value={w} onChangeText={setW} keyboardType="decimal-pad" maxLength={5} />
        {label('هدفك')}
        <Chips value={goal} onChange={setGoal} options={[{ v: 'lose', label: 'تنزيل وزن' }, { v: 'maintain', label: 'ثبات' }, { v: 'gain', label: 'زيادة وزن' }]} />
        {label('مستوى نشاطك')}
        <Chips value={activity} onChange={setActivity} options={[{ v: 'low', label: 'قليل' }, { v: 'light', label: 'خفيف' }, { v: 'moderate', label: 'متوسط' }, { v: 'high', label: 'عالي' }]} />
        <Button title="ابدأ" onPress={save} loading={busy} />
      </ScrollView>
    </SafeAreaView>
  );
}
