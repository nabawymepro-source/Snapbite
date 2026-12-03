import { useEffect } from 'react';
import { I18nManager, Text, View } from 'react-native';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { Rubik_400Regular, Rubik_500Medium, Rubik_600SemiBold, Rubik_700Bold, useFonts } from '@expo-google-fonts/rubik';
import { SessionProvider, useSession } from '../src/state/session';
import { configured } from '../src/lib/supabase';

SplashScreen.preventAutoHideAsync();
I18nManager.allowRTL(true);
I18nManager.forceRTL(true); // أول تشغيل بعد التغيير محتاج إعادة فتح التطبيق مرة

function Gate() {
  const { session, profile, loading } = useSession();
  const segments = useSegments();

  useEffect(() => {
    if (loading) return;
    const top = segments[0] as string | undefined;
    const inAuth = top === '(auth)';
    if (!session) { if (!inAuth || segments[1] !== 'login') router.replace('/(auth)/login'); return; }
    if (profile && !profile.onboarded) { if (segments[1] !== 'onboarding') router.replace('/(auth)/onboarding'); return; }
    if (inAuth) router.replace('/(tabs)');
  }, [session, profile, loading, segments]);

  if (!configured) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <Text style={{ fontFamily: 'Rubik_600SemiBold', fontSize: 18, textAlign: 'center' }}>
          ناقص إعداد Supabase. انسخ .env.example إلى .env واملا المفاتيح.
        </Text>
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
