import { useCallback, useState } from 'react';
import { Alert, Image, ScrollView, Text, View, Pressable, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { Ring } from '../../src/components/Ring';
import { colors, fonts, shadow } from '../../src/theme';
import { deleteMeal, loggedDays, mealsForDay, streakFrom, sum, dayKey, type MealRow } from '../../src/lib/meals';
import { useSession } from '../../src/state/session';

const AR_DAYS = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س']; // الأحد أولاً (Date.getDay)

function MacroCard({
  label,
  left,
  progress,
  color,
  icon,
}: {
  label: string;
  left: number;
  progress: number;
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  return (
    <View style={[{ flex: 1, backgroundColor: '#fff', borderRadius: 22, padding: 14, gap: 12 }, shadow]}>
      <View>
        <Text style={{ fontFamily: fonts.bold, fontSize: 20, textAlign: 'left' }}>{left} جم</Text>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted, textAlign: 'left' }}>
          {label} باقي
        </Text>
      </View>
      <View style={{ alignSelf: 'center' }}>
        <Ring size={62} stroke={6} progress={progress} color={color} track="#F3F3F3">
          <Ionicons name={icon} size={20} color={color} />
        </Ring>
      </View>
    </View>
  );
}

export default function Home() {
  const { profile } = useSession();
  const [meals, setMeals] = useState<MealRow[]>([]);
  const [logged, setLogged] = useState<Set<string>>(new Set());
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, d] = await Promise.all([mealsForDay(), loggedDays()]);
      setMeals(m);
      setLogged(d);
    } catch {}
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const goals = { kcal: profile?.kcal_goal ?? 2000, protein: profile?.protein_goal ?? 140, carbs: profile?.carbs_goal ?? 220, fat: profile?.fat_goal ?? 65 };
  const totals = sum(meals.flatMap((m) => m.meal_items));
  const streak = streakFrom(logged);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return { l: AR_DAYS[d.getDay()], d: d.getDate(), done: logged.has(dayKey(d)), today: i === 6 };
  });
  const left = Math.max(goals.kcal - Math.round(totals.kcal), 0);
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 24 }}>Snapbite</Text>
          <View
            style={[
              { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fff', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
              shadow,
            ]}
          >
            <Ionicons name="flame" size={16} color={colors.streak} />
            <Text style={{ fontFamily: fonts.semibold, fontSize: 15 }}>{streak}</Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {days.map((d) => (
            <View key={d.d} style={{ alignItems: 'center', gap: 6 }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: d.today ? colors.ink : 'transparent',
                  borderWidth: d.today ? 0 : 1.5,
                  borderStyle: d.done ? 'solid' : 'dashed',
                  borderColor: d.done ? colors.ink : '#BDBDBD',
                }}
              >
                <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: d.today ? '#fff' : colors.ink }}>{d.l}</Text>
              </View>
              <Text style={{ fontFamily: d.today ? fonts.bold : fonts.medium, fontSize: 13 }}>{d.d}</Text>
            </View>
          ))}
        </View>

        <View
          style={[
            { backgroundColor: '#fff', borderRadius: 26, padding: 22, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
            shadow,
          ]}
        >
          <View>
            <Text style={{ fontFamily: fonts.bold, fontSize: 52, lineHeight: 58, textAlign: 'left' }}>{left}</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 15, color: colors.muted, textAlign: 'left' }}>سعر باقي</Text>
          </View>
          <Ring size={104} stroke={8} progress={Math.min(totals.kcal / goals.kcal, 1)} color={colors.ink}>
            <Ionicons name="flame" size={30} color={colors.ink} />
          </Ring>
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <MacroCard label="بروتين" left={Math.max(Math.round(goals.protein - totals.protein), 0)} progress={Math.min(totals.protein / goals.protein, 1)} color={colors.protein} icon="barbell" />
          <MacroCard label="كارب" left={Math.max(Math.round(goals.carbs - totals.carbs), 0)} progress={Math.min(totals.carbs / goals.carbs, 1)} color={colors.carbs} icon="leaf" />
          <MacroCard label="دهون" left={Math.max(Math.round(goals.fat - totals.fat), 0)} progress={Math.min(totals.fat / goals.fat, 1)} color={colors.fat} icon="water" />
        </View>

        <Text style={{ fontFamily: fonts.semibold, fontSize: 18, textAlign: 'left' }}>اتسجّل مؤخراً</Text>

        {meals.length === 0 && (
          <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center', paddingVertical: 24 }}>
            لسه ما سجّلتش حاجة النهارده. اضغط + وصوّر أول وجبة.
          </Text>
        )}
        {meals.map((m) => {
          const t = sum(m.meal_items);
          return (
            <View key={m.id} style={[{ backgroundColor: '#fff', borderRadius: 22, padding: 12, flexDirection: 'row', gap: 12, alignItems: 'center' }, shadow]}>
              <View style={{ width: 84, height: 84, borderRadius: 16, backgroundColor: '#EDE4D9', alignItems: 'center', justifyContent: 'center' }}>
                {m.photo_url ? <Image source={{ uri: m.photo_url }} style={{ width: 84, height: 84, borderRadius: 16 }} /> : <Ionicons name="restaurant" size={30} color="#9C5A32" />}
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 15, flexShrink: 1 }}>{m.title}</Text>
                  <Text style={{ fontFamily: fonts.regular, fontSize: 11, color: colors.muted, backgroundColor: colors.chip, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 }}>
                    {new Date(m.eaten_at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' })}
                  </Text>
                </View>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 15, textAlign: 'left' }}>{Math.round(t.kcal)} سعر</Text>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Text style={{ fontFamily: fonts.regular, fontSize: 12 }}><Text style={{ color: colors.protein }}>● </Text>{Math.round(t.protein)}جم</Text>
                  <Text style={{ fontFamily: fonts.regular, fontSize: 12 }}><Text style={{ color: colors.carbs }}>● </Text>{Math.round(t.carbs)}جم</Text>
                  <Text style={{ fontFamily: fonts.regular, fontSize: 12 }}><Text style={{ color: colors.fat }}>● </Text>{Math.round(t.fat)}جم</Text>
                </View>
              </View>
              <Pressable accessibilityLabel="احذف الوجبة" onPress={() => Alert.alert('تحذف الوجبة؟', m.title, [{ text: 'إلغاء', style: 'cancel' }, { text: 'احذف', style: 'destructive', onPress: async () => { try { await deleteMeal(m); } catch { Alert.alert('ما اتحذفتش', 'جرّب تاني.'); } load(); } }])} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="trash-outline" size={18} color={colors.muted} />
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}
