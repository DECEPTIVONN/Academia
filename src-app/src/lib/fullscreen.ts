/**
 * fullscreen.ts — Modo tela cheia manual com compatibilidade cross-browser.
 *
 * Port adaptado do `useCrossBrowserFullscreen` do NavigationShellStandalone.tsx
 * (arquivo de referência), normalizando os prefixes webkit/moz/ms e mantendo o
 * estado sincronizado em bidirecional via `fullscreenchange`.
 *
 * v4.83.0 — NO APK o caminho é outro: o WebView Android não implementa a
 * Fullscreen API (`requestFullscreen` não existe), então o toggle delega ao
 * plugin nativo `NativeShell` (modo imersivo de verdade: esconde status bar e
 * barra de navegação). O evento `academia:fullscreen-changed` mantém o estado
 * do React sincronizado quando a tela cheia é pedida por outro caminho (pref de
 * tela cheia automática, `lib/auto-fullscreen.ts`).
 *
 * Não confundir com `lib/auto-fullscreen.ts` (pref de primeiro gesto da v4.4.0):
 * este hook é a UI manual (botões do Top Bar e da Sidebar HUD).
 */

import { useCallback, useEffect, useState } from 'react';
import {
  FULLSCREEN_CHANGED_EVENT,
  getNativeFullscreen,
  isNativeAndroid,
  setNativeFullscreen,
} from '@/lib/native-shell';

type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
};

type FsElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
};

const FS_EVENTS = [
  'fullscreenchange',
  'webkitfullscreenchange',
  'mozfullscreenchange',
  'MSFullscreenChange',
] as const;

function activeFullscreen(): boolean {
  const doc = document as FsDocument;
  return !!(
    document.fullscreenElement ||
    doc.webkitFullscreenElement ||
    doc.mozFullScreenElement ||
    doc.msFullscreenElement
  );
}

export function useCrossBrowserFullscreen() {
  const native = isNativeAndroid();
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document === 'undefined' || native ? false : activeFullscreen()
  );

  /* APK: o estado real mora no lado nativo — lê no mount porque a pref de tela
     cheia automática é aplicada antes deste componente existir. */
  useEffect(() => {
    if (!native) return;
    let alive = true;
    void getNativeFullscreen().then((active) => {
      if (alive) setIsFullscreen(active);
    });
    return () => {
      alive = false;
    };
  }, [native]);

  useEffect(() => {
    if (native) {
      const onNativeChange = (event: Event) => {
        const detail = (event as CustomEvent<boolean>).detail;
        setIsFullscreen(Boolean(detail));
      };
      document.addEventListener(FULLSCREEN_CHANGED_EVENT, onNativeChange);
      return () => document.removeEventListener(FULLSCREEN_CHANGED_EVENT, onNativeChange);
    }

    const handleFsChange = () => setIsFullscreen(activeFullscreen());
    for (const evt of FS_EVENTS) document.addEventListener(evt, handleFsChange);
    return () => {
      for (const evt of FS_EVENTS) document.removeEventListener(evt, handleFsChange);
    };
  }, [native]);

  const toggleFullscreen = useCallback(() => {
    /* APK: modo imersivo nativo (o WebView não tem Fullscreen API). */
    if (native) {
      const next = !isFullscreen;
      setIsFullscreen(next);
      void setNativeFullscreen(next).then((applied) => setIsFullscreen(applied));
      return;
    }

    try {
      const doc = document as FsDocument;
      const docEl = document.documentElement as FsElement;

      if (!isFullscreen) {
        if (docEl.requestFullscreen) docEl.requestFullscreen().catch(() => {});
        else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();
        else if (docEl.mozRequestFullScreen) docEl.mozRequestFullScreen();
        else if (docEl.msRequestFullscreen) docEl.msRequestFullscreen();
      } else {
        if (doc.exitFullscreen) doc.exitFullscreen().catch(() => {});
        else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
        else if (doc.mozCancelFullScreen) doc.mozCancelFullScreen();
        else if (doc.msExitFullscreen) doc.msExitFullscreen();
      }
    } catch (err) {
      console.warn('Fullscreen request failed:', err);
    }
  }, [isFullscreen, native]);

  return { isFullscreen, toggleFullscreen };
}
