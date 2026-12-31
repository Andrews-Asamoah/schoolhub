# Free hosting and Android APK

This guide puts SchoolHub online at no cost and builds an installable Android app.

| Part        | Where             | Free allowance (checked December 2026)                                           |
| ----------- | ----------------- | -------------------------------------------------------------------------------- |
| Database    | Neon (PostgreSQL) | 1 GB per project, no expiry, sleeps after 5 minutes idle                         |
| API         | Render (Docker)   | 750 instance hours a month; sleeps after 15 minutes idle, about 1 minute to wake |
| Web app     | Netlify           | Free plan with monthly limits; commercial use allowed                            |
| Android app | Expo EAS Build    | Up to 15 Android builds a month, low-priority queue                              |

## Read this first

- **Free is for a demo or a small pilot, not for real pupil records.** Render says its free instances are not meant for production. There is no uptime promise, the API restarts at will, and Neon's free restore window is only 6 hours. Before real schools rely on it, pay for an always-on API and a database with proper backups. See "Moving to paid hosting" at the end.
- **Do not use Render's free Postgres.** It is deleted 30 days after creation. This guide uses Neon instead.
- **The first request after idle is slow** (about a minute for the API). Step 7 reduces this.
- **Not every feature works.** Logo and photo uploads need Cloudflare R2, PDF uploads need ClamAV, and emails and SMS need Resend or Hubtel. All are optional and are left off here.
- Every address and name below in `<angle brackets>` is yours to fill in.

## How the pieces fit

```
Phone app ───────────────────────────► API (Render) ──► Database (Neon)
Browser ──► Netlify (web) ── /api/* ──►     ▲
              same address, so the login cookie stays first-party
```

The web app must call `/api` on its own address, not the API address directly. The login cookie would otherwise be a third-party cookie and browsers block it. Netlify forwards `/api/*` to Render, which avoids that.

## 0. Before you start

1. Create free accounts at GitHub, Neon, Render, Netlify and Expo (expo.dev).
2. Install Node 22 and Git. Then run `corepack enable` and `corepack prepare pnpm@12.31.0 --activate`.
3. Push this repository to your own GitHub account (private is fine). Render and Netlify deploy from there.
4. Install the project once: `pnpm install`.

## 1. Generate secrets

Run these and keep the outputs in a password manager. Losing `BETTER_AUTH_SECRET` signs everyone out, and losing the other two makes the data they encrypt unreadable.

```bash
openssl rand -base64 48   # BETTER_AUTH_SECRET
openssl rand -base64 32   # SCHOOL_SMS_ENCRYPTION_KEY
openssl rand -base64 32   # PAYROLL_DETAILS_ENCRYPTION_KEY
```

On Windows without `openssl`, use Git Bash, which includes it.

## 2. Database (Neon)

1. In Neon, create a project. Choose the region closest to your users (Frankfurt or London from Ghana).
2. Open **Connect** and copy the **direct** connection string (the host has no `-pooler`). It looks like `postgresql://user:password@ep-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`.
3. Add `&schema=public` to the end. This is your `DATABASE_URL`.
4. Create `.env` in the repository root (it is git-ignored) from `.env.example`. Fill `DATABASE_URL`, `BETTER_AUTH_SECRET`, the two encryption keys, and for now `BETTER_AUTH_URL=https://example.com` and `WEB_ORIGIN=https://example.com`.
5. Create the tables, then the platform administrator:

```bash
pnpm db:deploy
SUPER_ADMIN_NAME="Your Name" SUPER_ADMIN_EMAIL=you@example.com SUPER_ADMIN_PASSWORD='<a long password>' \
  pnpm --filter @schoolhub/api seed
```

Run `pnpm db:deploy` again after pulling any update that adds a migration, before deploying that update.

## 3. API (Render)

1. In Render choose **New → Blueprint**, connect your GitHub repository, and select this repo. Render reads `render.yaml`.
2. Fill in the prompted values:

| Variable                                                      | Value                                                           |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| `DATABASE_URL`                                                | the Neon string from step 2                                     |
| `BETTER_AUTH_SECRET`                                          | from step 1                                                     |
| `SCHOOL_SMS_ENCRYPTION_KEY`, `PAYROLL_DETAILS_ENCRYPTION_KEY` | from step 1                                                     |
| `BETTER_AUTH_URL`, `WEB_ORIGIN`                               | `https://example.com` for now; you set the real value in step 5 |

3. Wait for the first build (several minutes). Then open `https://<your-service>.onrender.com/api/health/ready`. It should answer with a healthy status. If it says the database is unreachable, recheck `DATABASE_URL`.
4. Note the address `https://<your-service>.onrender.com`.

If the service stops with an out-of-memory message, the free instance is too small for your load. Move it to the cheapest paid size.

## 4. Web app (Netlify)

1. Open `netlify.toml` at the repository root and replace `YOUR-API.onrender.com` with your Render address. Commit and push.
2. In Netlify choose **Add new site → Import an existing project**, pick the repository, and deploy. No settings need changing, because `netlify.toml` has them.
3. Note the address, for example `https://<your-site>.netlify.app`.

## 5. Point the API at the web address

