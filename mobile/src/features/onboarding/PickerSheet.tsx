// A sheet with one list to pick from (language, state, category, month...). Optional search box.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { useTheme } from '@/theme';
import { Field, Icon, Sheet, Text } from '@/ui';

export type PickerOption<T extends string> = { value: T; label: string; sub?: string; disabled?: boolean };

export function PickerSheet<T extends string>({ visible, onClose, title, options, value, onPick, searchPlaceholder, emptyText }: { visible: boolean; onClose: () => void; title: string; options: readonly PickerOption<T>[]; value?: T | null; onPick: (value: T) => void; searchPlaceholder?: string; emptyText?: string }) {
  const { c } = useTheme();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle) || o.sub?.toLowerCase().includes(needle)) : options;
  const close = () => {
    setQ('');
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={close} title={title} maxHeight={0.8}>
      {searchPlaceholder ? <Field icon="search" placeholder={searchPlaceholder} value={q} onChangeText={setQ} height={46} autoCorrect={false} style={{ marginBottom: 8 }} /> : null}
      {shown.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={
              o.disabled
                ? undefined
                : () => {
                    onPick(o.value);
                    close();
                  }
            }
            accessibilityRole="radio"
            accessibilityLabel={o.sub ? `${o.label}, ${o.sub}` : o.label}
            accessibilityState={{ selected: on, disabled: !!o.disabled }}
            style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6, opacity: o.disabled ? 0.45 : 1 }}>
            <View style={{ flex: 1 }}>
              <Text weight={on ? 'bold' : 'medium'} color={on ? 'primaryText' : 'ink'}>
                {o.label}
              </Text>
              {o.sub ? (
                <Text variant="caption" color="ink2">
                  {o.sub}
                </Text>
              ) : null}
            </View>
            {on ? <Icon name="check" size={20} color={c.primary} strokeWidth={2.6} /> : null}
          </Pressable>
        );
      })}
      {!shown.length && emptyText ? (
        <Text color="ink2" align="center" style={{ paddingVertical: 24 }}>
          {emptyText}
        </Text>
      ) : null}
    </Sheet>
  );
}
