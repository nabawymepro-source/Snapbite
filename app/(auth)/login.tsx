import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, errorMessage } from '../../src/lib/api';
import { googleEnabled, googleIdToken } from '../../src/lib/google';
import { useSession } from '../../src/state/session';
import { Button, Field } from '../../src/components/ui';
import { colors, fonts } from '../../src/theme';

type Mode = 'up' | 'in' | 'reset';
const EMAIL_RE = /^\S+@\S+\.\S+$/;

export default function Login() {
  const { signIn } = useSession();
  const [mode, setMode] = useState<Mode>('up');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('حصلت مشكلة', errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    if (!EMAIL_RE.test(email.trim())) return Alert.alert('الإيميل مش مظبوط');
    if (password.length < 8) return Alert.alert('كلمة السر لازم 8 حروف على الأقل');
    run(async () => {
      const { token } = await api<{ token: string }>(mode === 'up' ? '/auth/signup' : '/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      await signIn(token);
    });
  }

  async function withGoogle() {
    setGoogleBusy(true);
    try {
      const g = await googleIdToken();
      if (!g.ok) {
        if (g.reason === 'no_play_services') Alert.alert('خدمات Google Play مش متاحة على الجهاز ده', 'سجّل بالإيميل بدلها.');
        else if (g.reason === 'failed') Alert.alert('حصلت مشكلة', 'ما قدرناش نكمّل بحساب Google. جرّب تاني.');
        return;
      }
      const res = await api<{ token: string; password_removed: boolean }>('/auth/google', {
        method: 'POST',
        body: { id_token: g.idToken },
      });
      if (res.password_removed) {
        Alert.alert(
          'ربطنا حسابك بـ Google',
          'من دلوقتي ادخل بـ Google. ولو عايز تدخل بالإيميل وكلمة سر كمان، اعمل كلمة سر جديدة من "نسيت كلمة السر".',
        );
      }
      await signIn(res.token);
    } catch (e) {
      Alert.alert('حصلت مشكلة', errorMessage(e));
    } finally {
      setGoogleBusy(false);
    }
  }

  function sendCode() {
    if (!EMAIL_RE.test(email.trim())) return Alert.alert('اكتب الإيميل الأول');
    run(async () => {
      await api('/auth/reset/request', { method: 'POST', body: { email: email.trim() } });
      setCodeSent(true);
      Alert.alert('لو الإيميل ده عليه حساب، اتبعتله كود', 'الكود صالح لمدة 15 دقيقة.');
    });
  }

  function confirmReset() {
    if (!/^\d{6}$/.test(code.trim())) return Alert.alert('الكود 6 أرقام');
    if (password.length < 8) return Alert.alert('كلمة السر الجديدة لازم 8 حروف على الأقل');
    run(async () => {
      const { token } = await api<{ token: string }>('/auth/reset/confirm', {
        method: 'POST',
        body: { email: email.trim(), code: code.trim(), password },
      });
      await signIn(token);
    });
  }

  const go = (m: Mode) => {
    setMode(m);
    setPassword('');
    setCode('');
    setCodeSent(false);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 16, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontFamily: fonts.bold, fontSize: 34, textAlign: 'left' }}>Snapbite</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 16, color: colors.muted, textAlign: 'left', marginBottom: 8 }}>
            {mode === 'reset' ? 'هنبعتلك كود على الإيميل تغيّر بيه كلمة السر.' : 'صوّر وجبتك وعرف سعراتها في ثواني.'}
          </Text>

          {googleEnabled && mode !== 'reset' && (
            <>
              <Button title="المتابعة بحساب Google" kind="outline" icon="logo-google" onPress={withGoogle} loading={googleBusy} disabled={busy} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
                <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.muted }}>أو بالإيميل</Text>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.line }} />
              </View>
            </>
          )}

          <Field label="الإيميل" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" editable={!codeSent} />

          {mode !== 'reset' && (
            <>
              <Field label="كلمة السر" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'up' ? 'new-password' : 'password'} />
              <Button title={mode === 'up' ? 'إنشاء حساب' : 'تسجيل الدخول'} onPress={submit} loading={busy} disabled={googleBusy} />
            </>
          )}

          {mode === 'reset' && !codeSent && <Button title="ابعت الكود" onPress={sendCode} loading={busy} />}
          {mode === 'reset' && codeSent && (
            <>
              <Field label="الكود" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" />
              <Field label="كلمة السر الجديدة" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" />
              <Button title="غيّر كلمة السر" onPress={confirmReset} loading={busy} />
            </>
          )}

          <Pressable onPress={() => go(mode === 'in' ? 'up' : 'in')} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, textAlign: 'center' }}>
              {mode === 'up' ? 'عندك حساب؟ سجّل دخول' : mode === 'in' ? 'مفيش حساب؟ أنشئ واحد' : 'رجوع لتسجيل الدخول'}
            </Text>
          </Pressable>
          {mode === 'in' && (
            <Pressable onPress={() => go('reset')} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.regular, fontSize: 14, color: colors.muted, textAlign: 'center' }}>نسيت كلمة السر؟</Text>
            </Pressable>
          )}
          <View />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
