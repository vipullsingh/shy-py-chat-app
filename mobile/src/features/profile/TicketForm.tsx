// Subject + message form that ends with a ticket number. Used by Contact us and the Grievance Officer screen.
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useOnline } from '@/lib/online';
import { useTheme } from '@/theme';
import { Button, Card, Field, Icon, Text } from '@/ui';

import { explain } from './shared';

export function TicketForm({ submit, withEmail, submitLabel }: { submit: (subject: string, text: string, email?: string) => Promise<{ ticket: string }>; withEmail?: boolean; submitLabel: string }) {
  const { t } = useTranslation('profile');
  const { c } = useTheme();
  const online = useOnline();
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [email, setEmail] = useState('');
  const [ticket, setTicket] = useState<string | null>(null);

  const emailOk = !email.trim() || /^\S+@\S+\.\S+$/.test(email.trim());
  const send = useMutation({
    mutationFn: () => submit(subject.trim(), text.trim(), email.trim() || undefined),
    onSuccess: (res) => {
      setTicket(res?.ticket ?? '');
      setSubject('');
      setText('');
    },
  });

  if (ticket !== null) {
    return (
      <Card tone="good" style={{ gap: 8 }} accessibilityLiveRegion="polite">
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Icon name="check" size={22} color={c.goodInk} />
          <Text weight="bold" style={{ flex: 1 }}>
            {t('ticket.sent')}
          </Text>
        </View>
        {ticket ? (
          <Text selectable>
            {t('ticket.number')} <Text weight="black">{ticket}</Text>
          </Text>
        ) : null}
        <Text variant="caption" color="ink2">
          {t('ticket.keep')}
        </Text>
        <Button label={t('ticket.another')} kind="outline" height={44} onPress={() => setTicket(null)} />
      </Card>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <Field label={t('ticket.subject')} value={subject} onChangeText={setSubject} maxLength={120} />
      <Field label={t('ticket.message')} placeholder={t('ticket.messageHint')} value={text} onChangeText={setText} multiline maxLength={2000} counter height={140} />
      {withEmail ? <Field label={t('ticket.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} icon="mail" help={t('ticket.emailHelp')} error={emailOk ? null : t('ticket.emailBad')} /> : null}
      {send.isError ? (
        <Text variant="caption" color="dangerInk" accessibilityLiveRegion="polite">
          {t('ticket.failed', { why: explain(send.error) })}
        </Text>
      ) : null}
      <Button label={send.isError ? t('ticket.sendAgain') : submitLabel} icon="send" loading={send.isPending} disabled={!subject.trim() || text.trim().length < 10 || !emailOk || !online} onPress={() => send.mutate()} />
      {!online ? (
        <Text variant="caption" color="ink2" align="center">
          {t('common:offline')}
        </Text>
      ) : null}
    </View>
  );
}
