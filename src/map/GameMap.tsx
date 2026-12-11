// iPhone and Android: the same Leaflet map inside a WebView (no Google Maps key needed).
import { useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { WEB_URL } from '../config';
import { mapHtml } from './generated';
import type { MapProps } from './types';

// The library's class typings do not line up with React Native 0.88's, so describe what we use.
type Handle = { injectJavaScript(js: string): void; reload(): void };
type Props = {
  ref?: Ref<Handle>;
  source: { html: string; baseUrl: string };
  originWhitelist: string[];
  applicationNameForUserAgent: string;
  setSupportMultipleWindows: boolean;
  onShouldStartLoadWithRequest: (r: { url: string }) => boolean;
  onContentProcessDidTerminate: () => void;
  onRenderProcessGone: () => void;
  onMessage: (e: { nativeEvent: { data: string } }) => void;
};
const Web = WebView as unknown as ComponentType<Props>;

export default function GameMap({ state, onTap, onDrag }: MapProps) {
  const web = useRef<Handle>(null);
  const [ready, setReady] = useState(0);
  const source = useMemo(() => ({ html: mapHtml, baseUrl: WEB_URL }), []);

  useEffect(() => {
    if (!ready) return;
    web.current?.injectJavaScript(`window.dhappaUpdate(${JSON.stringify(state)});true;`);
  }, [state, ready]);

  return (
    <View style={{ flex: 1 }}>
      <Web
        ref={web}
        source={source}
        originWhitelist={['*']}
        applicationNameForUserAgent="Dhappa/0.1"
        setSupportMultipleWindows={false}
        onShouldStartLoadWithRequest={(r) => r.url === WEB_URL || r.url.startsWith('about:')}
        onContentProcessDidTerminate={() => web.current?.reload()}
        onRenderProcessGone={() => web.current?.reload()}
        onMessage={(e) => {
          const m = JSON.parse(e.nativeEvent.data) as { type: string; lat: number; lng: number };
          if (m.type === 'ready') setReady((n) => n + 1);
          if (m.type === 'tap') onTap?.([m.lat, m.lng]);
          if (m.type === 'drag') onDrag?.();
        }}
      />
    </View>
  );
}
