// The camera on the web: the picture is drawn straight into the page.
import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentRef } from 'react';
import { View } from 'react-native';
import { createCam } from './camCore';
import type { CamError, CamHandle, CamProps, Shot } from './types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Detect = require('./detect.js');
const MISSED: Shot = { hit: false, hits: 0, frames: 0, area: 0, peak: 0 };

const ScopeCam = forwardRef<CamHandle, CamProps>(function ScopeCam({ color, onLight, onReady, onError }, ref) {
  const host = useRef<ComponentRef<typeof View>>(null);
  const cam = useRef<ReturnType<typeof createCam> | null>(null);
  const cb = useRef({ onLight, onReady, onError });
  cb.current = { onLight, onReady, onError };

  useEffect(() => {
    const el = host.current as unknown as HTMLElement;
    const inner = document.createElement('div');
    inner.style.cssText = 'position:absolute;inset:0;background:#000';
    el.appendChild(inner);
    const c = createCam(inner, Detect, (m: { type: string; seen?: boolean; code?: CamError }) => {
      if (m.type === 'light') cb.current.onLight(!!m.seen);
      if (m.type === 'ready') cb.current.onReady();
      if (m.type === 'error') cb.current.onError(m.code ?? 'OTHER');
    }, { color });
    cam.current = c;
    const observer = new ResizeObserver(() => c.resize());
    observer.observe(inner);
    return () => {
      observer.disconnect();
      c.stop();
      inner.remove();
      cam.current = null;
    };
  }, []);

  useEffect(() => cam.current?.setColor(color), [color]);
  useImperativeHandle(ref, () => ({
    fire: async () => (cam.current ? (cam.current.fire() as Shot) : MISSED),
    retry: () => cam.current?.restart(),
  }));

  return <View ref={host} style={{ flex: 1, overflow: 'hidden', zIndex: 0, backgroundColor: '#000' }} />;
});

export default ScopeCam;
