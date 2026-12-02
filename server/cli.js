#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { loadEnv } = require('./env');
const { createVault, generateKey, generatePin } = require('./vault');
const { openDb, createTenantStore } = require('./db');
const { settingsFromEnv, secretFromEnv } = require('./settings');

const rootDir = path.join(__dirname, '..');
const HELP = `Viral Counters admin

Usage: node server/cli.js <command> [options]

  create --name "Business" [--env file.env] [--pin 1234]   Onboard a business (random key; random PIN if omitted)
  list                                                      Show all businesses, their URLs and token status
  update <id|key> --env file.env                            Re-apply a customer env file (tokens, Place ID, settings)
  set-token <id|key> <token> [--expires-days 60]            Replace the Instagram token
  set-pin <id|key> [pin]                                    Change the PIN (random if omitted); signs out all devices
  rotate-key <id|key>                                       Issue a new URL key; the old link stops working
  rename <id|key> "New name"
  disable <id|key> | enable <id|key>
  backup [dir]                                              Write a consistent database copy (keeps the last 14)

An env file may contain META_ACCESS_TOKEN, GOOGLE_PLACES_API_KEY, GOOGLE_PLACE_ID, GOOGLE_REVIEW_URL and SPIN_* settings.`;

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) { flags[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; } else positional.push(argv[i]);
  }
  return { positional, flags };
}

function fail(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}

function main() {
  const env = { ...loadEnv(process.env.SOCIAL_COUNTER_ENV_PATH || path.join(rootDir, '.env')), ...process.env };
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === 'help' || command === '--help') return console.log(HELP);

  let vault;
  try { vault = createVault(env.MASTER_KEY); } catch (error) { return fail(error.message); }
  const dataDir = env.DATA_DIR || path.join(rootDir, 'data');
  const db = openDb(dataDir);
  const tenants = createTenantStore(db);
  const baseUrl = String(env.BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
  const { positional, flags } = parseArgs(rest);

  const need = () => tenants.find(positional[0]) || fail(`No business found for "${positional[0] || ''}". Run "list" to see ids and keys.`);
  const checkPin = pin => (/^\d{4}$/.test(pin) ? pin : fail('PIN must be exactly 4 digits.'));
  const readEnvFile = file => (fs.existsSync(file) ? loadEnv(file) : fail(`Env file not found: ${file}`));
  const secretFields = envValues => {
    const fields = {};
    const token = secretFromEnv(envValues.META_ACCESS_TOKEN);
    const googleKey = secretFromEnv(envValues.GOOGLE_PLACES_API_KEY);
    const placeId = secretFromEnv(envValues.GOOGLE_PLACE_ID);
    if (token) Object.assign(fields, { instagram_token_enc: vault.encrypt(token), instagram_token_expires_at: null, instagram_last_error: null });
    if (googleKey) fields.google_api_key_enc = vault.encrypt(googleKey);
    if (placeId) fields.google_place_id = placeId;
    return fields;
  };
  const show = tenant => console.log(`  URL: ${baseUrl}/d/${tenant.display_key}`);

  switch (command) {
    case 'create': {
      if (!flags.name || flags.name === true) return fail('--name is required.');
      const pin = flags.pin ? checkPin(String(flags.pin)) : generatePin();
      const envValues = flags.env ? readEnvFile(flags.env) : {};
      const tenant = tenants.create({
        display_key: generateKey(),
        name: String(flags.name),
        pin_hash: vault.hashPin(pin),
        settings_json: JSON.stringify(settingsFromEnv(envValues)),
        ...secretFields(envValues),
      });
      console.log(`Created "${tenant.name}" (id ${tenant.id})`);
      show(tenant);
      console.log(`  PIN: ${pin}   (not stored in readable form - note it now)`);
      if (!tenant.instagram_token_enc) console.log('  Note: no Instagram token yet. Use set-token or update --env.');
      break;
    }
    case 'list': {
      const rows = tenants.list();
      if (!rows.length) return console.log('No businesses yet. Add one with: create --name "Business" --env customer.env');
      for (const t of rows) {
        const expires = t.instagram_token_expires_at ? new Date(t.instagram_token_expires_at).toISOString().slice(0, 10) : 'unknown';
        console.log(`#${t.id} ${t.name} [${t.status}]`);
        show(t);
        console.log(`  Instagram: ${t.instagram_token_enc ? `token expires ${expires}` : 'not set'} | Google: ${t.google_api_key_enc && t.google_place_id ? 'set' : 'not set'}`);
        if (t.instagram_last_error) console.log(`  Last token error: ${t.instagram_last_error}`);
      }
      break;
    }
    case 'update': {
      const tenant = need();
      if (!flags.env || flags.env === true) return fail('--env <file> is required.');
      const envValues = readEnvFile(flags.env);
      tenants.update(tenant.id, { settings_json: JSON.stringify(settingsFromEnv(envValues)), ...secretFields(envValues) });
      console.log(`Updated "${tenant.name}". Running servers pick this up on the next request.`);
      break;
    }
    case 'set-token': {
      const tenant = need();
      const token = positional[1];
      if (!token) return fail('Provide the new token.');
      const days = flags['expires-days'] ? Number(flags['expires-days']) : null;
      tenants.update(tenant.id, { instagram_token_enc: vault.encrypt(token), instagram_token_expires_at: days ? Date.now() + days * 86_400_000 : null, instagram_last_error: null });
      console.log(`Instagram token replaced for "${tenant.name}".`);
      break;
    }
    case 'set-pin': {
      const tenant = need();
      const pin = positional[1] ? checkPin(positional[1]) : generatePin();
      tenants.update(tenant.id, { pin_hash: vault.hashPin(pin), session_version: tenant.session_version + 1 });
      console.log(`PIN for "${tenant.name}" is now ${pin}. All signed-in devices must enter it again.`);
      break;
    }
    case 'rotate-key': {
      const tenant = need();
      const updated = tenants.update(tenant.id, { display_key: generateKey(), session_version: tenant.session_version + 1 });
      console.log(`New link for "${tenant.name}" (the old one no longer works; devices must re-install):`);
      show(updated);
      break;
    }
    case 'rename': {
      const tenant = need();
      if (!positional[1]) return fail('Provide the new name.');
      tenants.update(tenant.id, { name: positional[1] });
      console.log(`Renamed to "${positional[1]}".`);
      break;
    }
    case 'disable':
    case 'enable': {
      const tenant = need();
      tenants.update(tenant.id, { status: command === 'enable' ? 'active' : 'disabled' });
      console.log(`"${tenant.name}" is now ${command === 'enable' ? 'active' : 'disabled'}.`);
      break;
    }
    case 'backup': {
      const dir = positional[0] || path.join(dataDir, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
      const file = path.join(dir, `counters-${stamp}.db`);
      db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
      const old = fs.readdirSync(dir).filter(f => /^counters-\d+\.db$/.test(f)).sort().slice(0, -14);
      for (const f of old) fs.unlinkSync(path.join(dir, f));
      console.log(`Backup written to ${file}${old.length ? ` (removed ${old.length} old)` : ''}`);
      break;
    }
    default:
      return fail(`Unknown command "${command}". Run with "help".`);
  }
  return undefined;
}

main();
