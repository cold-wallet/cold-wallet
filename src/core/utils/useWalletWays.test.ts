import { renderHook, waitFor } from '@testing-library/react';
import useWalletWays, { useHasCamera } from './useWalletWays';

afterEach(() => vi.unstubAllGlobals());
const browserWith = (devices?: { kind: string }[]) => vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
  mediaDevices: devices && { getUserMedia: vi.fn(), enumerateDevices: async () => devices },
}));

it('a browser with no cameras to ask about (a page over http): no scanning offered, from the first moment', () => {
  browserWith();
  const seen: (boolean | null)[] = [];
  renderHook(() => { seen.push(useHasCamera()); });
  expect(seen).toEqual([false]);
  expect(renderHook(() => useWalletWays()).result.current.long).toBe('Paste its address');
});

it('otherwise known once the browser has said what it has', async () => {
  browserWith([{ kind: 'videoinput' }]);
  const camera = renderHook(() => useHasCamera()).result;
  expect(camera.current).toBeNull();
  await waitFor(() => expect(camera.current).toBe(true));
  browserWith([{ kind: 'audioinput' }]);
  const none = renderHook(() => useHasCamera()).result;
  await waitFor(() => expect(none.current).toBe(false));
});
