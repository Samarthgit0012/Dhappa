import L from 'leaflet';
import { useEffect, useRef, type ComponentRef } from 'react';
import { View } from 'react-native';
import { leafletCss } from './generated';
import { AVATARS } from './avatars';
import { createMap, mapCss } from './mapCore';
import type { MapProps } from './types';

function injectCss() {
  if (document.getElementById('dhappa-map-css')) return;
  const style = document.createElement('style');
  style.id = 'dhappa-map-css';
  // The WebView sheet sizes html/body for a full-page map; not wanted here.
  style.textContent = leafletCss + mapCss.replace(/html,body,#map\{[^}]*\}/, '');
  document.head.appendChild(style);
}

export default function GameMap({ state, onTap, onDrag }: MapProps) {
  const host = useRef<ComponentRef<typeof View>>(null);
  const controller = useRef<ReturnType<typeof createMap> | null>(null);
  const handlers = useRef({ onTap, onDrag });
  handlers.current = { onTap, onDrag };

  useEffect(() => {
    injectCss();
    const el = host.current as unknown as HTMLElement;
    const inner = document.createElement('div');
    inner.style.cssText = 'position:absolute;inset:0';
    el.appendChild(inner);
    const map = createMap(L, inner, (m: { type: string; lat: number; lng: number }) => {
      if (m.type === 'tap') handlers.current.onTap?.([m.lat, m.lng]);
      if (m.type === 'drag') handlers.current.onDrag?.();
    }, AVATARS);
    controller.current = map;
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(inner);
    return () => {
      observer.disconnect();
      map.remove();
      inner.remove();
      controller.current = null;
    };
  }, []);

  useEffect(() => {
    controller.current?.update(state);
  }, [state]);

  // zIndex 0 keeps Leaflet's internal layers underneath the app's overlays.
  return <View ref={host} style={{ flex: 1, overflow: 'hidden', zIndex: 0 }} />;
}
