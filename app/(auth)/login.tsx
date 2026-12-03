import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../src/lib/supabase';
import { Button, Field } from '../../src/components/ui';
import { colors, fonts } from '../../src/theme';

export default function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('up');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!/^\S+@\S+\.\S+$/.test(email)) return Alert.alert('الإيميل مش مظبوط');
    if (password.length < 8) return Alert.alert('كلمة السر لازم 8 حروف على الأقل');
    setBusy(true);
    const { data, error } =
      mode === 'up' ? await supabase.auth.signUp({ email, password }) : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) return Alert.alert('حصلت مشكلة', error.message);
    if (mode === 'up' && !data.session) Alert.alert('اتبعتلك إيميل تأكيد', 'أكّد الإيميل وبعدين سجّل دخول.');
  }

  async function reset() {
    if (!/^\S+@\S+\.\S+$/.test(email)) return Alert.alert('اكتب الإيميل الأول');
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    Alert.alert(error ? 'حصلت مشكلة' : 'اتبعتلك لينك إعادة التعيين', error?.message ?? '');
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontFamily: fonts.bold, fontSize: 34, textAlign: 'left' }}>Snapbite</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 16, color: colors.muted, textAlign: 'left', marginBottom: 8 }}>
            صوّر وجبتك وعرف سعراتها في ثواني.
          </Text>
          <Field label="الإيميل" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <Field label="كلمة السر" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          <Button title={mode === 'up' ? 'إنشاء حساب' : 'تسجيل الدخول'} onPress={submit} loading={busy} />
          <Pressable onPress={() => setMode(mode === 'up' ? 'in' : 'up')} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, textAlign: 'center' }}>
              {mode === 'up' ? 'عندك حساب؟ سجّل دخول' : 'مفيش حساب؟ أنشئ واحد'}
            </Text>
          </Pressable>
          {mode === 'in' && (
            <Pressable onPress={reset} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center' }}>نسيت كلمة السر؟</Text>
            </Pressable>
          )}
          <View />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
