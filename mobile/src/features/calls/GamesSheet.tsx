// C6 Voice games. Spec: docs/screens/C6.md. Design: design/screens/dark/C6-voice-games.svg
// A sheet over the call: pick and invite, answer an invite, then the shared card with whose turn it is.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import type { GameAction, GameKey } from '@/api/calls';
import { useOnline } from '@/lib/online';
import { border, useTheme } from '@/theme';
import { Button, Card, Icon, Sheet, Tag, Text, type IconName } from '@/ui';

import { gameAction } from './callManager';
import { useCallUI } from './store';
import { myId } from './util';

export const GAMES: { key: GameKey; icon: IconName }[] = [
  { key: 'questions', icon: 'cards' },
  { key: 'truths', icon: 'smile' },
  { key: 'rather', icon: 'flip' },
  { key: 'guess', icon: 'chat' },
];

export function GamesSheet({ visible, onClose, peerName }: { visible: boolean; onClose: () => void; peerName: string }) {
  const { t, i18n } = useTranslation('calls');
  const hindi = i18n.language === 'hi';
  const { c } = useTheme();
  const online = useOnline();
  const game = useCallUI((s) => s.game);
  const peerId = useCallUI((s) => s.call?.peer?.id);
  const [pick, setPick] = useState<GameKey>('questions');
  const [busy, setBusy] = useState<GameAction | null>(null);
  const me = myId();

  const act = async (action: GameAction, key?: GameKey) => {
    if (busy) return;
    setBusy(action);
    await gameAction(action, key);
    setBusy(null);
  };

  const note = (
    <Text variant="caption" color="ink2" align="center" style={{ marginTop: 4 }}>
      {t('games.leaveNote')}
    </Text>
  );

  let body;
  if (!game) {
    body = (
      <>
        <Text size={14} color="ink2">
          {t('games.pick', { name: peerName })}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }} accessibilityRole="radiogroup">
          {GAMES.map((g) => {
            const on = pick === g.key;
            return (
              <Pressable
                key={g.key}
                onPress={() => setPick(g.key)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${t(`games.${g.key}.title`)}. ${t(`games.${g.key}.rule`)}`}
                style={{ flexBasis: '46%', flexGrow: 1, minHeight: 130, borderRadius: 18, padding: 14, gap: 8, backgroundColor: on ? c.primarySoft : c.surface, borderWidth: on ? border.control : border.hairline, borderColor: on ? c.primary : c.line }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.primary : c.surface2 }}>
                    <Icon name={g.icon} size={20} color={on ? c.primaryInk : c.ink2} />
                  </View>
                  {on ? <Icon name="check" size={20} color="primaryText" strokeWidth={2.6} /> : null}
                </View>
                <Text weight="bold">{t(`games.${g.key}.title`)}</Text>
                <Text variant="caption" color="ink2">
                  {t(`games.${g.key}.rule`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Button label={t('games.invite', { name: peerName })} icon="game" loading={busy === 'invite'} disabled={!online} onPress={() => act('invite', pick)} />
        {note}
      </>
    );
  } else if (game.status === 'invited') {
    const mine = game.invitedBy === me;
    body = (
      <>
        <Card tone="soft" style={{ alignItems: 'center', gap: 8 }}>
          <Icon name={GAMES.find((g) => g.key === game.game)?.icon ?? 'game'} size={32} color="primaryText" />
          <Text variant="heading" align="center">
            {t(`games.${game.game}.title`)}
          </Text>
          <Text color="ink2" align="center">
            {t(`games.${game.game}.rule`)}
          </Text>
        </Card>
        <Text align="center" weight="medium" accessibilityLiveRegion="polite">
          {mine ? t('games.waiting', { name: peerName }) : t('games.invited', { name: peerName })}
        </Text>
        {mine ? (
          <Button label={t('games.cancelInvite')} kind="outline" loading={busy === 'end'} onPress={() => act('end')} />
        ) : (
          <>
            <Button label={t('games.play')} icon="game" loading={busy === 'accept'} disabled={!online} onPress={() => act('accept')} />
            <Button label={t('common:notNow')} kind="outline" loading={busy === 'decline'} onPress={() => act('decline')} />
          </>
        )}
        {note}
      </>
    );
  } else {
    const myTurn = game.turnUserId === me;
    const card = game.card;
    const options = hindi && card?.optionsHi?.length ? card.optionsHi : card?.options;
    const turnKnown = game.turnUserId === me || game.turnUserId === peerId;
    body = (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text weight="bold" style={{ flexShrink: 1 }}>
            {t(`games.${game.game}.title`)}
          </Text>
          {game.card ? <Tag label={t('games.cardNumber', { n: game.card.index + 1 })} tone="muted" /> : null}
        </View>
        <Card tone="soft" padding={20} style={{ minHeight: 150, justifyContent: 'center', gap: 12 }} accessibilityLiveRegion="polite">
          <Text variant="title" size={20} align="center">
            {card ? (hindi ? card.textHi || card.text : card.text) : t('games.noCard')}
          </Text>
          {options?.length ? (
            <View style={{ gap: 6 }}>
              {options.map((o, i) => (
                <View key={i} style={{ borderRadius: 12, backgroundColor: c.surface, borderWidth: border.hairline, borderColor: c.line, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Text weight="medium" align="center">
                    {o}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </Card>
        {turnKnown ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <Icon name={myTurn ? 'mic' : 'speaker'} size={18} color={myTurn ? 'goodInk' : 'ink2'} />
            <Text weight="bold" color={myTurn ? 'goodInk' : 'ink2'}>
              {myTurn ? t('games.yourTurn') : t('games.theirTurn', { name: peerName })}
            </Text>
          </View>
        ) : null}
        <Button label={t('games.next')} icon="chev" loading={busy === 'next'} disabled={!online} onPress={() => act('next')} />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button label={t('games.skip')} kind="outline" height={48} full={false} style={{ flex: 1 }} loading={busy === 'skip'} disabled={!online} onPress={() => act('skip')} />
          <Button label={t('games.end')} kind="dangerSoft" height={48} full={false} style={{ flex: 1 }} loading={busy === 'end'} onPress={() => act('end')} />
        </View>
        {note}
      </>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={t('games.title')} contentStyle={{ gap: 14 }}>
      {body}
    </Sheet>
  );
}
