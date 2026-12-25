// A topic on a profile: the shared feed card, plus the state of topics that are no longer live (my own closed,
// held or rejected ones).
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { Topic } from '@/api/models';
import { TopicCard } from '@/features/home/TopicCard';
import { Tag, Text } from '@/ui';

export function ProfileTopicCard({ topic }: { topic: Topic }) {
  const { t } = useTranslation('profile');
  const status = topic.status === 'active' ? null : topic.status;
  return (
    <View style={{ gap: 6 }}>
      {status ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginHorizontal: 6 }}>
          <Tag label={t(`topics.status.${status}`)} tone={status === 'rejected' ? 'danger' : 'muted'} icon={status === 'held' ? 'clock' : undefined} />
          {status === 'rejected' && topic.rejectReason ? (
            <Text variant="caption" color="dangerInk" style={{ flex: 1 }}>
              {topic.rejectReason}
            </Text>
          ) : null}
        </View>
      ) : null}
      <TopicCard topic={topic} compact source="profile" />
    </View>
  );
}
