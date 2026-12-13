/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect } from 'react';
import { BaseplateViewport } from './components/BaseplateViewport';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPresenceProvider } from './context/AuthPresenceProvider';
import { SONS } from './scene/soundConfig';

function createUiAudioPool(url: string | undefined, size = 4) {
  if (!url) return () => {};
  const pool: HTMLAudioElement[] = [];
  let idx = 0;
  return (volume = 0.45, pitchMin = 0.95, pitchMax = 1.05) => {
    let audio = pool[idx];
    if (!audio) {
      audio = new Audio(url);
      pool[idx] = audio;
    }
    idx = (idx + 1) % size;
    audio.currentTime = 0;
    audio.volume = volume;
    audio.playbackRate = pitchMin + Math.random() * (pitchMax - pitchMin);
    void audio.play().catch(() => {});
  };
}

export default function App() {
  useEffect(() => {
    const playHudClick = createUiAudioPool(SONS.click[0], 4);
    const playKeyType = createUiAudioPool(SONS.teclado_digitando[0], 6);

    const onPointerDown = (e: PointerEvent) => {
      if (document.pointerLockElement) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.tagName === 'CANVAS') return;
      if (target.closest('button, [role="button"], a, select, input[type="checkbox"], input[type="radio"]')) {
        playHudClick(0.45, 0.96, 1.04);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const isTextField =
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable;
      if (!isTextField) return;
      if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Space') {
        playKeyType(0.35, 0.93, 1.07);
      }
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  return (
    <ErrorBoundary>
      <AuthPresenceProvider>
        <BaseplateViewport />
      </AuthPresenceProvider>
    </ErrorBoundary>
  );
}
