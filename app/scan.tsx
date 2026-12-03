import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { launchImageLibrary } from 'react-native-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { colors, fonts } from '../src/theme';
import { analyzePhoto, todayScanCount } from '../src/lib/meals';
import { setDraft } from '../src/state/draft';
import { useSession } from '../src/state/session';

const FREE = 3; // لازم يطابق FREE_DAILY_SCANS في server/src/logic.ts

export default function Scan() {
  const { user, premium } = useSession();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState(0);
  const cam = useRef<CameraView>(null);

  useEffect(() => { if (user) todayScanCount().then(setUsed); }, [user]);

  async function process(uri: string) {
    setBusy(true);
    try {
      const img = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: 1024 } }], {
        compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true,
      });
      const res = await analyzePhoto(img.base64 ?? '');
      if (!res.ok) {
        setBusy(false);
        if (res.reason === 'limit') return router.replace('/paywall');
        return Alert.alert('ما قدرناش نحلل الصورة', 'جرّب تاني أو سجّل الوجبة بالكتابة. ما اتخصمتش مسحة.');
      }
      if (res.items.length === 0) {
        setBusy(false);
        return Alert.alert('مش شايفين أكل في الصورة', 'جرّب صورة أوضح من فوق الطبق.');
      }
      setDraft({ title: res.items.map((i) => i.name).slice(0, 2).join(' و '), items: res.items, photoUri: img.uri, source: 'scan', unmatched: res.unmatched });
      router.replace('/result');
    } catch {
      setBusy(false);
      Alert.alert('حصلت مشكلة', 'اتأكد من النت وجرّب تاني.');
    }
  }

  async function shoot() {
    const photo = await cam.current?.takePictureAsync({ quality: 0.8, skipProcessing: false });
    if (photo?.uri) await process(photo.uri);
  }
  async function pick() {
    const res = await launchImageLibrary({ mediaType: 'photo', selectionLimit: 1, quality: 0.8 });
    if (res.errorCode) return Alert.alert('ما قدرناش نفتح المعرض', 'جرّب تاني.');
    const uri = res.assets?.[0]?.uri;
    if (!res.didCancel && uri) await process(uri);
  }

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!permission.granted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 }}>
        <Text style={{ color: '#fff', fontFamily: fonts.semibold, fontSize: 18, textAlign: 'center' }}>محتاجين الكاميرا عشان نصوّر وجبتك</Text>
        <Pressable onPress={requestPermission} style={{ backgroundColor: '#fff', borderRadius: 999, paddingVertical: 14, paddingHorizontal: 28 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 16 }}>السماح بالكاميرا</Text>
        </Pressable>
        <Pressable onPress={pick}><Text style={{ color: '#fff', fontFamily: fonts.medium, fontSize: 15 }}>أو اختار صورة من المعرض</Text></Pressable>
        <Pressable onPress={() => router.back()}><Text style={{ color: '#BDBDBD', fontFamily: fonts.regular, fontSize: 14 }}>رجوع</Text></Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView ref={cam} style={{ flex: 1 }} facing="back" enableTorch={torch} />
      <SafeAreaView style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 18 }}>
          <Pressable accessibilityLabel="إغلاق" onPress={() => router.back()} style={btn}><Ionicons name="close" size={22} color="#fff" /></Pressable>
          <View style={{ backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingVertical: 9, paddingHorizontal: 14 }}>
            <Text style={{ color: '#fff', fontFamily: fonts.medium, fontSize: 13 }}>
              {premium ? 'مسح بلا حد' : `باقي ${Math.max(FREE - used, 0)} من ${FREE} مسحات مجانية`}
            </Text>
          </View>
          <Pressable accessibilityLabel="الفلاش" onPress={() => setTorch((t) => !t)} style={btn}>
            <Ionicons name={torch ? 'flash' : 'flash-off'} size={20} color="#fff" />
          </Pressable>
        </View>

        <View style={{ alignSelf: 'center', width: 300, height: 300, borderRadius: 36, borderWidth: 4, borderColor: '#fff', opacity: 0.9 }} />

        <View style={{ padding: 18, gap: 22, alignItems: 'center' }}>
          <Pressable onPress={() => { setDraft(null); router.replace('/search'); }} style={{ minHeight: 44, paddingHorizontal: 20, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontFamily: fonts.medium, fontSize: 14 }}>سجّل بالكتابة بدل الصورة</Text>
          </Pressable>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
            <Pressable accessibilityLabel="اختار صورة من المعرض" onPress={pick} style={side}><Ionicons name="images" size={24} color="#fff" /></Pressable>
            <Pressable accessibilityLabel="التقط الصورة" onPress={shoot} disabled={busy} style={{ width: 82, height: 82, borderRadius: 41, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#fff' }} />
            </Pressable>
            <View style={{ width: 52 }} />
          </View>
        </View>
      </SafeAreaView>
      {busy && (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
          <ActivityIndicator color="#fff" size="large" />
          <Text style={{ color: '#fff', fontFamily: fonts.semibold, fontSize: 16 }}>بنحلل وجبتك...</Text>
        </View>
      )}
    </View>
  );
}

const btn = { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' } as const;
const side = { width: 52, height: 52, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' } as const;
