# Pulsewatch

Pulsewatch watches your websites and servers. Every few seconds it checks whether they respond. If one stops responding, it sends you a message on Discord or Slack, and it shows the current status on a public web page.

You run it yourself on your own machine or server. There is no account to create and nothing is sent to a third party.

![Status page](docs/status-page.png)

## The problem it solves

If your website goes down at 3 am, you find out when a user complains. Pulsewatch finds out first, tells you, and tells you again when it is back. The status page lets your users check for themselves instead of messaging you.

## What you get

- Checks web addresses (HTTP) and server ports (TCP) on a schedule you choose.
- Can also require that a page contains some text, or returns a specific status code.
- Waits for two failed checks in a row before saying something is down, so one slow response does not wake you up.
- Sends exactly one message when something goes down and one when it recovers.
- A public status page that says in plain words whether things are working. The top of the page changes colour (green, amber or red) so you can tell at a glance.
- On the status page, click any service to see its uptime for 24 hours, 7 days and 30 days, a response-time chart, and its past problems.
- Post a message at the top of the status page, such as "Maintenance tonight", from the admin page.
- A private admin page, protected by a password, with summary counts, search and filters, a trend line per service, and templates (website, API, database, Redis, SSH) for adding services quickly.
- A "Check now" button to test a service immediately instead of waiting for the next scheduled check.
- A "Send test message" button for each alert channel.
- Light and dark themes that follow your device setting.

## Run it

You need [Docker](https://www.docker.com/products/docker-desktop/), or Node.js 24 or newer.

With Docker:

```bash
cp .env.example .env      # then open .env and set ADMIN_PASSWORD and SESSION_SECRET
docker compose up -d
```

Without Docker:

```bash
npm install
npm run build
ADMIN_PASSWORD=choose-a-password SESSION_SECRET=any-long-random-text npm start
```

Then open:

- `http://localhost:3000` for the public status page
- `http://localhost:3000/admin` to log in and add things to monitor

`SESSION_SECRET` is just a long random string the app uses to sign your login cookie. You can generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

## How it works, in short

1. The app starts a timer that wakes up every 5 seconds.
2. Each time, it looks in the database for checks that are due and runs them.
3. Every result (up or down, and how long it took) is saved in a SQLite file.
4. A small piece of logic decides if a service just went down or just came back. Only those two moments trigger a message.
5. The status page and admin page read the same database and show what is in it.

For a file-by-file explanation, read **[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md)**.

## Settings

All settings are environment variables. Only the first one is required.

| Variable | Default | What it does |
| --- | --- | --- |
| `ADMIN_PASSWORD` | none | Password for the admin page. |
| `SESSION_SECRET` | derived from the password | Signs the login cookie. Set your own in production. |
| `DATA_DIR` | `./data` | Folder where the database file is stored. |
| `SITE_NAME` | `Pulsewatch` | Title shown on the status page. |
| `FAILURE_THRESHOLD` | `2` | Failed checks in a row before a service counts as down. |
| `RETENTION_DAYS` | `30` | How long old check results are kept. |
| `MAX_CONCURRENCY` | `10` | How many checks can run at the same moment. |

## Limits you should know about

- **It needs a computer that stays on.** The timer lives inside the app and the data lives in a file, so it cannot run on serverless hosts such as Vercel. A cheap VPS, a home server or any Docker host works.
- **One admin, one password.** There are no user accounts. That suits a personal or small-team tool.
- **It can check private addresses.** That is intended, because checking your internal services is a main use. It is also why the admin page must stay private.
- **Back up the `data` folder** if you care about the history.

## Develop

```bash
npm install
cp .env.example .env.local   # then set ADMIN_PASSWORD and SESSION_SECRET in .env.local
npm run dev                  # http://localhost:3000
npm run typecheck
npm test
```

If you change `.env.local` while the dev server is running and the admin login keeps sending you back to the login page, stop the server, delete the `.next` folder and start it again. In development Next.js bakes environment values into the code that protects `/admin`, and it can keep an old compiled copy.

The tests cover the "when is something down" logic, login cookies, input validation, the HTTP and TCP checks (against a small local server), and a full down-then-recover run that checks the alerts.

## Built with

Next.js, TypeScript, SQLite (Node's built-in `node:sqlite`), Zod for input validation, Vitest for tests, Docker.

## License

MIT
