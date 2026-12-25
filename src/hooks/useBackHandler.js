import { useEffect, useRef } from 'react';

// Global LIFO stack so Android/browser Back closes only the topmost active layer
const backStack = [];
let listenerAttached = false;
let suppressNextPop = 0;
let seq = 0;

const ensurePopstateListener = () => {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;

  window.addEventListener('popstate', () => {
    if (suppressNextPop > 0) {
      suppressNextPop--;
      return;
    }

    const top = backStack[backStack.length - 1];
    if (top) {
      top.poppedByBrowser = true;
      top.onBackRef.current?.();
    }
  });
};

/**
 * Registers a layer in the browser History stack while `isActive` is true.
 * Pressing Android/Browser Back invokes `onBack` for the topmost layer only.
 */
export const useBackHandler = (isActive, onBack) => {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!isActive || typeof window === 'undefined') return;

    ensurePopstateListener();

    const entry = {
      id: ++seq,
      onBackRef,
      poppedByBrowser: false
    };

    backStack.push(entry);
    window.history.pushState({ jodjangLayer: entry.id }, '');

    return () => {
      const idx = backStack.findIndex(item => item.id === entry.id);
      if (idx !== -1) {
        backStack.splice(idx, 1);
      }

      // If closed via UI button (not hardware Back), pop our pushed history entry silently
      if (!entry.poppedByBrowser) {
        suppressNextPop++;
        window.history.back();
      }
    };
  }, [isActive]);
};

export default useBackHandler;
