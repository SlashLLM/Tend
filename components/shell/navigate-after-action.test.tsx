import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const push = vi.fn();
const replace = vi.fn();
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push, replace }) }));
const { useNavigateAfterAction } = await import('@/lib/use-navigate-after-action');

describe('useNavigateAfterAction', () => {
  it('waits for the action’s transition to finish, then navigates exactly once', () => {
    push.mockClear();
    const { result, rerender } = renderHook(({ pending }) => useNavigateAfterAction(pending), { initialProps: { pending: true } });
    act(() => result.current.go('/growth/snapshot'));
    expect(push).not.toHaveBeenCalled(); // still inside the action → no racing navigation
    expect(result.current.going).toBe(true);
    rerender({ pending: false });
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/growth/snapshot');
    rerender({ pending: false });
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('can replace instead of push', () => {
    replace.mockClear();
    const { result } = renderHook(() => useNavigateAfterAction(false));
    act(() => result.current.go('/observe', { replace: true }));
    expect(replace).toHaveBeenCalledWith('/observe');
  });
});
