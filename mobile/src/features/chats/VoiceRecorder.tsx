// Records one voice message. Mounting starts the recording; the parent unmounts it to stop.
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { toast } from '@/state/ui';
import { useTheme } from '@/theme';
import { IconButton, Text } from '@/ui';

import { mmss } from './format';

type Props = { maxSec: number; onCancel: () => void; onDone: (uri: string, durationSec: number) => void };

export function VoiceRecorder({ maxSec, onCancel, onDone }: Props) {
  const { c } = useTheme();
  const { t } = useTranslation('chats');
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [started, setStarted] = useState(false);
  const finished = useRef(false);
  const cancelRef = useRef(onCancel);
  useEffect(() => {
    cancelRef.current = onCancel;
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        toast(t('voice.noMic'), 'error');
        cancelRef.current();
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!alive) return;
      recorder.record();
      setStarted(true);
    })().catch(() => {
      if (!alive) return;
      toast(t('voice.failed'), 'error');
      cancelRef.current();
    });
    return () => {
      alive = false;
      try {
        if (!finished.current && recorder.isRecording) void recorder.stop().catch(() => {});
      } catch {
        // The recorder was already released with the component.
      }
      void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
    };
    // Start once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seconds = Math.floor(state.durationMillis / 1000);

  const finish = useCallback(async () => {
    if (finished.current) return;
    finished.current = true;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (uri && seconds >= 1) onDone(uri, Math.min(maxSec, seconds));
      else {
        toast(t('voice.tooShort'));
        onCancel();
      }
    } catch {
      toast(t('voice.failed'), 'error');
      onCancel();
    }
  }, [recorder, seconds, maxSec, onDone, onCancel, t]);

  // Stop by itself at the limit.
  useEffect(() => {
    if (started && seconds >= maxSec) void finish();
  }, [started, seconds, maxSec, finish]);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 6 }}>
      <IconButton icon="trash" label={t('voice.cancel')} onPress={onCancel} color={c.dangerInk} />
      <View accessible accessibilityLiveRegion="none" accessibilityLabel={t('voice.recordingA11y', { time: mmss(seconds), max: mmss(maxSec) })} style={{ flex: 1, minHeight: 40, borderRadius: 20, backgroundColor: c.surface2, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.danger, opacity: started && seconds % 2 === 0 ? 1 : 0.4 }} />
        <Text weight="semibold" style={{ flex: 1 }} numberOfLines={1}>
          {started ? t('voice.recording') : t('voice.starting')}
        </Text>
        <Text variant="label" color="ink2">
          {mmss(seconds)} / {mmss(maxSec)}
        </Text>
      </View>
      <IconButton icon="send" label={t('voice.send')} onPress={() => void finish()} disabled={!started} bg={c.primary} color={c.primaryInk} size={20} />
    </View>
  );
}
