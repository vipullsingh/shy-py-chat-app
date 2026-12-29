// A sheet with one choice out of a list (language, category, slow mode, who can start rooms).
import { View } from 'react-native';

import { border, useTheme } from '@/theme';
import { Radio, Sheet, Text } from '@/ui';

export type Option<T extends string | number> = { value: T; label: string; sub?: string };

export function OptionSheet<T extends string | number>({ visible, onClose, title, options, value, onChange }: { visible: boolean; onClose: () => void; title: string; options: readonly Option<T>[]; value: T | null; onChange: (value: T) => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      <OptionList options={options} value={value} onChange={(v) => { onChange(v); onClose(); }} />
    </Sheet>
  );
}

/** Radio rows with an optional second line. */
export function OptionList<T extends string | number>({ options, value, onChange, disabled }: { options: readonly Option<T>[]; value: T | null; onChange: (value: T) => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={{ gap: 2 }}>
      {options.map((o, i) => (
        <View key={String(o.value)} style={{ borderTopWidth: i === 0 ? 0 : border.hairline, borderTopColor: c.line, paddingVertical: 6 }}>
          <Radio value={value === o.value} onChange={() => onChange(o.value)} disabled={disabled} label={o.label} accessibilityLabel={o.sub ? `${o.label}. ${o.sub}` : o.label} />
          {o.sub ? (
            <Text variant="caption" color="ink2" style={{ marginLeft: 34, marginTop: -6, marginBottom: 6 }}>
              {o.sub}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}