The API only accepts sign-ins from the address it is told about. In Render, open the service's **Environment** and set both of these to your Netlify address with no trailing slash:

- `WEB_ORIGIN=https://<your-site>.netlify.app`
- `BETTER_AUTH_URL=https://<your-site>.netlify.app`

Save. Render redeploys.

## 6. First sign-in and your first school

1. Open `https://<your-site>.netlify.app`. Sign in as the platform administrator from step 2. Administrators must set up two-factor authentication first (see `docs/TWO_FACTOR_AUTH.md`).
2. Go to **Admin → Schools → New** and create a school. Note its **subdomain** (for example `wesley`).
3. To use that school in the browser, open `https://<your-site>.netlify.app/?school=wesley`. The choice is remembered for that browser tab. Open `https://<your-site>.netlify.app/?school=` to clear it, which you need for the platform console.

A free shared address cannot give each school its own `wesley.<domain>` address. That needs a domain you own. See the end of this guide.

## 7. Reduce the wake-up delay (optional)

Render puts the API to sleep after 15 minutes without traffic. A free uptime monitor (for example UptimeRobot) that requests `https://<your-service>.onrender.com/api/health/live` every 5 minutes keeps it awake. One always-on service fits inside the 750 free hours. Treat this as a convenience, since Render can still restart the service at any time.

## 8. Build the Android APK

The `preview` profile in `apps/mobile/eas.json` already produces an APK.

1. Install the tool and sign in:

```bash
npm install -g eas-cli
eas login
```

2. The app talks to the API directly. Give the build its address. This is the Render address, without `/api` and without a trailing slash:

```bash
cd apps/mobile
eas env:create --environment preview --name EXPO_PUBLIC_API_URL \
  --value https://<your-service>.onrender.com --visibility plaintext
```

If your `eas-cli` version rejects these flags, run `eas env:create --help`. Anything starting with `EXPO_PUBLIC_` is readable inside the app, so never put a secret in one.

3. Optional: for the Fees screen and password-reset links, also set `EXPO_PUBLIC_PORTAL_ORIGIN` to `https://<your-site>.netlify.app` in the same way.
4. Build:

```bash
eas build --platform android --profile preview
```

- If EAS says the project belongs to another account, run `eas init` and accept a new project. `app.json` has a project ID and owner from the original developer.
- When asked, let EAS generate the Android keystore. Back it up later with `eas credentials`. Updates must be signed with the same key.
- The free queue can take from minutes to an hour or more.

5. When the build finishes, open the link or scan the QR code on the phone and download the `.apk`. Allow "install unknown apps" for the browser when Android asks.
6. Open the app and enter a school code. The first request can take about a minute while the API wakes.

You get 15 free Android builds a month. Only the first build needs everything above, and you rebuild only when native code or `EXPO_PUBLIC_*` values change.

**Local build instead (free, no queue):** install JDK 17 and Android Studio's SDK, then run `eas build --platform android --profile preview --local` from `apps/mobile`. This works on macOS and Linux (and Windows through WSL).

**Push notifications:** Android push needs Firebase (FCM) credentials added to EAS. The app installs and works without them. Push registration will simply not succeed until they are added.

## 9. Updating later

- **API or web:** Netlify can rebuild on push. Render automatic deployment is disabled; promote the API only after the matching database migration workflow succeeds. Run `pnpm db:deploy` first if the update has a new migration.
- **Mobile:** run the build again from step 8 and install the new APK over the old one.

## 10. Troubleshooting

| What you see                                         | Likely cause                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| Sign-in loops or "invalid origin"                    | `WEB_ORIGIN` or `BETTER_AUTH_URL` is not exactly the Netlify address (step 5) |
| Web shows "school not found"                         | The address has no `?school=<subdomain>` yet (step 6)                         |
| Every request fails with 502 or hangs about a minute | The API was asleep. Retry after a minute (step 7)                             |
| Health check says the database is unreachable        | Wrong `DATABASE_URL`, or the Neon project was paused and is waking. Retry     |
| `pnpm db:deploy` fails on a pooled address           | Use the direct (non-pooler) connection string for migrations                  |
| Logo or photo upload returns 503                     | R2 storage is not configured (optional feature)                               |
| Phone app: "Set EXPO_PUBLIC_API_URL"                 | The variable was missing when the APK was built. Set it and rebuild           |

## Moving to paid hosting

When real schools depend on it, upgrade in this order:

1. **Render API to a paid instance.** It stops sleeping and restarts less.
2. **Neon to the pay-as-you-go plan**, so storage is no longer capped at 1 GB and you can turn off sleeping. Set up the nightly backups in `docs/runbooks/backup-restore.md`.
3. **A domain you own.** Then schools get their own addresses. In the API set `TENANT_ROOT_DOMAINS=<yourdomain>` and `COOKIE_DOMAIN=.<yourdomain>`, point a wildcard DNS record at the web host, and build the web app with `VITE_TENANT_ROOT_DOMAINS=<yourdomain>`. Wildcard addresses may not be available on every free web host plan, so check before you commit.
4. Turn on Cloudflare R2 for uploads and ClamAV for PDF uploads (`.env.example` explains both).
