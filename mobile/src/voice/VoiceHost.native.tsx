// Keeps the WebViews of WebViewVoiceSession mounted for as long as their call or live room runs,
// whatever screen is showing. Mounted once in the root layout, above the screens. It renders
// nothing unless a session asked for a page, which only happens where LiveKit's native module is
// missing (Expo Go).
//
// Voice: the WebView is a dot nobody sees. Video: it covers the window, transparent and untouchable,
// and draws the pictures over the windows the call screen leaves for them.
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { View, type ViewStyle } from 'react-native';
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
  return pages.map((p) => <Page key={p.id} page={p} loaded={loaded} />);
}

// In the window so the WebView keeps its microphone, but out of sight and out of reach.
const DOT: ViewStyle = { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0.01, pointerEvents: 'none' };
// Over everything on the screen, letting every touch through to it.
const STAGE: ViewStyle = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' };

function Page({ page, loaded }: { page: VoicePage; loaded: Loaded }) {
  const { WebView, html } = loaded;
  const box = useRef<ComponentRef<typeof View>>(null);
  const measure = () => box.current?.measureInWindow((x, y, width, height) => voiceBridge.frame(page.id, { x, y, width, height }));

  return (
    <View ref={box} onLayout={measure} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={page.stage ? STAGE : DOT}>
      <WebView
        ref={(view) => (view ? voiceBridge.attach(page.id, (js) => view.injectJavaScript(js)) : voiceBridge.detach(page.id))}
        // "localhost" makes the page a secure context, which the microphone needs. It stays on
        // http for a ws:// media server (development), where an https page could not connect.
        source={{ html, baseUrl: page.secure ? 'https://localhost/' : 'http://localhost/' }}
        originWhitelist={['*']}
        javaScriptEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        mixedContentMode="always"
        scrollEnabled={false}
        onMessage={(e) => voiceBridge.message(page.id, e.nativeEvent.data)}
        onError={() => voiceBridge.fail(page.id, 'the voice page did not load')}
        onContentProcessDidTerminate={() => voiceBridge.fail(page.id, 'the voice WebView stopped')}
        onRenderProcessGone={() => voiceBridge.fail(page.id, 'the voice WebView stopped')}
        style={{ flex: 1, backgroundColor: 'transparent' }}
      />
    </View>
  );
}
