// Keeps the hidden WebViews of WebViewVoiceSession mounted for as long as their call or live room
// runs, whatever screen is showing. Mounted once in the root layout. It renders nothing unless a
// session asked for a page, which only happens where LiveKit's native module is missing (Expo Go).
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { WebView as WebViewType } from 'react-native-webview';

import { useVoicePages, voiceBridge, type VoicePage } from './webview/session';

type Loaded = { WebView: typeof WebViewType; html: string };

/** Loaded on first use: a build made before the WebView was added has no native side for it. */
function load(): Loaded | null {
  // Development only. Inside the block so production bundles drop the page and the client in it.
  if (__DEV__) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { WebView } = require('react-native-webview') as typeof import('react-native-webview');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { BRIDGE_HTML } = require('./webview/page') as typeof import('./webview/page');
      return { WebView, html: BRIDGE_HTML };
    } catch {
      return null;
    }
  }
  return null;
}

export function VoiceHost() {
  const pages = useVoicePages((s) => s.pages);
  return pages.length > 0 ? <Pages pages={pages} /> : null;
}

function Pages({ pages }: { pages: VoicePage[] }) {
  const [loaded] = useState(load);

  useEffect(() => {
    if (!loaded) pages.forEach((p) => voiceBridge.fail(p.id, 'this build has no WebView for calls'));
  }, [loaded, pages]);

  if (!loaded) return null;
  const { WebView, html } = loaded;
  return (
    // In the window so the WebView keeps its microphone, but out of sight and out of reach.
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0.01, pointerEvents: 'none' }}>
      {pages.map((p) => (
        <WebView
          key={p.id}
          ref={(view) => (view ? voiceBridge.attach(p.id, (js) => view.injectJavaScript(js)) : voiceBridge.detach(p.id))}
          // "localhost" makes the page a secure context, which the microphone needs. It stays on
          // http for a ws:// media server (development), where an https page could not connect.
          source={{ html, baseUrl: p.secure ? 'https://localhost/' : 'http://localhost/' }}
          originWhitelist={['*']}
          javaScriptEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          mediaCapturePermissionGrantType="grant"
          mixedContentMode="always"
          onMessage={(e) => voiceBridge.message(p.id, e.nativeEvent.data)}
          onError={() => voiceBridge.fail(p.id, 'the voice page did not load')}
          onContentProcessDidTerminate={() => voiceBridge.fail(p.id, 'the voice WebView stopped')}
          onRenderProcessGone={() => voiceBridge.fail(p.id, 'the voice WebView stopped')}
          style={{ width: 1, height: 1, backgroundColor: 'transparent' }}
        />
      ))}
    </View>
  );
}
