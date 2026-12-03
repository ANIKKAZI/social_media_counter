const { randomBytes } = require('crypto');
const { buildPublicConfig } = require('./settings');

const SESSION_TTL_MS = 90_000;

class ActivityError extends Error {}

function campaignAvailable(config) {
  const now = Date.now();
  const start = config.spinCampaignStart ? Date.parse(config.spinCampaignStart) : null;
  const end = config.spinCampaignEnd ? Date.parse(config.spinCampaignEnd) : null;
  return config.spinCampaignEnabled !== false &&
    (start === null || (Number.isFinite(start) && now >= start)) &&
    (end === null || (Number.isFinite(end) && now <= end)) &&
    config.spinRewards.some(reward => reward.active && reward.label.trim());
}

function createActivities({ tenants, runtime }) {
  const sessions = new Map();

  function remove(token) {
    const session = sessions.get(token);
    if (!session) return;
    sessions.delete(token);
    clearTimeout(session.timer);
    if (session.response) session.response.end();
  }

  async function create(tenant, activity, platform) {
    if (!['spin', 'puzzle'].includes(activity) || !['instagram', 'google'].includes(platform)) {
      throw new ActivityError('Invalid activity or platform.');
    }
    const config = buildPublicConfig(tenant.settings_json);
    if (activity === 'spin' && !campaignAvailable(config)) throw new ActivityError('The spin campaign is unavailable.');

    let destination;
    if (platform === 'instagram') {
      const { profile, error } = await runtime.getFollowers(tenant);
      if (!profile || !/^[a-zA-Z0-9._]{1,30}$/.test(profile.username)) {
        throw new ActivityError(error?.message || 'Instagram profile is unavailable.');
      }
      destination = `https://www.instagram.com/${profile.username}/`;
    } else {
      let url;
      try { url = new URL(config.googleReviewUrl); } catch (_) { throw new ActivityError('Invalid Google review URL.'); }
      if (url.protocol !== 'https:' || url.username || url.password) throw new ActivityError('Invalid Google review URL.');
      destination = url.href;
    }

    const token = randomBytes(32).toString('base64url');
    const session = { tenantId: tenant.id, version: tenant.session_version, activity, destination, response: null, expiresAt: Date.now() + SESSION_TTL_MS };
    session.timer = setTimeout(() => remove(token), SESSION_TTL_MS);
    session.timer.unref();
    sessions.set(token, session);
    return token;
  }

  function connect(token, tenant, response) {
    const session = sessions.get(token);
    if (!session || session.tenantId !== tenant.id || session.version !== tenant.session_version ||
        session.expiresAt <= Date.now() || session.response) return false;
    session.response = response;
    response.on('close', () => remove(token));
    return true;
  }

  function scan(token) {
    const session = sessions.get(token);
    if (!session || !session.response || session.response.destroyed || session.response.writableEnded || session.expiresAt <= Date.now()) return null;
    const tenant = tenants.getById(session.tenantId);
    if (!tenant || tenant.status !== 'active' || tenant.session_version !== session.version ||
        (session.activity === 'spin' && !campaignAvailable(buildPublicConfig(tenant.settings_json)))) {
      remove(token);
      return null;
    }
    session.response.write(`data: ${JSON.stringify({ activity: session.activity })}\n\n`);
    const destination = session.destination;
    remove(token);
    return destination;
  }

  function stop() {
    for (const token of sessions.keys()) remove(token);
  }

  return { create, connect, scan, stop };
}

module.exports = { ActivityError, createActivities };
