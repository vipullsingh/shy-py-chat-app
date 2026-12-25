// "Send message request" after a call (C7, C8): POST /conversations with the first text.
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { callsApi } from '@/api/calls';
import { ApiError, errorMessage } from '@/api/client';
import { useOnline } from '@/lib/online';
import { toast } from '@/state/ui';
import { Button, Dialog, Field } from '@/ui';

const MAX = 300;

export function MessageRequestDialog({ user, onClose }: { user: { id: string; nickname: string } | null; onClose: () => void }) {
  const { t } = useTranslation('calls');
  const online = useOnline();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setText('');
    setError(null);
    onClose();
  };

  const send = async () => {
    if (!user || sending || !text.trim()) return;
    setSending(true);
    setError(null);
    try {
      const conversation = await callsApi.messageRequest(user.id, text.trim());
      close();
      if (conversation?.status === 'active' && conversation.id) router.push('/chat/' + conversation.id);
      else toast(t('message.sent', { name: user.nickname }), 'success');
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(code === 'limit_reached' ? t('message.limit') : code === 'blocked' || code === 'forbidden' || code === 'not_found' ? t('message.notAllowed', { name: user.nickname }) : e instanceof ApiError && e.isNetwork ? t('common:error.network') : errorMessage(e, t('common:error.generic')));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog
      visible={!!user}
      onClose={close}
      title={t('message.title', { name: user?.nickname ?? '' })}
      message={t('message.hint')}
      actions={
        <>
          <Button label={t('common:send')} icon="send" onPress={send} loading={sending} disabled={!online || !text.trim()} />
          <Button label={t('common:cancel')} kind="ghost" onPress={close} />
        </>
      }>
      <Field value={text} onChangeText={setText} placeholder={t('message.placeholder')} multiline height={96} maxLength={MAX} counter error={error} autoFocus />
    </Dialog>
  );
}
