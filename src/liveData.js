// Every business has its own link: /d/<key>. All API calls go to the server (which holds the secrets) under it.
const DISPLAY_PATH = /^\/d\/([A-Za-z0-9_-]{16,64})(?:\/|$)/;

export function getDisplayBase() {
  const match = window.location.pathname.match(DISPLAY_PATH);
  return match ? `/d/${match[1]}` : '';
}

export class ApiError extends Error {
  constructor(message, status, code, retryAfterSec) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

async function callApi(name, options = {}) {
  const res = await fetch(`${getDisplayBase()}/api/${name}`, { cache: 'no-store', credentials: 'same-origin', ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new ApiError(data.error || `HTTP ${res.status}`, res.status, data.code, data.retryAfterSec);
  return data;
}

export const fetchDisplaySession = () => callApi('session');

export const submitPin = pin => callApi('auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });

export async function fetchInstagramProfile() {
  const data = await callApi('followers');
  return { username: data.username, followers: Number(data.followers) || 0, profilePictureUrl: data.profilePictureUrl || null };
}

export const fetchGoogleReviews = () => callApi('google-reviews');

export const fetchRuntimeConfig = () => callApi('config');

export const createActivitySession = (activity, platform) => callApi('activity', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ activity, platform }),
});
