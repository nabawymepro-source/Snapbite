import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { supabase } from '../../src/lib/supabase';
import { useSession } from '../../src/state/session';
import { colors, fonts, shadow } from '../../src/theme';

type Post = { id: string; user_id: string; body: string; created_at: string; author: string; likes: number; comments: number; liked: boolean };

const ago = (iso: string) => {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'دلوقتي';
  if (m < 60) return `من ${m} دقيقة`;
  if (m < 1440) return `من ${Math.floor(m / 60)} ساعة`;
  return `من ${Math.floor(m / 1440)} يوم`;
};

export default function Community() {
  const { session } = useSession();
  const [posts, setPosts] = useState<Post[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from('feed').select('*').order('created_at', { ascending: false }).limit(50);
    setPosts((data ?? []) as Post[]);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function publish() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    const { error } = await supabase.from('posts').insert({ user_id: session!.user.id, body });
    setBusy(false);
    if (error) return Alert.alert('ما اتنشرش', 'جرّب تاني.');
    setText(''); load();
  }

  async function toggleLike(p: Post) {
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, liked: !p.liked, likes: x.likes + (p.liked ? -1 : 1) } : x)));
    const q = p.liked
      ? supabase.from('post_likes').delete().eq('post_id', p.id).eq('user_id', session!.user.id)
      : supabase.from('post_likes').insert({ post_id: p.id, user_id: session!.user.id });
    const { error } = await q;
    if (error) load();
  }

  function menu(p: Post) {
    const mine = p.user_id === session!.user.id;
    Alert.alert('خيارات', undefined, mine
      ? [{ text: 'احذف منشوري', style: 'destructive', onPress: async () => { await supabase.from('posts').delete().eq('id', p.id); load(); } }, { text: 'إلغاء', style: 'cancel' }]
      : [
          { text: 'بلّغ عن المنشور', onPress: async () => { await supabase.from('reports').insert({ reporter_id: session!.user.id, post_id: p.id }); Alert.alert('وصل بلاغك، شكراً'); } },
          { text: 'احظر المستخدم', style: 'destructive', onPress: async () => { await supabase.from('blocks').insert({ blocker_id: session!.user.id, blocked_id: p.user_id }); load(); } },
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
