import { Alert, Linking, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { api } from '../../src/lib/api';
import { removeAllPhotos } from '../../src/lib/meals';
import { useSession } from '../../src/state/session';
import { Button } from '../../src/components/ui';
import { colors, fonts, shadow } from '../../src/theme';

export default function Account() {
  const { user, profile, premium, signOut } = useSession();

  function confirmDelete() {
    Alert.alert('حذف الحساب نهائياً؟', 'كل وجباتك وصورك ومنشوراتك هتتمسح ومينفعش ترجعها. لو عندك اشتراك، لازم تلغيه من المتجر لوحدك.', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'احذف', style: 'destructive',
        onPress: async () => {
          try {
            await api('/account', { method: 'DELETE' });
          } catch {
            return Alert.alert('ما اتحذفش', 'جرّب تاني.');
          }
          await removeAllPhotos();
          await signOut();
        },
      },
    ]);
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 26, textAlign: 'left' }}>حسابي</Text>
        <View style={[{ backgroundColor: '#fff', borderRadius: 24, padding: 18, gap: 4 }, shadow]}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 17, textAlign: 'left' }}>{profile?.display_name || 'مستخدم Snapbite'}</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'left' }}>{user?.email}</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'left', marginTop: 8 }}>
            هدفك: {profile?.kcal_goal} سعر · بروتين {profile?.protein_goal} · كارب {profile?.carbs_goal} · دهون {profile?.fat_goal}
          </Text>
        </View>
        <View style={[{ backgroundColor: premium ? '#EAF6EE' : colors.ink, borderRadius: 24, padding: 18, gap: 12 }, shadow]}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 18, textAlign: 'left', color: premium ? colors.ink : '#fff' }}>
            {premium ? 'Snapbite Plus مفعّل' : 'Snapbite Plus'}
          </Text>
          {!premium && (
            <>
              <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: '#BDBDBD', textAlign: 'left' }}>مسح وجبات بلا حد بدل 3 في اليوم.</Text>
              <Button title="اعرف أكتر" kind="solid" onPress={() => router.push('/paywall')} />
            </>
          )}
        </View>
        <View style={{ gap: 10, marginTop: 8 }}>
          <Button title="تسجيل الخروج" kind="outline" onPress={signOut} />
          <Button title="حذف الحساب" kind="outline" onPress={confirmDelete} />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 20 }}>
          <Text onPress={() => Linking.openURL('https://example.com/privacy')} style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.muted }}>سياسة الخصوصية</Text>
          <Text onPress={() => Linking.openURL('https://example.com/terms')} style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.muted }}>الشروط</Text>
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.faint, textAlign: 'center' }}>
          الأرقام تقديرية ومش بديل لاستشارة طبية أو أخصائي تغذية.
        </Text>
        <View />
      </ScrollView>
    </SafeAreaView>
  );
}
