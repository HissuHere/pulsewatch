# How Pulsewatch works

This is a guided tour of the code. Read it top to bottom once and you will know where everything is.

## The big picture

There is one program. It does two jobs at the same time:

1. **A background job** that checks your services on a schedule and saves the results.
2. **A website** that shows those results and lets you manage what is monitored.

Both use the same SQLite database file, so the website always shows what the background job found.

```
 you add a monitor in /admin
          |
          v
   saved in the database  <------------------------+
          |                                         |
          v                                         |
 timer (every 5s) finds checks that are due         |
          |                                         |
          v                                         |
 checker makes the request (HTTP or TCP)            |
          |                                         |
          v                                         |
 state logic: did it just go down? just recover? ---+  (result saved)
          |
          v (only on a change)
 alert is sent to Discord / Slack / webhook

 the status page and admin page read the database to show everything
```

## A life of one check

Say you monitor `https://example.com` every 60 seconds.

1. **The timer** (`src/lib/scheduler.ts`) runs every 5 seconds. It asks the database: "which active monitors have not been checked in the last 60 seconds?" Example.com is due.
2. **The checker** (`src/lib/checker.ts`) sends a real request to the address with a timeout. It records the status code, how many milliseconds it took, and any error. For a TCP monitor it just tries to open a connection to host and port.
3. **The result is saved** (`src/lib/repo.ts`) as a new row in the `checks` table.
4. **The state logic** (`src/lib/state.ts`) looks at the result and the monitor's recent history and returns one of three things: nothing changed, it just went down, or it just recovered.
5. **If something changed**, the scheduler opens or closes an incident in the database and calls the alert code (`src/lib/alerts.ts`), which posts a message to every channel you added.

That is the whole product. Everything else is screens around it.

## The one idea worth understanding: the failure threshold

Networks are flaky. If one request out of a thousand fails, you do not want a 3 am message. So the code does not say "down" on the first failure.

`src/lib/state.ts` is a small function with a simple rule:

- A success sets the failure counter back to 0. If the service was down, that is a **recovery**.
- A failure adds 1 to the counter. When the counter reaches the threshold (default 2), the service becomes **down**. That is the only moment a "down" alert is sent.
- More failures while already down do nothing, so you are not spammed.

The function has no database or network code inside it. You give it the old state and the new result, and it returns the new state. That makes it easy to test, and `tests/core.test.ts` does exactly that.

## Where things are

```
src/
  instrumentation.ts      Starts the background timer when the server starts.
  middleware.ts           Blocks /admin and the management API unless you are logged in.
  lib/
    scheduler.ts          The timer. Finds due checks, runs them, triggers alerts.
    checker.ts            Makes the HTTP request or TCP connection.
    state.ts              Decides: up, down, just went down, just recovered.
    alerts.ts             Builds and sends Discord, Slack and webhook messages.
    db.ts                 Opens the SQLite file and creates the tables.
    repo.ts               Every database query lives here.
    summary.ts            Collects data for the status page (uptime, history).
    insights.ts           Extra queries: hourly response times, latest checks, the status page message.
    hours.ts              Turns raw check data into 24 hourly buckets for the response-time chart.
    format.ts             Small helpers that turn numbers and times into readable text.
    uptime.ts             Small helpers for percentages and the 30-day strips.
    trace.ts              Turns recent checks into the heartbeat line on the status page.
    session.ts            Creates and verifies the signed login cookie.
    validation.ts         Rules for what the forms and API accept (uses Zod).
    rate-limit.ts         Limits login attempts.
    config.ts             Reads settings from environment variables.
  app/
    page.tsx              The public status page.
    charts.tsx            The response-time chart and the small trend lines.
    admin/                The admin page where you manage monitors and alert channels.
    login/                The login page.
    api/                  The HTTP endpoints the admin page calls.
tests/                    Automated tests.
```

## What "Check now" does

The button calls `/api/monitors/<id>/check`. That runs the exact same function the timer uses (`checkAndRecord` in `scheduler.ts`), so the result is saved, incidents open or close, and alerts fire just like a scheduled check. It is limited to 6 clicks a minute per service.

## How the response-time chart is built

For each service the database groups the last 24 hours of checks by hour and works out the average response time of the successful ones. `hours.ts` then makes sure there are exactly 24 buckets, even for hours with no data, and `charts.tsx` draws them as a line. An hour with failed checks gets a pink band behind it.

## The database

SQLite is a database that is just one file. There is nothing to install or run.

| Table | What is in it |
| --- | --- |
| `monitors` | What you want to watch: name, address, how often, current status. |
| `checks` | One row per check that ran: when, success or not, how long it took. |
| `incidents` | Each outage: when it started, when it ended, the error. |
| `channels` | Where to send alerts: Discord, Slack or webhook addresses. |
| `settings` | Small saved values. Right now it holds the message shown at the top of the status page. |

Old rows in `checks` are deleted after 30 days so the file does not grow forever.

## How login works

There is one password, set in `ADMIN_PASSWORD`.

1. You send the password to `/api/auth/login`. The code compares it in a way that does not leak timing information, and allows only 8 tries per 10 minutes.
2. If it is right, the server gives your browser a cookie. The cookie contains an expiry time and a signature made with `SESSION_SECRET`. Nobody can fake it without knowing the secret.
3. For every request to `/admin` or the management API, `src/middleware.ts` checks the signature. No valid cookie means you are sent to the login page.

Because the cookie is signed, the server does not need to store sessions.

## Why these choices

- **SQLite instead of Postgres:** one file, no extra service, easy to run in Docker. Fine for this amount of data.
- **The timer lives in the web server process:** simplest possible setup, one thing to run. The cost is that it cannot run on serverless hosting.
- **`node:sqlite` (built into Node 24):** no native packages to compile, so installs work everywhere.
- **Zod for validation:** every request body is checked before it touches the database, so bad input gets a clear error.
- **Pure logic in its own files** (`state.ts`, `uptime.ts`, `trace.ts`, `session.ts`): they are simple functions, so the tests are small and fast.

## Try it yourself in 5 minutes

1. Start the app (see the README) and log in at `/admin`.
2. Add a monitor for `https://example.com` with a 15 second interval.
3. Add another one for an address that does not exist, like `http://localhost:9`.
4. Open the status page. After about 30 seconds the second one shows as down and an incident appears.
5. Add a Discord webhook under "Alert channels" and press "Send test message".

## Questions to be ready for

- *Why do you wait for several failures?* To avoid false alarms from a single dropped request.
- *Why only alert on changes?* So you get one message per outage, not one per failed check.
- *What would break first at scale?* The single SQLite file and the single process. The fix would be Postgres and a separate worker.
- *Is it safe to expose?* The status page is safe to expose. The admin page is protected by a signed cookie and rate-limited login, but monitors can reach private addresses, so keep the password strong.
