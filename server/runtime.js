const { fetchInstagramProfile, refreshInstagramToken, fetchGooglePlace } = require('./upstream');

const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_WINDOW_MS = 10 * DAY_MS;

// Holds per-business live state (latest followers, Google cache, connected displays) and keeps it fresh.
// Instagram is only polled for businesses that have a display connected, so upstream calls scale with
// businesses, not with the number of screens.
function createRuntime({ tenants, vault, fetchImpl = fetch, pollIntervalMs = 30_000, googleCacheMs = 300_000, heartbeatMs = 15_000, log = console.log }) {
  const states = new Map();
  const timers = [];

  function stateFor(id) {
    let state = states.get(id);
    if (!state) {
      state = { latest: null, lastError: null, lastFetchAt: 0, inflight: null, clients: new Set(), google: null, googleFetchedAt: 0, googleInflight: null };
      states.set(id, state);
    }
    return state;
  }

  function broadcast(state, profile) {
    const message = `data: ${JSON.stringify(profile)}\n\n`;
    for (const client of state.clients) client.write(message);
  }

  function refreshFollowers(tenant) {
    const state = stateFor(tenant.id);
    if (state.inflight) return state.inflight;
    state.inflight = (async () => {
      try {
        const token = vault.decrypt(tenant.instagram_token_enc);
        if (!token) throw new Error('Instagram is not configured for this display.');
        state.latest = await fetchInstagramProfile(token, fetchImpl);
        state.lastError = null;
        broadcast(state, state.latest);
        log(`[Meta] ${tenant.name}: ${state.latest.followers}`);
      } catch (error) {
        state.lastError = error;
        log(`[Meta] ${tenant.name}: ${error.message}`);
      } finally {
        state.lastFetchAt = Date.now();
        state.inflight = null;
      }
      return state.latest;
    })();
    return state.inflight;
  }

  async function getFollowers(tenant) {
    const state = stateFor(tenant.id);
    if (Date.now() - state.lastFetchAt >= pollIntervalMs) await refreshFollowers(tenant);
    return { profile: state.latest, error: state.lastError };
  }

  function addClient(tenant, response) {
    const state = stateFor(tenant.id);
    state.clients.add(response);
    if (state.latest) response.write(`data: ${JSON.stringify(state.latest)}\n\n`);
    if (Date.now() - state.lastFetchAt >= pollIntervalMs) refreshFollowers(tenant);
    response.on('close', () => state.clients.delete(response));
  }

  async function getGoogleReviews(tenant) {
    const apiKey = vault.decrypt(tenant.google_api_key_enc);
    if (!apiKey || !tenant.google_place_id) throw new Error('Google reviews are not configured for this display.');
    const state = stateFor(tenant.id);
    // Small grace so a client polling on the same period isn't served the previous cache hit.
    const grace = Math.min(5_000, googleCacheMs / 10);
    if (state.google && Date.now() - state.googleFetchedAt < googleCacheMs - grace) return state.google;
    if (!state.googleInflight) {
      state.googleInflight = fetchGooglePlace(apiKey, tenant.google_place_id, fetchImpl)
        .then(data => { state.google = data; state.googleFetchedAt = Date.now(); log(`[Google] ${tenant.name}: ${data.rating} stars, ${data.reviewCount} reviews`); return data; })
        .finally(() => { state.googleInflight = null; });
    }
    return state.googleInflight;
  }

  function tick() {
    for (const [id, state] of states) {
      if (!state.clients.size) continue;
      const tenant = tenants.getById(id);
      if (!tenant || tenant.status !== 'active') {
        for (const client of state.clients) client.end();
        state.clients.clear();
        continue;
      }
      if (Date.now() - state.lastFetchAt >= pollIntervalMs) refreshFollowers(tenant);
    }
  }

  // Renews Instagram tokens that expire within 10 days (or whose expiry is unknown) and re-encrypts them in place.
  async function refreshExpiringTokens() {
    for (const tenant of tenants.list()) {
      if (tenant.status !== 'active' || !tenant.instagram_token_enc) continue;
      if (tenant.instagram_token_expires_at && tenant.instagram_token_expires_at - Date.now() > REFRESH_WINDOW_MS) continue;
      try {
        const renewed = await refreshInstagramToken(vault.decrypt(tenant.instagram_token_enc), fetchImpl);
        const current = tenants.getById(tenant.id);
        // Skip if the token was replaced by an operator while the request was in flight.
        if (current.instagram_token_enc !== tenant.instagram_token_enc) continue;
        tenants.update(tenant.id, {
          instagram_token_enc: vault.encrypt(renewed.accessToken),
          instagram_token_expires_at: Date.now() + renewed.expiresInSec * 1000,
          instagram_last_error: null,
        });
        log(`[Token] Renewed Instagram token for ${tenant.name}`);
      } catch (error) {
        tenants.update(tenant.id, { instagram_last_error: `${new Date().toISOString()} ${error.message}` });
        log(`[Token] Renewal failed for ${tenant.name}: ${error.message}`);
      }
    }
  }

  function start() {
    const every = (fn, ms) => { const timer = setInterval(fn, ms); timer.unref(); timers.push(timer); };
    every(tick, Math.min(5_000, pollIntervalMs));
    every(() => { for (const state of states.values()) for (const client of state.clients) client.write(': heartbeat\n\n'); }, heartbeatMs);
    every(() => refreshExpiringTokens().catch(error => log(`[Token] ${error.message}`)), 6 * 60 * 60 * 1000);
    const initial = setTimeout(() => refreshExpiringTokens().catch(error => log(`[Token] ${error.message}`)), 60_000);
    initial.unref();
    timers.push(initial);
  }

  function stop() {
    for (const timer of timers) { clearInterval(timer); clearTimeout(timer); }
    for (const state of states.values()) for (const client of state.clients) client.end();
  }

  return { getFollowers, addClient, getGoogleReviews, refreshExpiringTokens, tick, start, stop };
}

module.exports = { createRuntime };
