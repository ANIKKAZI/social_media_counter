import { act, renderHook } from '@testing-library/react';
import useActivitySession, { GRACE_MS, REFRESH_MS } from './useActivitySession';
import { createActivitySession } from '../liveData';

jest.mock('../liveData', () => ({
  createActivitySession: jest.fn(),
  getDisplayBase: () => '/d/business',
}));

describe('useActivitySession', () => {
  let streams;
  const originalEventSource = global.EventSource;
  const flush = () => act(async () => {});
  const advance = ms => act(async () => { jest.advanceTimersByTime(ms); });
  const qr = token => `${window.location.origin}/activity/${token}`;

  beforeEach(() => {
    jest.useFakeTimers();
    streams = [];
    global.EventSource = class {
      constructor(url) { this.url = url; this.close = jest.fn(); streams.push(this); }
    };
    createActivitySession.mockReset();
    let count = 0;
    createActivitySession.mockImplementation(async () => ({ token: `token-${++count}` }));
  });
  afterEach(() => {
    global.EventSource = originalEventSource;
    jest.useRealTimers();
  });

  it('shows a QR only once its display is connected and requests the next one right after a scan', async () => {
    const onScan = jest.fn();
    const { result, unmount } = renderHook(() => useActivitySession('spin', 'instagram', true, onScan));
    await flush();
    expect(streams).toHaveLength(1);
    expect(streams[0].url).toBe('/d/business/api/activity-events/token-1');
    expect(result.current.qrUrl).toBe('');
    act(() => streams[0].onopen());
    expect(result.current.qrUrl).toBe(qr('token-1'));

    act(() => streams[0].onmessage());
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(streams[0].close).toHaveBeenCalled();
    await flush();
    expect(streams).toHaveLength(2);
    act(() => streams[1].onopen());
    expect(result.current.qrUrl).toBe(qr('token-2'));
    unmount();
  });

  it('swaps in a new QR on a timer but keeps the previous one scannable for the grace period', async () => {
    const onScan = jest.fn();
    const { result, unmount } = renderHook(() => useActivitySession('puzzle', 'google', true, onScan));
    await flush();
    act(() => streams[0].onopen());
    await advance(REFRESH_MS);
    expect(streams).toHaveLength(2);
    act(() => streams[1].onopen());
    expect(result.current.qrUrl).toBe(qr('token-2'));
    expect(streams[0].close).not.toHaveBeenCalled();

    act(() => streams[0].onmessage());
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(result.current.qrUrl).toBe(qr('token-2'));
    expect(streams).toHaveLength(2);

    await advance(GRACE_MS);
    expect(streams[1].close).not.toHaveBeenCalled();
    unmount();
  });

  it('closes the previous stream once the grace period ends', async () => {
    const { unmount } = renderHook(() => useActivitySession('puzzle', 'google', true, jest.fn()));
    await flush();
    act(() => streams[0].onopen());
    await advance(REFRESH_MS);
    act(() => streams[1].onopen());
    await advance(GRACE_MS - 1);
    expect(streams[0].close).not.toHaveBeenCalled();
    await advance(1);
    expect(streams[0].close).toHaveBeenCalled();
    unmount();
  });

  it('retries after a connection error without leaving a stale QR on screen', async () => {
    const { result, unmount } = renderHook(() => useActivitySession('spin', 'instagram', true, jest.fn()));
    await flush();
    act(() => streams[0].onopen());
    act(() => streams[0].onerror());
    expect(result.current.qrUrl).toBe('');
    expect(result.current.error).toMatch(/Retrying/);
    await advance(5_000);
    expect(streams).toHaveLength(2);
    act(() => streams[1].onopen());
    expect(result.current.qrUrl).toBe(qr('token-2'));
    expect(result.current.error).toBe('');
    unmount();
  });
});
