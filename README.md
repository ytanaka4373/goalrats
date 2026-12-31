# Wishbook

Wishbook is a shared notebook for friends to write goals, cheer each other on, and unfold the year’s goals together in a guided year-end walkthrough.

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
- Photos (JPG, PNG, GIF, or WebP up to 5 MB) are stored separately in `data/uploads/`. The first startup on an older data file adds example check-ins for its existing demo groups without replacing goals.

This is a shared demo, not an authenticated private workspace. Anyone who can access the app can switch members and edit demo data. Only upload photos you are comfortable sharing with everyone who has access to the app.

Run `npm test` for the Quick List parser and server tests. The build also runs `npm run typecheck`.
