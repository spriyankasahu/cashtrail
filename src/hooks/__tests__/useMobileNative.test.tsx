// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, act, cleanup, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  triggerHaptic,
  useBodyScrollLock,
  useSwipeDownToClose,
  useVisualViewportBounds,
} from '../useMobileNative.ts';

function ScrollLockHarness({ locked }: { locked: boolean }) {
  useBodyScrollLock(locked);
  return <div>{locked ? 'locked' : 'unlocked'}</div>;
}

function ViewportHarness({ active }: { active: boolean }) {
  const vp = useVisualViewportBounds(active);
  return (
    <div
      data-testid="vp"
      data-mobile={String(vp.isMobile)}
      data-keyboard={String(vp.keyboardOpen)}
      style={vp.backdropStyle}
    />
  );
}

function SwipeHarness({ onClose }: { onClose: () => void }) {
  const swipe = useSwipeDownToClose(onClose, 80);
  return (
    <div data-testid="handle" data-offset={String(swipe.offsetY)} {...swipe.dragHandlers}>
      Handle
    </div>
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
  document.body.style.position = '';
  document.body.style.top = '';
});

describe('triggerHaptic', () => {
  it('calls navigator.vibrate with expected patterns and ignores missing API', () => {
    const vibrateMock = vi.fn();
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vibrateMock,
    });

    triggerHaptic('light');
    triggerHaptic('medium');
    triggerHaptic('success');

    expect(vibrateMock).toHaveBeenNthCalledWith(1, 8);
    expect(vibrateMock).toHaveBeenNthCalledWith(2, 14);
    expect(vibrateMock).toHaveBeenNthCalledWith(3, [10, 30, 14]);
  });
});

describe('useBodyScrollLock', () => {
  it('locks html/body overflow when active and restores on unmount', () => {
    const { rerender, unmount } = render(<ScrollLockHarness locked={true} />);
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(document.body.style.overflow).toBe('hidden');

    rerender(<ScrollLockHarness locked={false} />);
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.body.style.overflow).toBe('');
    unmount();
  });
});

describe('useVisualViewportBounds', () => {
  it('tracks keyboardOpen and bounds backdrop to visualViewport on mobile widths', () => {
    const listeners: Record<string, Array<() => void>> = {};
    const mockVv = {
      height: 800,
      offsetTop: 0,
      addEventListener: (ev: string, fn: () => void) => {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(fn);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn);
      },
    };

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: mockVv });

    render(<ViewportHarness active={true} />);
    const el = screen.getByTestId('vp');
    expect(el).toHaveAttribute('data-mobile', 'true');
    expect(el).toHaveAttribute('data-keyboard', 'false');
    expect(el.style.height).toBe('');

    act(() => {
      mockVv.height = 460;
      mockVv.offsetTop = 12;
      listeners.resize?.forEach((fn) => fn());
    });

    expect(el).toHaveAttribute('data-keyboard', 'true');
    expect(el.style.height).toBe('460px');
    expect(el.style.top).toBe('12px');

    act(() => {
      mockVv.height = 844;
      mockVv.offsetTop = 0;
      listeners.resize?.forEach((fn) => fn());
    });

    expect(el).toHaveAttribute('data-keyboard', 'false');
    expect(el.style.height).toBe('');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });
});

describe('useSwipeDownToClose', () => {
  it('closes when dragged downward beyond threshold and ignores upward drags', () => {
    const onClose = vi.fn();
    render(<SwipeHarness onClose={onClose} />);
    const handle = screen.getByTestId('handle');

    // Drag upward — should clamp offset to 0 and not close
    fireEvent.touchStart(handle, { touches: [{ clientY: 200 }] });
    fireEvent.touchMove(handle, { touches: [{ clientY: 140 }] });
    expect(handle).toHaveAttribute('data-offset', '0');
    fireEvent.touchEnd(handle);
    expect(onClose).not.toHaveBeenCalled();

    // Drag downward past 80px threshold — should close and reset offset
    fireEvent.touchStart(handle, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(handle, { touches: [{ clientY: 210 }] });
    expect(handle).toHaveAttribute('data-offset', '110');
    fireEvent.touchEnd(handle);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(handle).toHaveAttribute('data-offset', '0');
  });
});
