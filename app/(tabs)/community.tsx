import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { api } from '../../src/lib/api';
import { useSession } from '../../src/state/session';
import { colors, fonts, shadow } from '../../src/theme';

type Post = { id: string; user_id: string; body: string; created_at: string; author: string; likes: number; liked: boolean };

const ago = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return `من ${m} دقيقة`;
  if (m < 1440) return `من ${Math.floor(m / 60)} ساعة`;
  return `من ${Math.floor(m / 1440)} يوم`;
};

export default function Community() {
  const { user } = useSession();
  const [posts, setPosts] = useState<Post[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setPosts((await api<{ posts: Post[] }>('/feed')).posts);
    } catch {}
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function publish() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await api('/posts', { method: 'POST', body: { body } });
    } catch {
      setBusy(false);
      return Alert.alert('ما اتنشرش', 'جرّب تاني.');
    }
    setBusy(false);
    setText(''); load();
  }

  async function toggleLike(p: Post) {
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, liked: !p.liked, likes: x.likes + (p.liked ? -1 : 1) } : x)));
    try {
      await api(`/posts/${p.id}/like`, { method: p.liked ? 'DELETE' : 'POST' });
    } catch {
      load(); // رجّع الحالة الحقيقية لو فشل
    }
  }

  const act = (fn: () => Promise<unknown>, done?: string) => async () => {
    try {
      await fn();
      if (done) Alert.alert(done);
    } catch {
      Alert.alert('حصلت مشكلة', 'جرّب تاني.');
    }
    load();
  };

  function menu(p: Post) {
    const mine = p.user_id === user!.id;
    Alert.alert('خيارات', undefined, mine
      ? [
          { text: 'احذف منشوري', style: 'destructive', onPress: act(() => api(`/posts/${p.id}`, { method: 'DELETE' })) },
          { text: 'إلغاء', style: 'cancel' },
        ]
      : [
          { text: 'بلّغ عن المنشور', onPress: act(() => api('/reports', { method: 'POST', body: { post_id: p.id } }), 'وصل بلاغك، شكراً') },
          { text: 'احظر المستخدم', style: 'destructive', onPress: act(() => api('/blocks', { method: 'POST', body: { user_id: p.user_id } })) },
          { text: 'إلغاء', style: 'cancel' },
        ]);
  }

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 12, paddingBottom: 32 }} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 26, textAlign: 'left' }}>المجتمع</Text>

        <View style={[{ backgroundColor: '#fff', borderRadius: 22, padding: 12, gap: 10 }, shadow]}>
          <TextInput value={text} onChangeText={setText} multiline maxLength={1000} placeholder="شارك وجبة أو نصيحة..." placeholderTextColor={colors.faint}
            style={{ minHeight: 56, fontFamily: fonts.regular, fontSize: 15, textAlign: 'left' }} />
          <Pressable onPress={publish} disabled={busy || !text.trim()} style={{ alignSelf: 'flex-end', minHeight: 44, paddingHorizontal: 20, borderRadius: 999, backgroundColor: colors.ink, justifyContent: 'center', opacity: busy || !text.trim() ? 0.4 : 1 }}>
            <Text style={{ color: '#fff', fontFamily: fonts.semibold, fontSize: 14 }}>انشر</Text>
          </Pressable>
        </View>

        {posts.length === 0 && <Text style={{ fontFamily: fonts.regular, color: colors.muted, textAlign: 'center', marginTop: 24 }}>لسه مفيش منشورات. كن أول واحد.</Text>}

        {posts.map((p) => (
          <View key={p.id} style={[{ backgroundColor: '#fff', borderRadius: 24, padding: 14, gap: 10 }, shadow]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontFamily: fonts.semibold, fontSize: 15 }}>{p.author.slice(0, 1)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14, textAlign: 'left' }}>{p.author}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.muted, textAlign: 'left' }}>{ago(p.created_at)}</Text>
              </View>
              <Pressable accessibilityLabel="خيارات" onPress={() => menu(p)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="ellipsis-horizontal" size={20} color={colors.muted} />
              </Pressable>
            </View>
            <Text style={{ fontFamily: fonts.regular, fontSize: 15, lineHeight: 24, textAlign: 'left' }}>{p.body}</Text>
            <Pressable onPress={() => toggleLike(p)} accessibilityLabel="إعجاب" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
              <Ionicons name={p.liked ? 'heart' : 'heart-outline'} size={22} color={p.liked ? colors.protein : colors.ink} />
              <Text style={{ fontFamily: fonts.semibold, fontSize: 13 }}>{p.likes}</Text>
            </Pressable>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
