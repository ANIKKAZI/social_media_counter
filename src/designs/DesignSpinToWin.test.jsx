import React from 'react';
import { act, render, screen } from '@testing-library/react';
import DesignSpinToWin, { RESULT_MS } from './DesignSpinToWin';
import useActivitySession from '../hooks/useActivitySession';
import { SCAN_DELAY_MS } from '../hooks/useScanQueue';

jest.mock('../hooks/useActivitySession');

describe('DesignSpinToWin', () => {
  let onScan;
  let cryptoDescriptor;
  beforeEach(() => {
    jest.useFakeTimers();
    cryptoDescriptor = Object.getOwnPropertyDescriptor(window, 'crypto');
    Object.defineProperty(window, 'crypto', { configurable: true, value: { getRandomValues: values => { values[0] = 0; return values; } } });
    useActivitySession.mockImplementation((activity, platform, enabled, callback) => {
      onScan = callback;
      return { qrUrl: enabled ? 'https://example.com/activity/session' : '', error: '' };
    });
  });
  afterEach(() => {
    if (cryptoDescriptor) Object.defineProperty(window, 'crypto', cryptoDescriptor);
    else delete window.crypto;
    jest.useRealTimers();
  });

  it('ignores count increases; a scan spins after the delay and the reward stays up for 20 seconds', () => {
    const onActivityBusyChange = jest.fn();
    const { rerender, unmount } = render(<DesignSpinToWin followers={10} username="shop" onActivityBusyChange={onActivityBusyChange} />);
    rerender(<DesignSpinToWin followers={11} username="shop" onActivityBusyChange={onActivityBusyChange} />);
    expect(screen.getByText('Scan the QR code to spin')).toBeInTheDocument();

    act(() => onScan());
    expect(onActivityBusyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(/your spin starts in a moment/i)).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(SCAN_DELAY_MS));
    expect(screen.getByText(/Spinning your reward/i)).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(5200));
    expect(screen.getByText(/Reward revealed/i)).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(RESULT_MS - 1));
    expect(onActivityBusyChange).toHaveBeenLastCalledWith(true);
    act(() => jest.advanceTimersByTime(1));
    expect(onActivityBusyChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByText('Scan the QR code to spin')).toBeInTheDocument();
    unmount();
  });

  it('keeps the QR visible during the spin and plays a scan made meanwhile once the reward clears', () => {
    render(<DesignSpinToWin followers={10} username="shop" />);
    act(() => onScan());
    act(() => jest.advanceTimersByTime(SCAN_DELAY_MS));
    expect(useActivitySession).toHaveBeenLastCalledWith('spin', 'instagram', true, expect.any(Function));

    act(() => onScan());
    act(() => jest.advanceTimersByTime(5200));
    expect(screen.getByText(/Reward revealed/i)).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(RESULT_MS));
    expect(screen.getByText(/Spinning your reward/i)).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(5200));
    expect(screen.getByText(/Reward revealed/i)).toBeInTheDocument();
  });
});
