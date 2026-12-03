import { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { colors, fonts } from '../src/theme';
import { rescale, saveMeal, sum } from '../src/lib/meals';
import { getDraft, setDraft } from '../src/state/draft';
import { supabase } from '../src/lib/supabase';
import { useSession } from '../src/state/session';

export default function Result() {
  const { session, profile } = useSession();
  const draft = useMemo(() => getDraft(), []);
  const [base, setBase] = useState(draft?.items ?? []);
  const [grams, setGrams] = useState((draft?.items ?? []).map((i) => i.grams));
  const [busy, setBusy] = useState(false);

  if (!draft || !session) {
    return <SafeAreaView style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Pressable onPress={() => router.replace('/(tabs)')}><Text style={{ fontFamily: fonts.semibold, fontSize: 16 }}>رجوع للرئيسية</Text></Pressable></SafeAreaView>;
  }

  const items = base.map((it, i) => rescale(it, grams[i]));
  const total = sum(items);
  const goal = profile?.kcal_goal ?? 2000;

  const bump = (i: number, d: number) => setGrams((g) => g.map((v, idx) => (idx === i ? Math.max(10, v + d) : v)));
  const remove = (i: number) => {
    if (base.length === 1) return;
    setBase((b) => b.filter((_, idx) => idx !== i));
    setGrams((g) => g.filter((_, idx) => idx !== i));
  };

  async function save() {
    setBusy(true);
    try {
      let photoPath: string | null = null;
      if (draft!.photoBase64) {
        const path = `${session!.user.id}/${Date.now()}.jpg`;
        const bytes = Uint8Array.from(atob(draft!.photoBase64), (c) => c.charCodeAt(0));
        const { error } = await supabase.storage.from('meal-photos').upload(path, bytes, { contentType: 'image/jpeg' });
        if (!error) photoPath = path; // لو فشل الرفع نحفظ الوجبة من غير صورة
      }
      await saveMeal(session!.user.id, draft!.title, items, draft!.source, photoPath);
      setDraft(null);
      router.dismissAll();
      router.replace('/(tabs)');
    } catch {
      setBusy(false);
      Alert.alert('ما اتحفظتش', 'اتأكد من النت وجرّب تاني.');
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ height: 240, backgroundColor: '#E6DCCF', alignItems: 'center', justifyContent: 'center' }}>
        {draft.photoUri ? <Image source={{ uri: draft.photoUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <Ionicons name="restaurant" size={80} color="#9C5A32" />}
        <SafeAreaView edges={['top']} style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
          <View style={{ padding: 18, flexDirection: 'row' }}>
            <Pressable accessibilityLabel="رجوع" onPress={() => router.back()} style={round}><Ionicons name="chevron-forward" size={22} color="#fff" /></Pressable>
          </View>
        </SafeAreaView>
      </View>

      <ScrollView style={{ marginTop: -30, backgroundColor: '#fff', borderTopLeftRadius: 30, borderTopRightRadius: 30 }} contentContainerStyle={{ padding: 18, gap: 12, paddingBottom: 130 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 22, textAlign: 'left' }}>{draft.title}</Text>

        <View style={{ backgroundColor: colors.bg, borderRadius: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="flame" size={24} color={colors.ink} /></View>
          <View>
            <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.muted, textAlign: 'left' }}>سعرات</Text>
            <Text style={{ fontFamily: fonts.bold, fontSize: 30 }}>{total.kcal}</Text>
          </View>
          <Text style={{ marginStart: 'auto', fontFamily: fonts.regular, fontSize: 12, color: colors.muted }}>{Math.round((total.kcal / goal) * 100)}% من هدفك</Text>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['بروتين', total.protein, colors.protein], ['كارب', total.carbs, colors.carbs], ['دهون', total.fat, colors.fat]] as const).map(([label, v, c]) => (
            <View key={label} style={{ flex: 1, backgroundColor: colors.bg, borderRadius: 18, padding: 12 }}>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted, textAlign: 'left' }}><Text style={{ color: c }}>● </Text>{label}</Text>
              <Text style={{ fontFamily: fonts.bold, fontSize: 18, textAlign: 'left' }}>{Math.round(v)} جم</Text>
            </View>
          ))}
        </View>

        {draft.unmatched.length > 0 && (
          <View style={{ backgroundColor: '#FFF4E2', borderRadius: 18, padding: 14 }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: 13, textAlign: 'left' }}>
              {draft.unmatched.join('، ')}: مش في قاعدة الأكلات، فقيمها تقدير من الصورة. راجعها، أو بدّلها بالبحث.
            </Text>
          </View>
        )}

        <Text style={{ fontFamily: fonts.semibold, fontSize: 16, textAlign: 'left' }}>المكونات</Text>
        {items.map((r, i) => (
          <View key={`${r.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: i < items.length - 1 ? 1 : 0, borderBottomColor: colors.line, paddingBottom: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 15, textAlign: 'left' }}>{r.name}</Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: r.confidence < 0.6 ? '#8A4B06' : colors.muted, textAlign: 'left' }}>
                {r.kcal} سعر · {r.confidence < 0.6 ? 'تقديري' : 'متأكد'}
              </Text>
            </View>
            <Pressable accessibilityLabel={`قلّل ${r.name}`} onPress={() => bump(i, -10)} style={stepBox}><Text style={{ fontSize: 20 }}>−</Text></Pressable>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 14, minWidth: 54, textAlign: 'center' }}>{r.grams} جم</Text>
            <Pressable accessibilityLabel={`زوّد ${r.name}`} onPress={() => bump(i, 10)} style={stepBox}><Text style={{ fontSize: 20 }}>+</Text></Pressable>
            {items.length > 1 && (
              <Pressable accessibilityLabel={`احذف ${r.name}`} onPress={() => remove(i)} style={{ width: 36, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="trash-outline" size={18} color={colors.muted} />
              </Pressable>
            )}
          </View>
        ))}
      </ScrollView>

      <SafeAreaView edges={['bottom']} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#fff', paddingHorizontal: 18, paddingTop: 10, flexDirection: 'row', gap: 10 }}>
        <Pressable onPress={() => router.replace('/search')} style={{ flex: 1, minHeight: 54, borderRadius: 999, borderWidth: 1.5, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15 }}>ابحث بدل النتيجة</Text>
        </Pressable>
        <Pressable onPress={save} disabled={busy} style={{ flex: 1, minHeight: 54, borderRadius: 999, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: '#fff' }}>{busy ? 'بيحفظ...' : 'احفظ'}</Text>
        </Pressable>
      </SafeAreaView>
    </View>
  );
}

const round = { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' } as const;
const stepBox = { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#E3E3E3', backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' } as const;
