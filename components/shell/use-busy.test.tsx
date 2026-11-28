import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
const refresh = vi.fn();
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));
const { useBusy } = await import('@/lib/use-busy');

describe('useBusy', () => {
  it('is pending while the action runs, and clears when it settles — even if it fails', async () => {
    const { result } = renderHook(() => useBusy());
    let finish!: () => void;
    act(() => result.current[1](() => new Promise<void>((r) => (finish = r))));
    expect(result.current[0]).toBe(true);
    await act(async () => finish());
    expect(result.current[0]).toBe(false);

    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => result.current[1](() => Promise.reject(new Error('nope'))));
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](() => { throw new Error('sync'); }));
    await act(async () => {});
    expect(result.current[0]).toBe(false);
    err.mockRestore();
  });

  it('runs the function straight away, like startTransition', () => {
    const { result } = renderHook(() => useBusy());
    const fn = vi.fn();
    act(() => result.current[1](fn));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('re-reads the page shortly after a successful action (the router can drop the action’s own update)', async () => {
    vi.useFakeTimers();
    refresh.mockClear();
    const { result } = renderHook(() => useBusy());
    await act(async () => result.current[1](async () => {}));
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(2000));
    expect(refresh).toHaveBeenCalledTimes(2);
    refresh.mockClear();
    const off = renderHook(() => useBusy({ refresh: false }));
    await act(async () => off.result.current[1](async () => {}));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(refresh).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
