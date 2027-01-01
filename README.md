# GoalRats

GoalRats lets friends set goals, share check-ins, and review the year together in a guided walkthrough.

## Run locally

Use Node.js 20.19+ or 22.12+ and npm.

```sh
npm ci
npm run build
npm start
```

Open http://localhost:3000. The Express server serves both the frontend and API on `PORT` (default: `3000`). On first start it seeds `data/wishbook.json` with fictional groups and goals. Keep that directory on persistent storage if you need changes to survive a server replacement.

- **My Goals** collects the acting member’s goals across groups. The **Acting as** menu lets you try a different friend’s view.
- **Add Goal → Quick List** saves a batch of goals to one person, group, year, and category. Paste one goal per line; bullets and numbering are optional.
- Open a group and select **Start Year-End Walkthrough** to unfold goals one at a time, share a memory, mark progress, or roll a goal into the next year.
- Open **Check-ins** in a group to post a small win with an optional photo, cheer, or comment. **Leaderboard** counts 10 points per check-in, 25 per achieved goal, and uses your active UTC-day streak to break ties.
- Open **Social Feed** to browse check-ins across your groups and public groups. Use **Discover Public Groups** to preview or join a group. Join before posting check-ins, cheers, or comments there.
- Choose **Public** or **Private** when creating a group or in **Manage group**. In the acting-as view, public groups can be read and joined by any demo member; private groups are only shown to their members. Legacy groups without a visibility setting stay private.
- Photos (JPG, PNG, GIF, or WebP up to 5 MB) are stored separately in `data/uploads/`. The first startup on an older data file adds example check-ins for its existing demo groups without replacing goals.

## Sign in

For live OAuth, register the following callback URLs using the public GoalRats origin:

| Provider | Environment variables | Callback path |
| --- | --- | --- |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | `/auth/google/callback` |
| LinkedIn | `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | `/auth/linkedin/callback` |

Enable **Sign In with LinkedIn using OpenID Connect** in the LinkedIn developer portal. In production, set `APP_BASE_URL` to the canonical HTTPS origin and keep the app behind its trusted reverse proxy. This ensures callback URLs remain correct if the proxy rewrites the host or scheme. When embedded, configured providers open GoalRats sign-in in a new tab; continue in that tab if the browser blocks cookies in the embed. Keep the state file, its adjacent `.auth` file (which contains the session signing secret), and the `uploads/` directory on private persistent storage. Sign-in sessions last up to 30 days and can be revoked by signing out.

If a provider's credentials are missing, its button opens a local preview form, not the provider's website. Use a test name and email. Preview accounts are tied to the browser and cannot claim a provider identity or an existing demo member. The **Acting as** menu remains available while signed out: anyone with access can switch between legacy demo members and edit demo data. New groups created while signed in require an account to participate; their photos follow group visibility. Sign-in does not automatically link a new account to old demo groups.

To add a profile photo, select the account pill or camera button. Add or remove a group photo in **New Group** or **Manage group**. Uploads accept JPG, PNG, GIF, or WebP up to 5 MB.

Use **Share Card** in My Goals or a group to download a goal sheet. Open **Annual Recap** from a group or the walkthrough recap to export any of the five retrospective sections. Both support 1080 × 1920 Instagram Stories and 1080 × 1080 Posts. **Open in Canva** opens the corresponding Canva format in a new tab; upload the downloaded PNG there to customize it. Opening Canva does not send your goals or memories to Canva.

Run `npm test` for the Quick List parser and server tests. The build also runs `npm run typecheck`.
