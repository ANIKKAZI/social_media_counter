import React from 'react';
import { act, render, screen } from '@testing-library/react';
import DesignSpinToWin from './DesignSpinToWin';
import useActivitySession from '../hooks/useActivitySession';

jest.mock('../hooks/useActivitySession');

test('a scan starts the wheel, while follower and review increases do not', () => {
  jest.useFakeTimers();
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(window, 'crypto');
  Object.defineProperty(window, 'crypto', { configurable: true, value: { getRandomValues: values => { values[0] = 0; return values; } } });
  let onScan;
  useActivitySession.mockImplementation((activity, platform, enabled, callback) => {
    onScan = callback;
    return { qrUrl: enabled ? 'https://example.com/activity/session' : '', error: '' };
  });
  const onActivityBusyChange = jest.fn();
  const { rerender, unmount } = render(<DesignSpinToWin followers={10} username="shop" onActivityBusyChange={onActivityBusyChange} />);
  rerender(<DesignSpinToWin followers={11} username="shop" onActivityBusyChange={onActivityBusyChange} />);
  expect(screen.getByText('Scan the QR code to spin')).toBeInTheDocument();
  act(() => onScan());
  expect(onActivityBusyChange).toHaveBeenLastCalledWith(true);
  expect(screen.getByText(/spinning your reward/i)).toBeInTheDocument();
  act(() => jest.advanceTimersByTime(5200));
  expect(screen.getByText(/Reward revealed/i)).toBeInTheDocument();
  act(() => jest.advanceTimersByTime(15_000));
  expect(onActivityBusyChange).toHaveBeenLastCalledWith(false);
  unmount();
  if (cryptoDescriptor) Object.defineProperty(window, 'crypto', cryptoDescriptor);
  else delete window.crypto;
  jest.useRealTimers();
});
