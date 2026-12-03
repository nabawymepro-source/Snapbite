import { ActivityIndicator, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '../theme';

export function Button({ title, onPress, loading, kind = 'solid', disabled, icon }: {
  title: string; onPress: () => void; loading?: boolean; kind?: 'solid' | 'outline'; disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const solid = kind === 'solid';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={{
        minHeight: 54, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
        backgroundColor: solid ? colors.ink : 'transparent', borderWidth: solid ? 0 : 1.5, borderColor: colors.ink,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {loading ? <ActivityIndicator color={solid ? '#fff' : colors.ink} /> :
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {icon && <Ionicons name={icon} size={20} color={solid ? '#fff' : colors.ink} />}
          <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: solid ? '#fff' : colors.ink }}>{title}</Text>
        </View>}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.muted, textAlign: 'left' }}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.faint}
        {...rest}
        style={{
          minHeight: 52, borderRadius: 16, backgroundColor: '#fff', borderWidth: 1.5, borderColor: colors.line,
          paddingHorizontal: 16, fontFamily: fonts.regular, fontSize: 16, textAlign: 'left',
        }}
      />
    </View>
  );
}

export function Chips<T extends string>({ options, value, onChange }: {
  options: { v: T; label: string }[]; value: T | null; onChange: (v: T) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = value === o.v;
        return (
          <Pressable key={o.v} onPress={() => onChange(o.v)} accessibilityState={{ selected: on }}
            style={{ minHeight: 46, paddingHorizontal: 18, borderRadius: 999, justifyContent: 'center', backgroundColor: on ? colors.ink : '#fff', borderWidth: 1.5, borderColor: on ? colors.ink : colors.line }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: on ? '#fff' : colors.ink }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
