import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { searchFoods } from '../src/lib/meals';
import { getDraft, setDraft } from '../src/state/draft';
import { colors, fonts } from '../src/theme';

type Food = { id: string; name_ar: string; kcal_100: number; protein_100: number; carbs_100: number; fat_100: number; default_grams: number };

export default function Add() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Food[]>([]);

  useEffect(() => {
    const t = setTimeout(async () => setRows((await searchFoods(q.trim())) as Food[]), 250);
    return () => clearTimeout(t);
  }, [q]);

  function pick(f: Food) {
    const k = f.default_grams / 100;
    const r1 = (x: number) => Math.round(x * 10) / 10;
    // لو جاي من نتيجة مسح، نحتفظ بالصورة مع الوجبة
    const prev = getDraft();
    setDraft({
      title: f.name_ar, source: 'manual', unmatched: [],
      photoUri: prev?.photoUri, photoBase64: prev?.photoBase64,
      items: [{ name: f.name_ar, grams: f.default_grams, kcal: Math.round(f.kcal_100 * k), protein: r1(f.protein_100 * k), carbs: r1(f.carbs_100 * k), fat: r1(f.fat_100 * k), food_id: f.id, confidence: 1 }],
    });
    router.replace('/result');
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: 18, gap: 12, flex: 1 }}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Pressable accessibilityLabel="رجوع" onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="chevron-forward" size={24} />
          </Pressable>
          <TextInput autoFocus value={q} onChangeText={setQ} placeholder="ابحث: كشري، فراخ، فول..." placeholderTextColor={colors.faint}
            style={{ flex: 1, minHeight: 50, borderRadius: 16, backgroundColor: '#fff', paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 16, textAlign: 'left' }} />
        </View>
        <FlatList data={rows} keyExtractor={(f) => f.id} keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={{ fontFamily: fonts.regular, color: colors.muted, textAlign: 'center', marginTop: 40 }}>مفيش نتايج</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => pick(item)} style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.line }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 16 }}>{item.name_ar}</Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.muted }}>{Math.round(item.kcal_100)} سعر / 100 جم</Text>
            </Pressable>
          )} />
      </View>
    </SafeAreaView>
  );
}
