import { Tabs, router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../../src/theme';

function ScanButton() {
  return (
    <Pressable
      accessibilityLabel="صوّر وجبة"
      onPress={() => router.push('/scan')}
      style={{
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: colors.ink,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: -30,
        shadowColor: '#000',
        shadowOpacity: 0.28,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 8 },
        elevation: 8,
      }}
    >
      <Ionicons name="add" size={32} color="#fff" />
    </Pressable>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.faint,
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 11 },
        tabBarStyle: { height: 88, paddingTop: 8, backgroundColor: '#fff', borderTopColor: colors.line },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'الرئيسية', tabBarIcon: ({ color }) => <Ionicons name="home" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="progress"
        options={{ title: 'التقدم', tabBarIcon: ({ color }) => <Ionicons name="stats-chart" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="add"
        options={{
          title: '',
          tabBarButton: () => (
            <View style={{ flex: 1, alignItems: 'center' }}>
              <ScanButton />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="community"
        options={{ title: 'المجتمع', tabBarIcon: ({ color }) => <Ionicons name="people" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: 'حسابي', tabBarIcon: ({ color }) => <Ionicons name="person" size={22} color={color} /> }}
      />
    </Tabs>
  );
}
