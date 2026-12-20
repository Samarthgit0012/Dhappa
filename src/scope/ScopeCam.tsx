// The camera on iPhone and Android: the same camera code, inside a WebView.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { PermissionsAndroid, Platform, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { WEB_URL } from '../config';
import { camHtml } from './generated';
import type { CamError, CamHandle, CamProps, Shot } from './types';

type Handle = { injectJavaScript(js: string): void; reload(): void };
type Props = {
  ref?: Ref<Handle>;
  source: { html: string; baseUrl: string };
  originWhitelist: string[];
  applicationNameForUserAgent: string;
  setSupportMultipleWindows: boolean;
  allowsInlineMediaPlayback: boolean;
  mediaPlaybackRequiresUserAction: boolean;
  mediaCapturePermissionGrantType: 'grant';
  onShouldStartLoadWithRequest: (r: { url: string }) => boolean;
  onContentProcessDidTerminate: () => void;
  onRenderProcessGone: () => void;
  onMessage: (e: { nativeEvent: { data: string } }) => void;
};
const Web = WebView as unknown as ComponentType<Props>;
const MISSED: Shot = { hit: false, hits: 0, frames: 0, area: 0, peak: 0 };

const ScopeCam = forwardRef<CamHandle, CamProps>(function ScopeCam({ color, onLight, onReady, onError }, ref) {
  const web = useRef<Handle>(null);
  const [ready, setReady] = useState(false);
  const [allowed, setAllowed] = useState(Platform.OS !== 'android');
  const waiting = useRef(new Map<number, (s: Shot) => void>());
  const counter = useRef(0);
  const cb = useRef({ onLight, onReady, onError });
  cb.current = { onLight, onReady, onError };
  const source = useMemo(() => ({ html: camHtml, baseUrl: WEB_URL }), []);

  // Android asks for the camera itself; the WebView then passes the grant on.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)
      .then((r) => (r === PermissionsAndroid.RESULTS.GRANTED ? setAllowed(true) : cb.current.onError('DENIED')))
      .catch(() => cb.current.onError('OTHER'));
  }, []);

  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.dhappaColor(${JSON.stringify(color)});true;`);
  }, [color, ready]);

  useImperativeHandle(ref, () => ({
    fire: () =>
      new Promise<Shot>((resolve) => {
        if (!ready) return resolve(MISSED);
        const id = ++counter.current;
        const timer = setTimeout(() => { waiting.current.delete(id); resolve(MISSED); }, 1500);
        waiting.current.set(id, (s) => { clearTimeout(timer); resolve(s); });
        web.current?.injectJavaScript(`window.dhappaFire(${id});true;`);
      }),
    retry: () => web.current?.reload(),
  }));

  if (!allowed) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <Web
        ref={web}
        source={source}
        originWhitelist={['*']}
        applicationNameForUserAgent="Dhappa/0.1"
        setSupportMultipleWindows={false}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        onShouldStartLoadWithRequest={(r) => r.url === WEB_URL || r.url.startsWith('about:')}
        onContentProcessDidTerminate={() => web.current?.reload()}
        onRenderProcessGone={() => web.current?.reload()}
        onMessage={(e) => {
          const m = JSON.parse(e.nativeEvent.data) as { type: string; seen?: boolean; code?: CamError; id?: number } & Shot;
          if (m.type === 'ready') { setReady(true); cb.current.onReady(); }
          if (m.type === 'light') cb.current.onLight(!!m.seen);
          if (m.type === 'error') cb.current.onError(m.code ?? 'OTHER');
          if (m.type === 'shot' && m.id) waiting.current.get(m.id)?.(m);
        }}
      />
    </View>
  );
});

export default ScopeCam;
