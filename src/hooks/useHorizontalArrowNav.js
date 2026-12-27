import { useRef, useCallback } from 'react';

/**
 * Enables Left/Right keyboard arrow navigation on horizontal pill/tab bars,
 * automatically moving focus, selecting the adjacent item, and smoothly scrolling it into view.
 */
export function useHorizontalArrowNav(items, activeValue, onSelect) {
  const itemRefs = useRef([]);

  const selectAt = useCallback((idx) => {
    if (!items.length) return;
    const clamped = Math.max(0, Math.min(items.length - 1, idx));
    onSelect(items[clamped]);
    const el = itemRefs.current[clamped];
    if (el) {
      el.focus?.({ preventScroll: true });
      el.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [items, onSelect]);

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const currentIdx = Math.max(0, items.indexOf(activeValue));
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      selectAt(currentIdx + delta);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectAt(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectAt(items.length - 1);
    }
  }, [items, activeValue, selectAt]);

  const setItemRef = useCallback((idx) => (el) => {
    itemRefs.current[idx] = el;
  }, []);

  return { handleKeyDown, setItemRef, selectAt };
}
