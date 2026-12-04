import React from 'react';
import { act, render, screen } from '@testing-library/react';
import DesignChristmas, { DELIVERY_MS, REVEAL_MS } from './DesignChristmas';
import { SCAN_DELAY_MS } from '../hooks/useScanQueue';
import useActivitySession from '../hooks/useActivitySession';

jest.mock('../hooks/useActivitySession');

describe('DesignChristmas', () => {
  let onScan;
  beforeEach(() => {
    jest.useFakeTimers();
    useActivitySession.mockImplementation((activity, platform, enabled, callback) => {
      onScan = callback;
      return { qrUrl: enabled ? 'https://example.com/activity/session' : '', error: '' };
    });
  });
  afterEach(() => {
    jest.useRealTimers();
    useActivitySession.mockReset();
  });

  it('keeps the activity idle as the live count changes and starts the gift delivery only after a scan', () => {
    const config = {
      spinRewards: [{ label: 'FREE DESSERT', description: 'A dessert on us', active: true }],
      spinRedemptionInstructions: 'Show this screen to redeem.',
    };
    const { rerender } = render(<DesignChristmas followers={10} username="shop" spinConfig={config} />);
    expect(useActivitySession).toHaveBeenLastCalledWith('christmas', 'instagram', true, expect.any(Function));
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /SCAN TO RECEIVE\s+YOUR GIFT FROM SANTA!/i })).toBeInTheDocument();

    rerender(<DesignChristmas followers={11} username="shop" spinConfig={config} />);
    expect(screen.queryByText(/someone is here/i)).not.toBeInTheDocument();

    act(() => onScan());
    expect(screen.queryByText(/someone is here/i)).not.toBeInTheDocument();
    act(() => jest.advanceTimersByTime(SCAN_DELAY_MS));
    expect(screen.getByText('HO HO HO! Someone is here!')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(DELIVERY_MS));
    act(() => jest.advanceTimersByTime(1_700));
    expect(screen.getByText('FREE DESSERT')).toBeInTheDocument();
    expect(screen.getByText('A dessert on us')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(REVEAL_MS));
    expect(screen.queryByText('FREE DESSERT')).not.toBeInTheDocument();
  });

  it('shows only Google rating and reviews in Google mode', () => {
    render(<DesignChristmas followers={1234} username="Example Business" platform="google" rating={4.6} />);
    expect(screen.getByText(/4\.6/)).toBeInTheDocument();
    expect(screen.getByText('1,234')).toBeInTheDocument();
    expect(screen.getByText('RATING')).toBeInTheDocument();
    expect(screen.getByText('REVIEWS')).toBeInTheDocument();
    expect(screen.queryByText('FOLLOWERS')).not.toBeInTheDocument();
  });

  it('queues additional scans without hiding the QR or starting a second delivery early', () => {
    const onActivityBusyChange = jest.fn();
    const { container } = render(<DesignChristmas followers={1_234_567} username="shop" onActivityBusyChange={onActivityBusyChange} />);
    expect(screen.getByText('1,234,567')).toBeInTheDocument();
    expect(screen.queryByText('REVIEWS')).not.toBeInTheDocument();
    act(() => onScan());
    act(() => jest.advanceTimersByTime(SCAN_DELAY_MS));
    act(() => onScan());
    expect(onActivityBusyChange).toHaveBeenLastCalledWith(true);
    act(() => jest.advanceTimersByTime(DELIVERY_MS));
    expect(container.querySelector('.christmas-delivery')).toBeInTheDocument();
    expect(screen.getByLabelText('Scan to receive a Christmas gift')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(1_700));
    expect(screen.getByText('MERRY CHRISTMAS!')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(REVEAL_MS));
    expect(screen.getByText('HO HO HO! Someone is here!')).toBeInTheDocument();
    expect(onActivityBusyChange).toHaveBeenLastCalledWith(true);
  });
});
