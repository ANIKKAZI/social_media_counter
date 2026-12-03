import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import DisplayManager from './DisplayManager';
import GoogleReviews from './GoogleReviews';

jest.mock('../designs', () => ({
  getAllDesigns: () => [
    { name: 'Activity', Component: ({ onActivityBusyChange }) => (
      <div>
        <button onClick={() => onActivityBusyChange(true)}>Begin activity</button>
        <button onClick={() => onActivityBusyChange(false)}>Finish activity</button>
      </div>
    ) },
    { name: 'Other', Component: () => <div>Other design</div> },
  ],
}));
jest.mock('../liveData', () => ({ fetchGoogleReviews: () => Promise.resolve({ reviewCount: 1 }) }));

test.each([
  ['Instagram', DisplayManager],
  ['Google', GoogleReviews],
])('%s auto-rotation waits for the activity to finish', async (name, Component) => {
  jest.useFakeTimers();
  const { unmount } = render(<Component config={{}} />);
  await act(async () => {});
  fireEvent.click(screen.getByText('⚙'));
  fireEvent.click(screen.getByText('OFF'));
  act(() => jest.advanceTimersByTime(30_000));
  fireEvent.click(screen.getByText('Begin activity'));
  act(() => jest.advanceTimersByTime(30_400));
  expect(screen.queryByText('Other design')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Finish activity'));
  act(() => jest.advanceTimersByTime(30_400));
  expect(screen.getByText('Other design')).toBeInTheDocument();
  unmount();
  jest.useRealTimers();
});
