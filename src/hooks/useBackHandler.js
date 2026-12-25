import { useEffect, useRef } from 'react';

// Global LIFO stack + race-free browser History depth manager
const backStack = [];
let listenerAttached = false;
let suppressNextPop = 0;
let pendingBacks = 0;
let flushScheduled = false;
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

const scheduleHistoryFlush = () => {
  if (flushScheduled) return;
  flushScheduled = true;

  // Flush after React finishes committing all mount/unmount effects in the same tick
  Promise.resolve().then(() => {
    flushScheduled = false;
    if (pendingBacks > 0) {
      const steps = pendingBacks;
      pendingBacks = 0;
      suppressNextPop++;
      window.history.go(-steps);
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

    // If an old layer unmounted in the same render tick, reuse its history slot instead of racing back()+pushState()
    if (pendingBacks > 0) {
      pendingBacks--;
    } else {
      window.history.pushState({ jodjangLayer: entry.id }, '');
    }

    return () => {
      const idx = backStack.findIndex(item => item.id === entry.id);
      if (idx !== -1) {
        backStack.splice(idx, 1);
      }

      // If closed via UI button (not hardware Back), batch history unwind after commit
      if (!entry.poppedByBrowser) {
        pendingBacks++;
        scheduleHistoryFlush();
      }
    };
  }, [isActive]);
};

export default useBackHandler;
