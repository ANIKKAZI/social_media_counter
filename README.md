# Viral Counters

Instagram follower counter and Google Reviews display, delivered as an installable web app (PWA) that works on iPhone, iPad, Android and desktop. One Node server hosts every business: each gets its own link and PIN, and its Instagram/Google credentials stay encrypted on the server.

## How it works

Each business gets an unguessable link plus a 4-digit PIN:

```
https://counters.viralcounters.com/d/k7Qx9...   -> Business A (its own tokens, settings, PIN)
https://counters.viralcounters.com/d/m2Vb4...   -> Business B
```

- Tokens and API keys live **encrypted in a SQLite database on the server** (`MASTER_KEY` encrypts them). Devices only hold a signed session cookie, never a secret.
- Opening a link asks for the PIN once per device. Wrong PINs are throttled (5 tries per device, then growing lockouts; 30 failures per hour per display).
- Each link has its own web manifest, so "Add to Home Screen" installs that business's display.
- The server only polls Instagram for businesses that currently have a display open, and shares one cached fetch between that business's screens.
- Instagram long-lived tokens are renewed automatically when they are within 10 days of expiring. `list` shows any renewal error so you can replace the token with `set-token`.

| Part | Where |
|---|---|
| React app (displays, PIN screen) | `src/` |
| Service worker, manifest, icons | `src/service-worker.js`, `public/` |
| Server (API, per-business manifest, SSE) | `server/server.js` |
| Database, encryption, PIN limiter | `server/db.js`, `server/vault.js`, `server/pinLimiter.js` |
| Admin CLI | `server/cli.js` |
| Deployment | `Dockerfile`, `docker-compose.yml`, `Caddyfile` |

## Setup guide

### A. Run it locally first

1. Install Node 22.13 or newer, then `npm install`.
2. In `.env`, add `MASTER_KEY=` followed by 32+ random characters:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
3. Create a test business. Put its values (see `customer.env.example`) in a file such as `tenants/test.env`:
   `npm run tenant -- create --name "Test" --env tenants/test.env`
   It prints the business link and a PIN. Note both.
4. Terminal 1: `npm run server`. Terminal 2: `npm start`.
5. Open `http://localhost:3000/d/<key from step 3>`, enter the PIN, and pick a display.
6. To test the installable version: `npm run build`, `npm run server`, then open `http://localhost:4000/d/<key>` (the service worker only runs in production builds).

### B. Deploy to the VPS (one time)

1. Get a VPS (Ubuntu) and install Docker.
2. In DNS for `viralcounters.com`, add an `A` record: `counters` -> the VPS IP. The main website can stay where it is.
3. Clone the repo onto the VPS and create the customer folder: `mkdir tenants`.
4. Create `server.env` (gitignored; see `.env.example`):
   ```
   MASTER_KEY=<64 random hex characters>
   BASE_URL=https://counters.viralcounters.com
   DOMAIN=counters.viralcounters.com
   ```
   **Back up `MASTER_KEY` somewhere safe and off the server.** Without it the stored tokens and PINs cannot be read.
5. Start it: `docker compose --env-file server.env up -d --build` (Caddy gets the HTTPS certificate automatically).
6. Check `https://counters.viralcounters.com/api/health` returns `"ok":true`.
7. Schedule a nightly backup (cron on the VPS) and copy the files off the server:
   `0 3 * * * cd /path/to/repo && docker compose exec -T app node server/cli.js backup`

### C. Onboard a new business (repeat for every tenant)

1. Collect the business's Instagram token, Google Places API key (Places API (New) enabled), Place ID and Google review link.
2. On the VPS, copy the template and fill it in:
   `cp customer.env.example tenants/joes-cafe.env`, then edit `tenants/joes-cafe.env`.
3. Create the business:
   `docker compose exec app node server/cli.js create --name "Joe's Cafe" --env /tenants/joes-cafe.env`
   It prints the business link and a random 4-digit PIN (add `--pin 1234` to choose one).
4. Send the link and PIN to the customer.
5. On the customer's tablet, open the link in Safari (iPad/iPhone) or Chrome (Android) and enter the PIN.
   - iPad/iPhone: Share -> **Add to Home Screen**.
   - Android/desktop Chrome: **Install app**.

   Then open it from the home-screen icon (enter the PIN once more if asked), and pick Instagram or Google reviews.
6. Confirm the numbers appear. If not, run `docker compose exec app node server/cli.js list` to see the token status.

### D. Day-to-day admin

Run each command as `docker compose exec app node server/cli.js <command>` (locally: `npm run tenant -- <command>`). `<id>` is the number shown by `list`.

| Task | Command |
|---|---|
| See all businesses, links, token expiry, errors | `list` |
| Token expired or changed | `set-token <id> <new-token>` |
| Customer settings changed | edit `tenants/<name>.env`, then `update <id> --env /tenants/<name>.env` |
| Change PIN (signs out every device) | `set-pin <id> [1234]` |
| Link leaked | `rotate-key <id>` (the old link stops working; reinstall from the new one) |
| Pause or resume a customer | `disable <id>` / `enable <id>` |
| Rename | `rename <id> "New name"` |
| Backup the database | `backup` |

Changes apply on the next request, so no restart is needed.

### E. Update the app

`git pull && docker compose --env-file server.env up -d --build`. Installed apps pick up the new version automatically, usually within an hour.

## Notes

- The service worker (`src/service-worker.js`) precaches only the app shell. `/api/*` is never cached. A new build is picked up automatically (checked hourly and on launch).
- The screen is kept awake with the Screen Wake Lock API (iOS 16.4+ home-screen apps).
- PWA icons are in `public/` (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`), generated from `branding/viral-counters-logo.png`.
- iOS has no true fullscreen for web apps; standalone mode hides Safari's UI. iOS home-screen apps keep their own cookies, so enter the PIN once inside the installed app.
- Anyone with a link and PIN can view that business's display. Use `rotate-key` / `set-pin` to revoke access.
- `tenants/` and `server.env` hold secrets and are gitignored. Never commit them or share them unencrypted.

## Development

```bash
npm start             # React dev server on :3000 (open /d/<key>)
npm run server        # backend on :4000 (needs Node 22.13+ and MASTER_KEY)
npm test              # frontend tests
npm run test:server   # server tests
```

In the browser the app talks to the Node backend through its `/d/<key>` link (`src/liveData.js`).
