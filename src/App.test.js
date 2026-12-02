import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';

const KEY = 'AbCdEfGhIjKlMnOpQrSt12';

function mockApi(handlers) {
  global.fetch = jest.fn(async (url, options = {}) => {
    const name = String(url).replace(`/d/${KEY}/api/`, '');
    const result = handlers[name](options);
    return { ok: result.status < 400, status: result.status, json: async () => result.body };
  });
}

afterEach(() => {
  window.history.pushState({}, '', '/');
  delete global.fetch;
});

test('without a display link it asks for the link', () => {
  render(<App />);
  expect(screen.getByText(/Open the display link/i)).toBeInTheDocument();
});

test('an unknown or revoked link shows the inactive screen', async () => {
  window.history.pushState({}, '', `/d/${KEY}`);
  mockApi({ session: () => ({ status: 404, body: { error: 'inactive', code: 'inactive' } }) });
  render(<App />);
  expect(await screen.findByText(/Display not active/i)).toBeInTheDocument();
});

test('asks for the PIN, then shows the platform choices', async () => {
  window.history.pushState({}, '', `/d/${KEY}`);
  let authenticated = false;
  mockApi({
    session: () => ({ status: 200, body: { name: 'Joe Cafe', authenticated } }),
    auth: (options) => {
      authenticated = JSON.parse(options.body).pin === '1234';
      return authenticated ? { status: 200, body: { ok: true } } : { status: 401, body: { error: 'Incorrect PIN.', code: 'bad_pin' } };
    },
    config: () => ({ status: 200, body: {} }),
  });
  render(<App />);

  const input = await screen.findByLabelText('PIN');
  expect(screen.getByText('Joe Cafe')).toBeInTheDocument();
  userEvent.type(input, '0000');
  expect(await screen.findByText('Incorrect PIN.')).toBeInTheDocument();

  userEvent.type(screen.getByLabelText('PIN'), '1234');
  await waitFor(() => expect(screen.getByRole('button', { name: /Instagram Live follower counter/i })).toBeInTheDocument());
  expect(screen.getByRole('button', { name: /Google reviews QR code/i })).toBeInTheDocument();
});
