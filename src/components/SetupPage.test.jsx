import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SetupPage from './SetupPage';
import { readPreference, writePreference } from '../preferences';

const KEY = 'AbCdEfGhIjKlMnOpQrSt12';

beforeEach(() => window.history.pushState({}, '', `/d/${KEY}`));
afterEach(() => { window.localStorage.clear(); window.history.pushState({}, '', '/'); });

test('remembers the chosen platform and reopens it without asking again', () => {
  const onConnect = jest.fn();
  const { unmount } = render(<SetupPage onConnect={onConnect} />);
  userEvent.click(screen.getByRole('button', { name: /Google reviews/i }));
  expect(readPreference('platform')).toBe('google');
  expect(onConnect).toHaveBeenCalledWith(expect.objectContaining({ platform: 'google' }));
  unmount();

  const next = jest.fn();
  render(<SetupPage onConnect={next} />);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ platform: 'google' }));
  expect(screen.queryByText(/Choose your audience action/i)).not.toBeInTheDocument();
});

test('shows the platform choice when nothing is saved, and keeps each display link separate', () => {
  writePreference('platform', 'google');
  window.history.pushState({}, '', '/d/ZyXwVuTsRqPoNmLkJiHg98');
  render(<SetupPage onConnect={jest.fn()} />);
  expect(screen.getByText(/Choose your audience action/i)).toBeInTheDocument();
});
