// A bottom sheet of labelled actions (long-press menus, ⋯ menus).
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { ListGroup, ListRow, Sheet, type IconName } from '@/ui';

export type SheetAction = { key: string; label: string; sub?: string; icon: IconName; danger?: boolean; disabled?: boolean; onPress: () => void } | null | false | undefined;

export function ActionSheet({ visible, onClose, title, actions, header }: { visible: boolean; onClose: () => void; title?: string; actions: SheetAction[]; header?: ReactNode }) {
  const list = actions.filter((a): a is Exclude<SheetAction, null | false | undefined> => !!a);
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {header ? <View style={{ marginBottom: 12 }}>{header}</View> : null}
      <ListGroup>
        {list.map((a) => (
          <ListRow
            key={a.key}
            title={a.label}
            sub={a.sub}
            icon={a.icon}
            danger={a.danger}
            disabled={a.disabled}
            chevron={false}
            onPress={() => {
              onClose();
              a.onPress();
            }}
          />
        ))}
      </ListGroup>
    </Sheet>
  );
}
