const { isTruthy } = require('./env');

const PLACEHOLDER = /^your_.*_here$/i;

const DEFAULT_REWARDS = [
  ['10% OFF', 'Enjoy 10% off your next visit', '#0879f9'],
  ['15% OFF', 'Enjoy 15% off your next visit', '#00a9a8'],
  ['20% OFF', 'Enjoy 20% off your next visit', '#0862e9'],
  ['FREE GIFT', 'A little gift from us', '#8100e8'],
  ['FREE ADD-ON', 'Choose a complimentary add-on', '#7900eb'],
  ['BUY 1 GET 1', 'Buy one, get one on your next visit', '#e40083'],
  ['BONUS POINTS', 'Bonus points added to your rewards', '#00a9a8'],
  ['TRY AGAIN', 'Thanks for playing—come back soon', '#dc0076'],
];

const DEFAULT_SETTINGS = {
  googleReviewUrl: 'https://g.page/r/google-review',
  googleFallbackCount: 0,
  googleFallbackRating: 0,
  spinCallToAction: 'Follow us or share a review to play',
  spinRedemptionInstructions: 'Show this screen to a team member to redeem. Valid for 30 days.',
  spinCampaignEnabled: true,
  spinCampaignStart: '',
  spinCampaignEnd: '',
  spinLimitPerCustomer: 1,
  spinRewards: DEFAULT_REWARDS.map(([label, description, color]) => ({ label, description, color, active: true })),
};

// Reads a customer's env file into the public display settings stored with the tenant.
function settingsFromEnv(env) {
  return {
    googleReviewUrl: env.GOOGLE_REVIEW_URL || DEFAULT_SETTINGS.googleReviewUrl,
    googleFallbackCount: Number(env.GOOGLE_REVIEW_COUNT || 0),
    googleFallbackRating: Number(env.GOOGLE_RATING || 0),
    spinCallToAction: env.SPIN_CALL_TO_ACTION || DEFAULT_SETTINGS.spinCallToAction,
    spinRedemptionInstructions: env.SPIN_REDEMPTION_INSTRUCTIONS || DEFAULT_SETTINGS.spinRedemptionInstructions,
    spinCampaignEnabled: isTruthy(env.SPIN_CAMPAIGN_ENABLED, true),
    spinCampaignStart: env.SPIN_CAMPAIGN_START || '',
    spinCampaignEnd: env.SPIN_CAMPAIGN_END || '',
    spinLimitPerCustomer: Math.max(1, Number(env.SPIN_LIMIT_PER_CUSTOMER || 1)),
    spinRewards: DEFAULT_REWARDS.map(([label, description, color], index) => {
      const n = index + 1;
      return {
        label: env[`SPIN_REWARD_${n}_LABEL`] || label,
        description: env[`SPIN_REWARD_${n}_DESCRIPTION`] || description,
        color: env[`SPIN_REWARD_${n}_COLOR`] || color,
        active: isTruthy(env[`SPIN_REWARD_${n}_ACTIVE`], true),
      };
    }),
  };
}

// Env values that are blank or still the .env.example placeholder count as "not provided".
function secretFromEnv(value) {
  return value && !PLACEHOLDER.test(value) ? value : null;
}

function buildPublicConfig(settingsJson, fallbackPollIntervalMs) {
  let stored = {};
  try { stored = JSON.parse(settingsJson || '{}'); } catch (_) { /* Fall back to defaults. */ }
  return { ...DEFAULT_SETTINGS, ...stored, fallbackPollIntervalMs };
}

module.exports = { settingsFromEnv, secretFromEnv, buildPublicConfig };
