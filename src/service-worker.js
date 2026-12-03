/* eslint-disable no-restricted-globals */
import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, matchPrecache } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';

clientsClaim();

// App shell and static assets only. /api/* is never cached so counters stay live.
precacheAndRoute(self.__WB_MANIFEST);

// Page loads go to the network first: the server fills in each business's manifest and install name.
// If the server is unreachable, fall back to the cached shell (it then shows its own offline message).
registerRoute(
  ({ request, url }) => request.mode === 'navigate' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/activity/'),
  async ({ request }) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      return await fetch(request.url, { signal: controller.signal });
    } catch (_) {
      return (await matchPrecache(`${process.env.PUBLIC_URL}/index.html`)) || Response.error();
    } finally {
      clearTimeout(timeout);
    }
  }
);

// The new worker waits until the page asks it to take over (see serviceWorkerRegistration.js).
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
