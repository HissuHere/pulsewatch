# Pulsewatch

A self-hosted uptime monitor with a public status page. Point it at your websites, APIs and TCP ports. It checks them on a schedule, shows the results on a status page, and posts to Discord, Slack or any webhook when something goes down or comes back.

One container, one SQLite file, no external services.

![Status page](docs/status-page.jpg)

## What it does

- **HTTP and TCP checks.** For HTTP you can require a specific status code or a keyword in the response body. Per-monitor interval (15 s and up) and timeout.
- **No false alarms from one dropped request.** A monitor goes down only after N consecutive failures (default 2), and you get exactly one alert when it goes down and one when it recovers.
- **Public status page.** An overall verdict, a heartbeat trace of recent checks (a flatline means everything failed), a 30-day availability strip per service, 24 h and 30 d uptime, and an incident history. Mark any monitor private to keep it off the page.
- **Alerts.** Discord, Slack, or a generic JSON webhook, with a "send test message" button. Webhook URLs are stored server-side and are never sent back to the browser in full.
- **Embeds.** `/api/status` returns JSON and `/api/badge/<id>.svg` returns an uptime badge for a README.
- **Small and safe by default.** Signed httpOnly session cookie, login rate limiting, request validation with zod, automatic pruning of old check history.

## Run it

You need Docker, or Node 24 or newer.

```bash
cp .env.example .env
# edit .env: set ADMIN_PASSWORD and SESSION_SECRET
docker compose up -d
```

Open `http://localhost:3000` for the status page and `http://localhost:3000/admin` to add monitors.

Without Docker:

```bash
npm ci
npm run build
ADMIN_PASSWORD=... SESSION_SECRET=... npm start
```

Generate a secret with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

### Deploying

Put it behind a reverse proxy that terminates TLS (Caddy, nginx, Traefik) and forward `X-Forwarded-Proto` and `X-Forwarded-For`. The session cookie is marked `Secure` when the request arrived over HTTPS.

**It needs a long-running Node process.** The scheduler runs inside the server and the data lives in a SQLite file on disk, so serverless platforms such as Vercel will not work. Use a VM, a container host or a Fly/Railway-style service with a persistent volume.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `ADMIN_PASSWORD` | none | Password for `/admin`. Required, the dashboard stays locked without it. |
| `SESSION_SECRET` | derived | Key used to sign session cookies. Set it in production. |
| `DATA_DIR` | `./data` | Folder for the SQLite database. `/data` in Docker. |
| `SITE_NAME` | `Pulsewatch` | Name shown on the status page. |
| `FAILURE_THRESHOLD` | `2` | Consecutive failures before a monitor counts as down. |
| `RETENTION_DAYS` | `30` | How long check history is kept. |
| `MAX_CONCURRENCY` | `10` | Checks allowed to run at the same time. |

## How it works

```
instrumentation.ts ──► scheduler (tick every 5 s)
                          │  due monitors, capped by MAX_CONCURRENCY
                          ▼
                       checker (fetch / net.connect, with timeouts)
                          │
                          ▼
                    state machine ── threshold + transitions (pure, unit-tested)
                          │
              ┌───────────┴────────────┐
              ▼                        ▼
      SQLite (node:sqlite)        alerts (Discord / Slack / webhook)
      monitors, checks, incidents
              ▲
   Next.js pages and route handlers read it for the status page, admin and API
```

- The scheduler starts from Next's `instrumentation` hook and is a `globalThis` singleton, so dev hot reloads do not stack timers.
- Storage uses Node's built-in `node:sqlite`, so there is no native module to compile.
- Uptime and the daily strips are computed in SQL from the `checks` table, and old rows are pruned every few hours.
- Admin routes are protected by middleware that verifies the session cookie with Web Crypto, so it runs on the edge runtime.

## Security notes

- Monitors can target any URL the server can reach, including private addresses. That is intentional, since checking internal services is a core use case, and it is why the admin area is password protected. Do not expose `/admin` to people you would not trust with that.
- Set a long, unique `ADMIN_PASSWORD`. Logins are limited to 8 attempts per IP per 10 minutes.
- Back up the `/data` volume to keep your history.

## Development

```bash
npm install
cp .env.example .env.local   # then set ADMIN_PASSWORD
npm run dev                  # http://localhost:3000
npm run typecheck
npm test                     # unit tests plus integration tests against a local HTTP server
```

The tests cover the failure-threshold state machine, session signing, validation, uptime maths, alert payloads, the HTTP and TCP checkers, and the full down, alert, recover lifecycle against an in-memory database.

## API

| Route | Auth | Description |
| --- | --- | --- |
| `GET /api/status` | public | Overall status, public monitors, recent incidents |
| `GET /api/health` | public | Liveness probe for load balancers |
| `GET /api/badge/:id.svg` | public | 30-day uptime badge for a public monitor |
| `GET/POST /api/monitors`, `PUT/DELETE /api/monitors/:id` | session | Manage monitors |
| `GET/POST /api/channels`, `POST/DELETE /api/channels/:id` | session | Manage alert channels (POST on an id sends a test) |

## License

MIT
