import { View } from 'react-native';

import { Tag } from './chips';
import { TopBar } from './nav';
import { Screen } from './Screen';
import { Text } from './Text';

/**
 * Placeholder for a route that is not built yet. Replace the whole file's body with the real screen:
 * the spec is docs/screens/<ID>.md and the design is design/screens/light/<ID>-*.svg.
 */
export function StubScreen({ id, title, tab }: { id: string; title: string; tab?: boolean }) {
  return (
    <Screen edges={tab ? ['top'] : ['top', 'bottom']} header={<TopBar title={title} back={!tab} large={tab} />}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 }}>
        <Tag label={id} tone="primary" style={{ alignSelf: 'center' }} />
        <Text variant="title" align="center">
          {title}
        </Text>
        <Text color="ink2" align="center">
          This screen is not built yet.
        </Text>
      </View>
    </Screen>
  );
}
