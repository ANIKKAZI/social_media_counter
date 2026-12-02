const MAX_ATTEMPTS = 5;
const BASE_LOCK_MS = 15 * 60 * 1000;
const MAX_LOCK_MS = 24 * 60 * 60 * 1000;
const TENANT_WINDOW_MS = 60 * 60 * 1000;
const TENANT_MAX_FAILURES = 30;

// A 4-digit PIN is only safe with throttling: per-IP lockouts that grow, plus a cap on total failures per display.
function createPinLimiter(now = Date.now) {
  const byIp = new Map();
  const byTenant = new Map();

  function recentFailures(tenantId) {
    const cutoff = now() - TENANT_WINDOW_MS;
    const recent = (byTenant.get(tenantId) || []).filter(at => at > cutoff);
    if (recent.length) byTenant.set(tenantId, recent); else byTenant.delete(tenantId);
    return recent;
  }

  function check(tenantId, ip) {
    const entry = byIp.get(`${tenantId}|${ip}`);
    if (entry && entry.lockedUntil > now()) return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now()) / 1000) };
    const recent = recentFailures(tenantId);
    if (recent.length >= TENANT_MAX_FAILURES) return { allowed: false, retryAfterSec: Math.ceil((recent[0] + TENANT_WINDOW_MS - now()) / 1000) };
    return { allowed: true, retryAfterSec: 0 };
  }

  function fail(tenantId, ip) {
    const key = `${tenantId}|${ip}`;
    const entry = byIp.get(key) || { count: 0, level: 0, lockedUntil: 0 };
    entry.count += 1;
    if (entry.count >= MAX_ATTEMPTS) {
      entry.level += 1;
      entry.count = 0;
      entry.lockedUntil = now() + Math.min(MAX_LOCK_MS, BASE_LOCK_MS * 2 ** (entry.level - 1));
    }
    byIp.set(key, entry);
    byTenant.set(tenantId, [...recentFailures(tenantId), now()]);
  }

  function succeed(tenantId, ip) {
    byIp.delete(`${tenantId}|${ip}`);
  }

  return { check, fail, succeed };
}

module.exports = { createPinLimiter };
