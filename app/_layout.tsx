import { useEffect } from 'react';
import { I18nManager, Pressable, Text, View } from 'react-native';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { Rubik_400Regular, Rubik_500Medium, Rubik_600SemiBold, Rubik_700Bold, useFonts } from '@expo-google-fonts/rubik';
import { SessionProvider, useSession } from '../src/state/session';
import { configured } from '../src/lib/api';

SplashScreen.preventAutoHideAsync();
I18nManager.allowRTL(true);
I18nManager.forceRTL(true); // أول تشغيل بعد التغيير محتاج إعادة فتح التطبيق مرة

function Gate() {
  const { user, profile, loading, offline, refresh } = useSession();
  const segments = useSegments() as string[];

  useEffect(() => {
    if (loading || offline) return;
    const top = segments[0];
    const inAuth = top === '(auth)';
    if (!user) { if (!inAuth || segments[1] !== 'login') router.replace('/(auth)/login'); return; }
    if (profile && !profile.onboarded) { if (segments[1] !== 'onboarding') router.replace('/(auth)/onboarding'); return; }
    if (inAuth) router.replace('/(tabs)');
  }, [user, profile, loading, offline, segments]);

  if (!configured) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <Text style={{ fontFamily: 'Rubik_600SemiBold', fontSize: 18, textAlign: 'center' }}>
          ناقص عنوان السيرفر. انسخ .env.example إلى .env واملا EXPO_PUBLIC_API_URL.
        </Text>
      </View>
    );
  }

  if (offline) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
        <Text style={{ fontFamily: 'Rubik_600SemiBold', fontSize: 18, textAlign: 'center' }}>مفيش اتصال بالسيرفر</Text>
        <Text style={{ fontFamily: 'Rubik_400Regular', fontSize: 15, textAlign: 'center', color: '#5C5C5C' }}>اتأكد من النت وجرّب تاني.</Text>
        <Pressable onPress={refresh} style={{ minHeight: 48, paddingHorizontal: 28, borderRadius: 999, backgroundColor: '#111', justifyContent: 'center' }}>
          <Text style={{ fontFamily: 'Rubik_600SemiBold', fontSize: 16, color: '#fff' }}>حاول تاني</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      <Stack.Screen name="result" options={{ animation: 'slide_from_bottom' }} />
      <Stack.Screen name="paywall" options={{ presentation: 'modal' }} />
    </Stack>
  );
}

export default function RootLayout() {
  const [loaded] = useFonts({ Rubik_400Regular, Rubik_500Medium, Rubik_600SemiBold, Rubik_700Bold });
  useEffect(() => { if (loaded) SplashScreen.hideAsync(); }, [loaded]);
  if (!loaded) return null;
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <Gate />
    </SessionProvider>
  );
}
