# Viral Counters

Viral Counters is an installable web app (PWA) for Instagram follower and Google Reviews displays. A single Node server hosts multiple businesses. Each business has its own display link and four-digit PIN; API credentials are stored encrypted in SQLite on the server.

## Where to start

- **Already running on the VPS?** See [Start, stop and check the VPS](#start-stop-and-check-the-vps).
- **Changed a customer's token?** See [Update a tenant from its file](#update-a-tenant-from-its-file).
- **Want to run it on your computer?** See [Run locally](#run-locally-windows).
- **Setting up a new VPS or moving servers?** See [VPS setup](#vps-setup) and [Move to a new VPS](#move-to-a-new-vps).
- **Deploying code changes?** See [Updating the application](#updating-the-application).

**You do not need to log in or restart Docker every day.** Leave the services running when customers need their displays. They continue running after you exit SSH. Check backups and token errors periodically, and act when a token, customer or deployment needs attention.

## How it works

1. An administrator creates a business using the tenant CLI. The CLI prints its unique link and PIN.
2. The customer opens the link, enters the PIN and selects a display. The browser stores a signed, HTTP-only cookie so the PIN is not needed on every visit.
3. The app requests the business's data from the server. The server calls Instagram and Google with that business's credentials; the browser does not receive those credentials.
4. The server caches data and streams follower updates to connected displays. It periodically attempts to renew eligible Instagram tokens; check the tenant list for errors.

The React app is in `src/`, the server and CLI are in `server/`, and Docker Compose and Caddy provide deployment and HTTPS. The SQLite database is in the persistent `counters-data` Docker volume.

### Promotional activities

Follower and review counts remain independent of promotions: count changes never start an activity. On the Spin to Win, Toronto Puzzle and Christmas Wonderland designs, each screen displays a single-use QR code for its own active session. Scanning it sends the phone straight to the configured Instagram profile or Google review page and tells that screen to start its activity. Sessions are held in server memory and are lost on restart; displays reconnect and show a new QR automatically.

How a scan plays out on the display:

- **Delay:** the activity starts about 10 seconds after the scan (`SCAN_DELAY_MS` in `src/hooks/useScanQueue.js`), so the customer can reach the social page and look back at the display. The server cannot tell when the phone actually arrives, so this is a fixed delay.
- **Result time:** the wheel result stays up for 20 seconds (`RESULT_MS` in `src/designs/DesignSpinToWin.jsx`); the puzzle stays complete for 10 seconds.
- **Christmas rewards:** the Christmas display shows the first active configured spin reward other than "TRY AGAIN" while the spin campaign is active, or a holiday greeting if none is available. The reveal stays up for 12 seconds.
- **Queue:** the QR stays visible during an activity. Up to three scans made meanwhile wait and play one after another; further scans still reach the social page but do not play.
- **Rotation:** a new QR replaces the old one every 60 seconds, and the old one keeps working for another 30 seconds. After a scan the next QR appears immediately.
- **Late or repeated scans:** a QR that was already used, has expired, or whose display disconnected still sends the phone to the social page, but does not trigger an activity. Only a code the server has never seen (for example after a restart) shows an "no longer active" page.

The Toronto Puzzle currently plays a completion animation on scan; it is not an interactive puzzle. Auto-rotation pauses while an activity is waiting or showing.

Each display remembers its platform choice, selected design and auto-rotate settings in the browser's local storage, per display link, so a restarted tablet only needs the tap on the start screen (browsers require a tap for fullscreen). "Back to Platforms" clears the saved platform so the choice is shown again.

The phone or scanner app, not this app, decides whether opening Instagram shows a confirmation prompt or opens the app directly. The QR points to this server first so the scan can be tied to the display; that cannot be bypassed while keeping the display-specific trigger.

Scanning does **not** verify a follow or review, and a copied QR can be used remotely until it expires. Link preview or security scanners that open the QR URL can also consume it and start the activity. Do not describe the activity as a verified follow or as proof of in-store presence. Wheel rewards are shown briefly on the display for staff to handle; there is no app-based redemption, durable reward record, or reliable per-customer spin limit. `SPIN_LIMIT_PER_CUSTOMER` is not enforced. Use staff supervision if these limitations matter.

## Run locally (Windows)

You need [Node.js](https://nodejs.org/) 22.13 or newer and npm. Docker is not required. Open PowerShell in the project folder:

```powershell
cd C:\Projects\SocialMediaCounter
node --version
npm --version
npm ci
```

### 1. Configure the local server

If you do not already have a local `.env`, create one from the example. Do **not** overwrite an existing `.env`:

```powershell
Copy-Item .env.example .env
notepad .env
```

For a **new** local `.env`, generate a key in PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

In `.env`, paste the generated value after `MASTER_KEY=` (or keep the existing key), change `BASE_URL` to `http://localhost:3000`, and **remove the `PORT=4000` line**. Save the file. The Node server defaults to port 4000, while React defaults to port 3000; leaving `PORT=4000` in `.env` would make both try to use the same port. Leave `DATA_DIR` and `TRUST_PROXY` commented out for local development.

Keep the same local `MASTER_KEY` when restarting: changing it makes existing local credentials and PINs unusable. Do not copy the VPS key or database into local development. The local `.env` and `data/` directory are ignored by Git.

### 2. Create a local test tenant

Create the ignored tenant directory:

```powershell
New-Item -ItemType Directory -Force tenants
```

If you already have `test.env` in the project root, move it into this directory so it is not accidentally committed. Do this only if `tenants\test.env` does not already exist:

```powershell
Move-Item .\test.env .\tenants\test.env
```

Otherwise, create the file from the template:

```powershell
Copy-Item customer.env.example tenants\test.env
notepad tenants\test.env
```

Fill in the Instagram token, Google Places API key, Place ID and review URL. Real data requires valid provider credentials. Keep this file private; it contains plaintext credentials.

Create the tenant once:

```powershell
npm run tenant -- create --name "Local Test" --env tenants\test.env
```

Save the printed local link and four-digit PIN. To find the link again later, run `npm run tenant -- list`; the PIN cannot be retrieved, but `npm run tenant -- set-pin 1` generates a new one for tenant ID 1 (replace it with the correct ID). Do not create another tenant on every restart.

### 3. Start the server and frontend

In the first PowerShell terminal, from the project folder:

```powershell
npm run server
```

Leave it running. Open a second PowerShell terminal in the same folder and run:

```powershell
npm start
```

Open the tenant link printed earlier, such as `http://localhost:3000/d/<key>`, in the browser on this computer and enter the PIN. Replace `<key>` with the actual key, without angle brackets. The root page alone is not a tenant display. The React development server proxies API requests to the Node server on port 4000.

To stop, press Ctrl+C in each terminal. Next time, start the two processes again and use the same link and PIN.

For a production-style local build, stop the development processes, run `npm run build`, then `npm run server` and open the same tenant path at `http://localhost:4000/d/<key>`. The service worker is enabled in the production build, not the development server. `localhost` on an iPhone refers to the phone itself, not your computer; use the HTTPS deployment to test iOS installation.

If startup fails, check the terminal output, the Node version, `.env`'s `MASTER_KEY`, and whether ports 3000 and 4000 are already in use. For invalid or missing data, check the tenant credentials and server logs. Local tenants and settings are separate from the VPS.

Run tests with `npm test -- --watchAll=false` and `npm run test:server`.

## VPS setup

These instructions use an Ubuntu 24.04 VPS, Docker with the Compose plugin, and the domain `viralcounters.tech`. Except for the initial root setup, server commands below assume an SSH session as the `deploy` user. Run commands one at a time and stop if any command fails.

1. Set the domain's **root A record** (`@`) to the VPS IPv4 address. This routes `viralcounters.tech` to the VPS; it replaces any existing website served from that address. Check existing A and AAAA records and avoid changing them until you are ready to move the site.
2. Create a deployment user if needed. From a root SSH session on a new VPS:

   ```bash
   adduser deploy
   usermod -aG sudo deploy
   ```

   Install an SSH public key for `deploy`, then test `ssh deploy@<vps-ip>` in a **second** terminal before closing the root session or disabling root/password login. Keep provider console access available for recovery.

   Install Docker Engine and its Compose plugin using [Docker's Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/). As root or with `sudo`, run `usermod -aG docker deploy`, then sign out and reconnect so the group change takes effect. Verify with `docker compose version` and `docker ps`. Docker group membership provides root-equivalent access.

   Allow SSH, HTTP (80) and HTTPS (443) in both the VPS provider's firewall and the OS firewall; do not enable a firewall before allowing your SSH connection.
3. Clone the project and select the PWA branch:

   ```bash
   git clone --branch pogressive_web_app https://github.com/ANIKKAZI/social_media_counter.git
   cd ~/social_media_counter
   mkdir -p tenants
   chmod 700 tenants
   ```

4. Create `server.env` with restricted permissions:

   ```bash
   umask 077
   printf 'MASTER_KEY=%s\nBASE_URL=https://viralcounters.tech\nDOMAIN=viralcounters.tech\n' "$(openssl rand -hex 32)" > server.env
   chmod 600 server.env
   ```

   Run this **only for a new installation**; it overwrites `server.env`. Do not overwrite an existing `server.env` or generate a new key when restoring an existing database. Store a secure off-server copy of `MASTER_KEY`: losing it makes stored credentials unreadable and invalidates PIN verification and sessions. `server.env`, tenant files, links and backups are sensitive; do not commit them or paste them into chat.

   For Docker, omit `DATA_DIR` and `TRUST_PROXY` from `server.env`, or set them to `/data` and `1` respectively. The image provides these values. Local-development values such as `DATA_DIR=./data` and `TRUST_PROXY=0` override them and break persistence or proxy handling.

5. Start and check the services:

   ```bash
   docker compose --env-file server.env up -d --build
   docker compose --env-file server.env ps
   curl https://viralcounters.tech/api/health
   ```

   Caddy obtains a certificate after DNS resolves to the VPS and ports 80 and 443 are reachable. The health endpoint should return `"ok":true`; it does not verify customer API credentials. If HTTPS fails, check DNS, the firewalls and Caddy logs.

## Onboard a new business

Repeat these steps for each tenant. Collect the business's Instagram token, Google Places API key, Place ID and Google review URL. Enable Places API (New) for the Google key.

```bash
cd ~/social_media_counter
cp customer.env.example tenants/joes-cafe.env
chmod 600 tenants/joes-cafe.env
nano tenants/joes-cafe.env
```

Replace the placeholder values and save with Ctrl+O, Enter, then Ctrl+X. Optional `SPIN_*` settings are documented in the template. Create the tenant:

```bash
docker compose --env-file server.env exec app node server/cli.js create \
  --name "Joe's Cafe" --env /tenants/joes-cafe.env
```

Save the printed link and PIN and send them to the customer securely. The PIN is not recoverable from the database; use `set-pin` to issue another. On an iPhone or iPad, open the link in Safari, use Share > Add to Home Screen, then open the installed app and enter the PIN if asked again. Verify both displays with real customer data.

The customer file is an import input, not a live configuration file. Changes to it require the CLI `update` command. It contains plaintext secrets, so restrict its permissions and delete it when no longer needed according to your retention policy.

## Start, stop and check the VPS

These are **on-demand** instructions, not a daily checklist. Connect only when you need to make a change, check a problem, or stop or start the displays:

```bash
ssh deploy@2.25.136.121
cd ~/social_media_counter
```

Run the following Docker commands on the VPS, in that folder. Always include `--env-file server.env`.

### What runs and when are APIs called?

There are two services:

| Service | Purpose |
| --- | --- |
| `app` | Runs the server, serves tenant data, and makes Meta and Google API calls. |
| `caddy` | Provides HTTPS and forwards requests to `app`; it does not make the customer Meta or Google data calls. |

While `app` is running, Instagram follower data is polled for connected displays, and Google data is fetched when requested and cached. Meta token renewal is also attempted periodically for eligible active tenants, even without an open display. Closing a browser or stopping only `caddy` therefore does **not** guarantee that Meta calls stop.

### Stop everything when displays are not needed

```bash
docker compose --env-file server.env stop
docker compose --env-file server.env ps --all
```

Check that **both** `app` and `caddy` are stopped (their state is `exited`). Once `app` has stopped, this deployment cannot make further Meta or Google calls. Any request already in progress may have reached the provider before shutdown; other deployments or applications using the same credentials are unaffected. Customer displays and HTTPS will be unavailable until you start them again. Data, tenant links and PINs remain in the Docker volume.

You can stop only `app` with `docker compose --env-file server.env stop app` to stop this app's API activity, but `caddy` would remain up and displays would fail. Stopping both is simpler.

If you prefer to remove the stopped containers and their Compose network instead, `docker compose --env-file server.env down` does that without deleting named volumes by default. It is not necessary for an ordinary pause. **Never add `-v`** unless you deliberately want to delete the database and Caddy volumes.

### Start the displays again

```bash
docker compose --env-file server.env up -d
docker compose --env-file server.env ps
```

Check that both services are running, then open a customer's display link. API calls resume as needed, including background token renewal. A token can expire while the app is stopped; if the display fails, check the token status and logs.

Services running with `restart: unless-stopped` normally return after a VPS reboot. If you deliberately stop them, start them again with `up -d` when needed. A long shutdown can also prevent scheduled in-app backups and token renewals.

### Check a problem or leave SSH

```bash
docker compose --env-file server.env ps --all
docker compose --env-file server.env logs -f
```

Press Ctrl+C to stop viewing logs; this does **not** stop the services. Run `exit` to leave SSH; this also does **not** stop the services.

If Docker reports permission denied, check `groups` for `docker`. Group changes require signing out and back in. If Compose cannot find its configuration, check that you are in `~/social_media_counter` and on the correct branch.

## Manage tenants

### List all existing tenants and their keys

Display all tenants with their IDs, names, links, and token status.

**On VPS:**
```bash
docker compose --env-file server.env exec app node server/cli.js list
```

**Locally:**
```powershell
npm run tenant -- list
```

The output shows tenant IDs, display links, and whether Instagram/Google credentials are configured. Example:
```
#1 Joe's Cafe [active]
  URL: http://localhost:4000/d/YOUR_DISPLAY_KEY_HERE
  Instagram: token expires 2024-12-31 | Google: set
#2 Local Test [active]
  URL: http://localhost:4000/d/ANOTHER_KEY_HERE
  Instagram: not set | Google: not set
```

The output contains sensitive display links. In the following commands replace `1` with the correct tenant ID.

### CLI commands reference

| Command | Purpose |
| --- | --- |
| `create --name "Business" [--env file.env] [--pin 1234]` | Create a new tenant (generates random key; random PIN if omitted) |
| `list` | Show all businesses, their URLs and token status |
| `update <id\|key> --env file.env` | Re-apply a customer env file (tokens, Place ID, settings) |
| `set-token <id\|key> <token> [--expires-days 60]` | Replace the Instagram token |
| `set-pin <id\|key> [pin]` | Change the PIN (random if omitted); signs out all devices |
| `rotate-key <id\|key>` | Issue a new URL key; the old link stops working |
| `rename <id\|key> "New name"` | Rename a tenant |
| `disable <id\|key>` \| `enable <id\|key>` | Disable or enable a tenant |
| `backup [dir]` | Write a consistent database copy (keeps the last 14) |

**Usage on VPS:**
```bash
docker compose --env-file server.env exec app node server/cli.js <command>
```

**Usage locally:**
```powershell
npm run tenant -- <command>
```

### Update a tenant from its file

Use this when you have edited a tenant file and want to apply its changes. Editing the file alone does not update the database. For example, on the VPS:

```bash
cd ~/social_media_counter
docker compose --env-file server.env exec app node server/cli.js list
docker compose --env-file server.env exec app node server/cli.js update 1 --env /tenants/art-speaks.env
```

Replace `1` with the Art Speaks ID from `list`. The `app` service must be running for `exec`. Editing the file on your computer does not change the VPS copy; update the VPS file separately before running the VPS command.

For local development, use the local ID and file instead:

```powershell
cd C:\Projects\SocialMediaCounter
npm run tenant -- list
npm run tenant -- update 1 --env tenants\art-speaks.env
```

**Before applying:** `update` reapplies all settings; omitted settings revert to defaults, and nonempty credentials replace the current credentials. An old file can overwrite an automatically refreshed Instagram token. Check its contents first, or remove its token line to keep the current database token. To change only the Instagram token, use `set-token` below.

After updating, open the tenant display and check the data. A cached result may remain until the next refresh. Check `list` and the app logs if the display fails.

### Replace an Instagram token

The server attempts renewal in the background; `list` shows renewal errors. Obtain a valid replacement if renewal fails. Enter it without saving it in shell history:

```bash
read -rs -p "New Instagram token: " TOKEN; echo
docker compose --env-file server.env exec -T app node server/cli.js set-token 1 "$TOKEN"
unset TOKEN
```

The token is still briefly visible in process arguments to privileged users. Do not paste it into chat. Check `list`, the display and server logs afterward. Cached follower data can remain until the next refresh. The CLI accepts `--expires-days <days>` only if you know the actual remaining lifetime.

If you later run `update --env` with a stale customer file, it can replace the newer token with the old one. Keep that file current or remove its token line before updating settings.

### PIN, link and tenant departure

```bash
# Generate a new PIN and invalidate existing signed-in sessions
docker compose --env-file server.env exec app node server/cli.js set-pin 1

# Generate a new link and invalidate sessions; reinstall displays from the new link
docker compose --env-file server.env exec app node server/cli.js rotate-key 1

# Disable or re-enable a business
docker compose --env-file server.env exec app node server/cli.js disable 1
docker compose --env-file server.env exec app node server/cli.js enable 1
```

When a business leaves, disable it, verify its link is inactive, and revoke its provider credentials where appropriate. Disabling does **not** delete its database record, encrypted credentials or backups. The CLI currently has no deletion command. If re-enabling, rotate the PIN or link first if old sessions must not regain access. Handle retained customer files and backups according to your retention policy.

## Backups

Create a consistent SQLite snapshot while the app is running:

```bash
docker compose --env-file server.env exec -T app node server/cli.js backup
```

The CLI prints the file path in `/data/backups` and keeps the last 14 backups there. A snapshot in the same Docker volume is not an off-server backup. Copy the backup directory to the VPS host, then transfer it securely to separate storage. Host copies under `backups/` are excluded from Git and Docker build context, but still need secure storage and retention:

```bash
mkdir -p backups
chmod 700 backups
docker compose --env-file server.env cp app:/data/backups/. ./backups/
chmod -R go-rwx backups
```

Backup filenames have minute precision; wait at least a minute before taking another snapshot.

Optional: schedule a nightly snapshot with `crontab -e`, replacing the path if necessary. This runs automatically; it is not something you need to do manually each day:

```cron
0 3 * * * cd /home/deploy/social_media_counter && docker compose --env-file server.env exec -T app node server/cli.js backup
```

This job only succeeds while `app` is running, and it does **not** copy backups off-server. Arrange and periodically check a separate secure off-server copy; choose a backup schedule based on how much data you can afford to lose. Back up `MASTER_KEY` separately and test a restore. Hostinger's weekly backups are an additional safety net.

## Move to a new VPS

Plan downtime for the final cutover and keep the old VPS until verification succeeds. The existing display links stay the same if the domain, database and display keys are unchanged.

1. Prepare the new Ubuntu VPS with Docker, the same project branch, an empty `tenants/` directory and firewall rules, as in VPS setup. Do not point DNS at it yet.
2. Securely copy `server.env` from the old VPS to the new project directory. For example, from the new VPS, if its `deploy` user can SSH to the old VPS:

   ```bash
   cd ~/social_media_counter
   umask 077
   scp deploy@<old-vps-ip>:/home/deploy/social_media_counter/server.env ./server.env
   chmod 600 server.env
   ```

   Keep the **same `MASTER_KEY`**, `BASE_URL=https://viralcounters.tech` and `DOMAIN=viralcounters.tech`. Do not copy customer env files unless needed. If direct SSH is unavailable, transfer through a trusted computer using a secure method.
3. At cutover, stop traffic to the old app and stop tenant administration. On the old VPS:

   ```bash
   cd ~/social_media_counter
   docker compose --env-file server.env stop caddy
   docker compose --env-file server.env exec -T app node server/cli.js backup
   docker compose --env-file server.env stop app
   mkdir -p backups
   chmod 700 backups
   docker compose --env-file server.env cp app:/data/backups/. ./backups/
   chmod -R go-rwx backups
   ```

   Note the snapshot filename printed by `backup`. From the new VPS, copy that specific file, replacing the IP and filename:

   ```bash
   scp deploy@<old-vps-ip>:/home/deploy/social_media_counter/backups/<snapshot-filename>.db ~/social_media_counter/tenants/restore.db
   ```

   The brief gap between the snapshot and stopping the app could omit a concurrent background token renewal; check token status after cutover.
4. On the new VPS, build the image and copy the snapshot into a **fresh, empty** data volume, before starting the application:

   ```bash
   cd ~/social_media_counter
   chmod 600 tenants/restore.db
   docker compose --env-file server.env build app
   docker compose --env-file server.env run --rm --no-deps --entrypoint sh app \
     -c 'test -f /tenants/restore.db && test -z "$(ls -A /data)" && cp /tenants/restore.db /data/counters.db'
   docker compose --env-file server.env up -d
   docker compose --env-file server.env exec app node server/cli.js list
   ```

   The copy requires an empty data volume. If it fails, stop and investigate rather than deleting an existing volume. Verify the expected tenants and token status. The restore copy is sensitive; remove `tenants/restore.db` after verification.
5. Change the root A record for `viralcounters.tech` to the new VPS IP. Update any existing AAAA record as well. After DNS propagates, verify HTTPS, `/api/health`, tenant PIN login and real follower/review data. Keep the old VPS stopped during cutover to avoid divergent databases.

The restore procedure should be rehearsed on a separate test VPS before relying on it in an emergency. If cutover fails, retain both backups and decide which database is authoritative before bringing either server back into service.

## Updating the application

1. On your computer, commit your changes and push the branch used by the VPS. A local commit alone is not available to the VPS:

   ```powershell
   git branch --show-current
   git push
   ```

   The documented deployment branch is `pogressive_web_app`. If `git push` reports that the branch has no upstream, follow Git's suggested command or check which branch should be deployed.

2. Connect to the VPS. Run the following commands one at a time and stop if any fails:

   ```bash
   ssh deploy@2.25.136.121
   cd ~/social_media_counter
   git status --short --branch
   ```

   Confirm this is the intended branch and check for local changes. If there are conflicting changes, stop and investigate rather than overwriting them.

3. Back up the running application's database, pull the pushed commits, and rebuild the services:

   ```bash
   docker compose --env-file server.env exec -T app node server/cli.js backup
   git pull --ff-only
   docker compose --env-file server.env up -d --build
   ```

   The backup remains in the Docker data volume; follow [Backups](#backups) to copy it off the server. Rebuilding restarts the app and briefly interrupts displays and active promotional sessions.

   **You do not need to recreate tenants after rebuilding.** Their records, links, PINs and encrypted credentials remain in the `counters-data` Docker volume. Keep that volume and the existing `server.env`, especially its `MASTER_KEY`. Do not run `docker compose down -v`: it deletes the volumes, including tenant data.

4. If `Caddyfile` changed, recreate Caddy so it loads the updated file:

   ```bash
   docker compose --env-file server.env up -d --force-recreate --no-deps caddy
   ```

   This briefly interrupts HTTPS connections.

5. Check the services and health endpoint, then open a customer display and test the changed features:

   ```bash
   docker compose --env-file server.env ps
   curl https://viralcounters.tech/api/health
   ```

   The health endpoint does not verify customer API credentials. Installed PWAs check for updates hourly; reopening the app can help load the update sooner. Delivery can depend on the device and browser.
