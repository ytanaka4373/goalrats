# GoalRats

GoalRats lets friends set goals, share check-ins, and review the year together in a guided walkthrough.

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run build
npm start
```

Open http://localhost:3000. The Express server serves both the frontend and API on `PORT` (default: `3000`). Fresh local instances seed `data/wishbook.sqlite` with fictional groups and goals; an existing `data/wishbook.json` continues to work without conversion. Set `DATA_DIR` to move local storage or `WISHBOOK_DATA_FILE` to choose a specific SQLite or legacy JSON file.

- **My Goals** shows your goals across your groups. Filter by group or year, or choose **All goals** to see shared goals once. Goals with the same normalized title and year sync title, category, and status for the same author. Notes, check-ins, reactions, and deletions stay in their original groups.
- Select one or more groups in **Add Goal**. **Quick List** saves a batch of goals with the same year and category to those groups. Paste one goal per line; bullets and numbering are optional.
- Open a group and select **Start Year-End Walkthrough** to unfold goals one at a time, share a memory, mark progress, or roll a goal into the next year.
- Open **Check-ins** in a group to post a small win with an optional photo, cheer, or comment. **Leaderboard** counts 10 points per check-in, 25 per achieved goal, and uses your active UTC-day streak to break ties.
- Open **Social Feed** to browse check-ins across your groups and public groups. Use **Discover Public Groups** to preview or join a group. Join before posting check-ins, cheers, or comments there.
- Choose **Public** or **Private** when creating a group or in **Manage group**. In the acting-as view, public groups can be read and joined by any demo member; private groups are only shown to their members. Legacy groups without a visibility setting stay private.
- Photos (JPG, PNG, GIF, or WebP up to 5 MB locally, or 3 MB on Vercel) live beside local data in `uploads/`, in Postgres, or in private Vercel Blob. The first startup on an older data file adds example check-ins for its existing demo groups without replacing goals.

## Sign in

**Sign in** opens the six-digit email code form for new and returning users. For real delivery, configure both `RESEND_API_KEY` and `EMAIL_FROM` (a sender on a domain verified in Resend). If neither is set and preview is enabled, the dialog shows a **Preview inbox** code. Preview accounts are tied to the browser and cannot sign in to a real email account. Setting only one variable disables email sign-in rather than falling back to preview. Codes expire after 10 minutes, allow five verification attempts, and can be used once. Resending replaces the prior code, with a one-minute cooldown and a five-requests-per-hour limit per real email address or preview browser/address.

In production, set `APP_BASE_URL` to the canonical HTTPS origin for secure cookies and origin checks. Keep the state file, its adjacent `.auth` file (which contains the session signing secret), and the `uploads/` directory on private persistent storage. Sign-in sessions last up to 30 days and can be revoked by signing out.

In development (or with `ALLOW_PREVIEW_AUTH=true`), the **Acting as** menu also lets signed-out users read and edit legacy demo data as a selected demo member. Never enable preview on a public site or on a data volume containing real friends’ information. Email sign-in does not automatically link a new account to an existing account from a previous sign-in method.

To add a profile photo, select the account pill or camera button. Add or remove a group photo in **New Group** or **Manage group**. Uploads accept JPG, PNG, GIF, or WebP up to 5 MB.

Use **Share Card** in My Goals or a group to download a goal sheet. Open **Annual Recap** from a group or the walkthrough recap to export any of the five retrospective sections. Both support 1080 × 1920 Instagram Stories and 1080 × 1080 Posts. **Open in Canva** opens the corresponding Canva format in a new tab; upload the downloaded PNG there to customize it. Opening Canva does not send your goals or memories to Canva.

Run `npm test` for the Quick List parser and server tests. Set `GOALRATS_TEST_DATABASE_URL` to a **disposable Postgres database** to include the multi-instance persistence test; it leaves test records behind. The build also runs `npm run typecheck`.

After building, run `node scripts/browser-e2e.mjs` with Chrome installed to verify the email sign-in and core GoalRats flows. Add `--mobile` for a mobile viewport. The suite starts an isolated server with fresh data on port 3010 (override with `E2E_PORT`) and saves screenshots and recap downloads under `data/browser-e2e/`.

## Deploy for friends

**Admin Metrics** is available to the verified `yuki.tnak@gmail.com` account and any additional verified accounts listed in `ADMIN_EMAILS` (comma-separated). On an isolated instance with `ALLOW_PREVIEW_AUTH=true`, you can also open it while acting as Yuki. Do not use preview on the public deployment. Active users and groups are counted from goal creation, check-ins, and comments in UTC. Recent sign-ups and feature usage counts start when metrics tracking is deployed; existing content is included in current totals. Share and recap button usage is recorded for signed-in users and preview members.

1. Keep `NODE_ENV=production` and `ALLOW_PREVIEW_AUTH=false`. For local storage use a **new persistent volume** at `DATA_DIR` (Docker default: `/data`), back up SQLite (or legacy JSON and its `.auth` file) together with `uploads/`, and run one instance. For Postgres set `POSTGRES_URL` (preferred) or `DATABASE_URL` to a pooled connection string; the app creates its two tables on startup. This starts a fresh notebook and does not import local files.
2. Set `APP_BASE_URL` to the exact public HTTPS origin, and configure Resend in the platform's environment settings. See [`.env.example`](.env.example) for names. Require HTTPS at the ingress. Set `TRUST_PROXY_HOPS` to the verified proxy depth **only** when the trusted ingress controls forwarded headers and the app cannot be reached by a shorter route. Use `0` for direct connections.
3. Set a random `SESSION_SECRET` (generate with `openssl rand -hex 32`), or use the signing key generated automatically in the private auth store. Changing only `SESSION_SECRET` signs existing sessions out without changing account IDs. Keep the auth store; its key identifies existing accounts.
4. Deploy with one of the options below and share its HTTPS URL. Friends sign in, find a public group in **Social Feed → Discover Public Groups**, and join. Public groups (including their goals, photos, and check-ins) can be browsed without sign-in. For privacy, start with a public group without sensitive content, let friends join, and make it private before uploading personal material. Private groups can only be read by members; the owner can also add signed-in friends already visible to them through another group.

| Hosting | Setup |
| --- | --- |
| Vercel | Import the GitHub repository as a Vite project and use Node.js 24. Connect Neon Postgres (`POSTGRES_URL` or `DATABASE_URL`) or a **private** Vercel Blob store (`BLOB_READ_WRITE_TOKEN`) to Production only. Postgres takes precedence; switching backends does not migrate data. Set `APP_BASE_URL` if using a canonical origin, configure both Resend variables, and deploy from `main`. Vercel serves `dist/` and routes API/media to one Node function. Without remote storage the API returns `503`, never using ephemeral disk. |
| Docker | `docker build -t goalrats .`, then `docker run --rm -p 8080:8080 --env-file .env -v goalrats-data:/data goalrats` (for local use set `APP_BASE_URL=http://localhost:8080`). On an existing or bind-mounted volume, ensure UID/GID `1000:1000` can write to `/data`. |
| Render | Create a Blueprint from `render.yaml`, which provisions the disk. Supply `APP_BASE_URL` and add provider secrets in the service settings. |
| Fly.io | Set a unique app name and region in `fly.toml`, create one `goalrats_data` volume in that region, set the environment secrets, then deploy with `fly deploy --ha=false`. |
| Railway | Deploy using `railway.json`, attach a persistent volume at `/data` in the dashboard, and apply the environment settings. Generate a domain and set `APP_BASE_URL` to it. |

The group owner controls settings and membership; if they leave, ownership passes to the next member. Only goal authors can edit or delete their goals, including during the walkthrough. Other members can still cheer. See [`SECURITY.md`](SECURITY.md) for the assessment and remaining operational safeguards.
