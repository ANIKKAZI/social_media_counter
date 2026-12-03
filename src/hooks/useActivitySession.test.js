import { act, renderHook, waitFor } from '@testing-library/react';
import useActivitySession from './useActivitySession';
import { createActivitySession } from '../liveData';

jest.mock('../liveData', () => ({
  createActivitySession: jest.fn(),
  getDisplayBase: () => '/d/business',
}));

test('shows a QR only while its display is connected and delivers scans to its callback', async () => {
  const streams = [];
  const original = global.EventSource;
  global.EventSource = class {
    constructor(url) { this.url = url; this.close = jest.fn(); streams.push(this); }
  };
  createActivitySession.mockResolvedValue({ token: 'token-one' });
  const onScan = jest.fn();
  const { result, unmount } = renderHook(() => useActivitySession('spin', 'instagram', true, onScan));
  await waitFor(() => expect(streams).toHaveLength(1));
  expect(result.current.qrUrl).toBe('');
  expect(streams[0].url).toBe('/d/business/api/activity-events/token-one');
  act(() => streams[0].onopen());
  expect(result.current.qrUrl).toBe(`${window.location.origin}/activity/token-one`);
  act(() => streams[0].onmessage());
  expect(onScan).toHaveBeenCalledTimes(1);
  expect(result.current.qrUrl).toBe('');
  expect(streams[0].close).toHaveBeenCalled();
  unmount();
  global.EventSource = original;
});
