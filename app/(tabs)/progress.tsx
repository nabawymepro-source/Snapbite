import { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { supabase } from '../../src/lib/supabase';
import { kcalByDay } from '../../src/lib/meals';
import { localDateISO } from '../../src/lib/dates';
import { useSession } from '../../src/state/session';
import { Button } from '../../src/components/ui';
import { colors, fonts, shadow } from '../../src/theme';

export default function Progress() {
  const { session, profile } = useSession();
  const [days, setDays] = useState<{ day: string; kcal: number }[]>([]);
  const [weights, setWeights] = useState<{ logged_on: string; weight_kg: number }[]>([]);
  const [w, setW] = useState('');

  const load = useCallback(async () => {
    setDays(await kcalByDay(14));
    const { data } = await supabase.from('weight_logs').select('logged_on,weight_kg').order('logged_on', { ascending: false }).limit(10);
    setWeights(data ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function addWeight() {
    const v = Number(w.replace(',', '.'));
    if (!(v >= 20 && v <= 400)) return Alert.alert('الوزن مش مظبوط');
    const { error } = await supabase.from('weight_logs').upsert({ user_id: session!.user.id, weight_kg: v, logged_on: localDateISO() }, { onConflict: 'user_id,logged_on' });
    if (error) return Alert.alert('حصلت مشكلة', error.message);
    setW(''); load();
  }

  const goal = profile?.kcal_goal ?? 2000;
  const max = Math.max(goal * 1.3, ...days.map((d) => d.kcal), 1);
  const logged = days.filter((d) => d.kcal > 0);
  const avg = logged.length ? Math.round(logged.reduce((a, d) => a + d.kcal, 0) / logged.length) : 0;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontFamily: fonts.bold, fontSize: 26, textAlign: 'left' }}>التقدم</Text>

        <View style={[{ backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 14 }, shadow]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 16 }}>السعرات آخر 14 يوم</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.muted }}>المتوسط {avg}</Text>
          </View>
          <View style={{ height: 130, flexDirection: 'row', alignItems: 'flex-end', gap: 4 }}>
            {days.map((d) => (
              <View key={d.day} style={{ flex: 1, height: Math.max((d.kcal / max) * 130, 3), borderRadius: 4, backgroundColor: d.kcal === 0 ? colors.line : d.kcal > goal ? colors.carbs : colors.ink }} />
            ))}
          </View>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted, textAlign: 'left' }}>البرتقالي = أعلى من هدفك ({goal} سعر)</Text>
        </View>

        <View style={[{ backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 12 }, shadow]}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 16, textAlign: 'left' }}>الوزن</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TextInput value={w} onChangeText={setW} keyboardType="decimal-pad" placeholder="وزنك النهارده (كجم)" placeholderTextColor={colors.faint}
              style={{ flex: 1, minHeight: 50, borderRadius: 16, backgroundColor: colors.bg, paddingHorizontal: 14, fontFamily: fonts.regular, fontSize: 16, textAlign: 'left' }} />
            <View style={{ width: 90 }}><Button title="سجّل" onPress={addWeight} /></View>
          </View>
          {weights.map((x) => (
            <View key={x.logged_on} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
              <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.muted }}>{x.logged_on}</Text>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 14 }}>{x.weight_kg} كجم</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
