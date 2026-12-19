import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';

export type HapticStyle = 'light' | 'medium' | 'success';

/**
 * Triggers a subtle tactile vibration where supported (Android Chrome / TWA / Capacitor),
 * degrading silently to a no-op on iOS Safari and desktop browsers.
 */
export function triggerHaptic(style: HapticStyle = 'light'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (style === 'success') {
      navigator.vibrate([10, 30, 14]);
    } else if (style === 'medium') {
      navigator.vibrate(14);
    } else {
      navigator.vibrate(8);
    }
  } catch {
    // Ignore vibration errors in restricted contexts
  }
}

/**
 * Prevents background page scrolling on iOS & Android while a modal sheet or drawer is open,
 * pinning the body on touch devices so iOS Safari cannot rubber-band or scroll underneath.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === 'undefined' || typeof window === 'undefined') return;
    const isTouchDevice =
      'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevPosition = body.style.position;
    const prevTop = body.style.top;
    const prevLeft = body.style.left;
    const prevRight = body.style.right;
    const prevWidth = body.style.width;
    const scrollY = isTouchDevice ? window.scrollY : 0;

    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';
    if (isTouchDevice) {
      body.style.position = 'fixed';
      body.style.top = `-${scrollY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
    }

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      if (isTouchDevice) {
        body.style.position = prevPosition;
        body.style.top = prevTop;
        body.style.left = prevLeft;
        body.style.right = prevRight;
        body.style.width = prevWidth;
        window.scrollTo(0, scrollY);
      }
    };
  }, [locked]);
}

export interface VisualViewportState {
  isMobile: boolean;
  keyboardOpen: boolean;
  backdropStyle: React.CSSProperties | undefined;
}

/**
 * Tracks window.visualViewport on mobile viewports so sheets and app shells stay strictly fitted
 * inside the visible area above the iOS/Android software keyboard without overflowing.
 */
export function useVisualViewportBounds(
  active: boolean,
  mobileBreakpointPx = 768,
): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    isMobile: false,
    keyboardOpen: false,
    backdropStyle: undefined,
  });
  const wasKeyboardOpenRef = useRef(false);

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      wasKeyboardOpenRef.current = false;
      setState({ isMobile: false, keyboardOpen: false, backdropStyle: undefined });
      return;
    }

    const isTouchDevice =
      'ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

    const update = () => {
      const isMobile = window.innerWidth < mobileBreakpointPx;
      if (!isMobile || !window.visualViewport) {
        wasKeyboardOpenRef.current = false;
        setState({ isMobile, keyboardOpen: false, backdropStyle: undefined });
        return;
      }

      const vv = window.visualViewport;
      const keyboardOpen = vv.height < window.innerHeight * 0.8;
      if (wasKeyboardOpenRef.current && !keyboardOpen && isTouchDevice && document.body.style.position !== 'fixed') {
        window.scrollTo(0, 0);
      }
      wasKeyboardOpenRef.current = keyboardOpen;

      setState({
        isMobile: true,
        keyboardOpen,
        backdropStyle: keyboardOpen
          ? {
              top: `${Math.max(0, Math.round(vv.offsetTop))}px`,
              height: `${Math.round(vv.height)}px`,
              bottom: 'auto',
            }
          : undefined,
      });
    };

    update();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [active, mobileBreakpointPx]);

  return state;
}

export interface SwipeDownResult {
  offsetY: number;
  isDragging: boolean;
  dragHandlers: {
    onTouchStart: (e: React.TouchEvent) => void;
    onTouchMove: (e: React.TouchEvent) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
}

/**
 * Provides iOS UIKit-style drag-down-to-dismiss touch physics for bottom sheet handles and headers.
 */
export function useSwipeDownToClose(
  onClose: () => void,
  thresholdPx = 84,
): SwipeDownResult {
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const [offsetY, setOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const reset = useCallback(() => {
    startYRef.current = null;
    setIsDragging(false);
    setOffsetY(0);
  }, []);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    startYRef.current = e.touches[0].clientY;
    startTimeRef.current = Date.now();
    setIsDragging(true);
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (startYRef.current === null || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - startYRef.current;
    if (delta > 0) {
      setOffsetY(delta);
    } else {
      setOffsetY(0);
    }
  }, []);

  const onTouchEnd = useCallback(() => {
    if (startYRef.current === null) return;
    const elapsed = Math.max(1, Date.now() - startTimeRef.current);
    const velocity = offsetY / elapsed;
    const shouldClose = offsetY >= thresholdPx || (offsetY > 36 && velocity > 0.45);
    reset();
    if (shouldClose) {
      triggerHaptic('light');
      onClose();
    }
  }, [offsetY, onClose, reset, thresholdPx]);

  return {
    offsetY,
    isDragging,
    dragHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: reset,
    },
  };
}
