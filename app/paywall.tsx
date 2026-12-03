import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, Text, View } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { colors, fonts, shadow } from '../src/theme';
import { buy, getPackages, restore } from '../src/lib/purchases';
import { useSession } from '../src/state/session';
import { supabase } from '../src/lib/supabase';

// بعد الشراء/الاسترجاع: نطلب من السيرفر يقرأ الاشتراك من RevenueCat ويحدّث entitlements فوراً.
// لو المزامنة فشلت (مثلاً REVENUECAT_API_KEY مش متظبط)، نستنى الـ webhook شوية.
async function syncPremium() {
  const { error } = await supabase.functions.invoke('sync-entitlement');
  if (error) await new Promise((res) => setTimeout(res, 3000));
}

const perks: { icon: keyof typeof Ionicons.glyphMap; title: string; sub: string }[] = [
  { icon: 'scan', title: 'مسح وجبات بلا حد', sub: 'بدل 3 في اليوم' },
  { icon: 'sparkles', title: 'نصيحة لكل وجبة', sub: 'مناسبة لهدفك، ولا تقلّل الكمية' },
  { icon: 'stats-chart', title: 'تحليل أسبوعي', sub: 'اتجاه الوزن والماكروز في صفحة واحدة' },
];


export default function Paywall() {
  const { refresh } = useSession();
  const [plan, setPlan] = useState<'annual' | 'monthly'>('annual');
  const [pk, setPk] = useState<{ monthly?: PurchasesPackage; annual?: PurchasesPackage } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => { getPackages().then(setPk); }, []);

  // الأسعار بتيجي من المتجر عبر RevenueCat (بالعملة المحلية)، مش مكتوبة في الكود.
  const plans = [
    { id: 'annual' as const, name: 'سنوي', pkg: pk?.annual, sub: 'وفّر مع الاشتراك السنوي', badge: 'الأفضل' },
    { id: 'monthly' as const, name: 'شهري', pkg: pk?.monthly, sub: 'في الشهر' },
  ].filter((p) => p.pkg);

  async function onBuy() {
    const pkg = plans.find((p) => p.id === plan)?.pkg ?? plans[0]?.pkg;
    if (!pkg) return;
    setBusy(true);
    const r = await buy(pkg);
    if (r === 'ok') {
      await syncPremium();
      await refresh();
      setBusy(false);
      router.back();
    } else {
      setBusy(false);
      if (r === 'error') Alert.alert('الدفع ما تمّش', 'جرّب تاني أو راجع بيانات الدفع في المتجر.');
    }
  }

  async function onRestore() {
    setBusy(true);
    const ok = await restore();
    if (ok) { await syncPremium(); await refresh(); }
    setBusy(false);
    Alert.alert(ok ? 'تم استرجاع اشتراكك' : 'مفيش اشتراك نشط لاسترجاعه');
    if (ok) router.back();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable accessibilityLabel="إغلاق" onPress={() => router.back()} style={[{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }, shadow]}>
            <Ionicons name="close" size={22} />
          </Pressable>
          <Pressable onPress={onRestore} disabled={busy} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.muted }}>استرجاع المشتريات</Text>
          </Pressable>
        </View>

        <View style={{ backgroundColor: colors.ink, borderRadius: 28, padding: 22, gap: 10 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: '#BDBDBD', textAlign: 'left' }}>Snapbite Plus</Text>
          <Text style={{ fontFamily: fonts.bold, fontSize: 28, lineHeight: 36, color: '#fff', textAlign: 'left' }}>صوّر كل وجباتك من غير حد</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 14, lineHeight: 22, color: '#BDBDBD', textAlign: 'left' }}>
            المسح المجاني 3 مرات في اليوم. التسجيل بالكتابة دايماً مجاني.
          </Text>
        </View>

        <View style={[{ backgroundColor: '#fff', borderRadius: 24, paddingHorizontal: 18 }, shadow]}>
          {perks.map((p, i) => (
            <View key={p.title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, borderBottomWidth: i < perks.length - 1 ? 1 : 0, borderBottomColor: '#F0F0F0' }}>
              <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: colors.chip, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={p.icon} size={20} color={colors.ink} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 15, textAlign: 'left' }}>{p.title}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.muted, textAlign: 'left' }}>{p.sub}</Text>
              </View>
            </View>
          ))}
        </View>

        {pk === undefined && <ActivityIndicator style={{ marginTop: 20 }} />}
        {pk !== undefined && plans.length === 0 && (
          <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 12 }}>
            الاشتراك غير متاح حالياً على الجهاز ده. جرّب لاحقاً.
          </Text>
        )}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
          {plans.map((p) => {
            const on = plan === p.id;
            return (
              <Pressable
                key={p.id}
                accessibilityState={{ selected: on }}
                onPress={() => setPlan(p.id)}
                style={{ flex: 1, backgroundColor: '#fff', borderRadius: 20, padding: 14, paddingTop: 18, gap: 4, borderWidth: on ? 2 : 1.5, borderColor: on ? colors.ink : '#DADADA' }}
              >
                {p.badge && (
                  <View style={{ position: 'absolute', top: -11, right: 12, backgroundColor: colors.ink, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
                    <Text style={{ color: '#fff', fontFamily: fonts.semibold, fontSize: 11 }}>{p.badge}</Text>
                  </View>
                )}
                <Text style={{ fontFamily: fonts.semibold, fontSize: 15, textAlign: 'left' }}>{p.name}</Text>
                <Text style={{ fontFamily: fonts.bold, fontSize: 20, textAlign: 'left' }}>{p.pkg!.product.priceString}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted, textAlign: 'left' }}>{p.sub}</Text>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={onBuy}
          disabled={busy || plans.length === 0}
          style={{ opacity: busy || plans.length === 0 ? 0.5 : 1, minHeight: 58, borderRadius: 999, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 10 }}
        >
          <Text style={{ fontFamily: fonts.semibold, fontSize: 17, color: '#fff' }}>{busy ? 'لحظة...' : 'اشترك'}</Text>
        </Pressable>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted, textAlign: 'center' }}>
          تقدر تلغي في أي وقت من إعدادات المتجر
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
