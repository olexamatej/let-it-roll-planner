# LIR Planner

A **Next.js** app for planning Let It Roll sets.

This version is intentionally **TXT-driven**:

- put `festival.txt`, `lineup.txt`, and `timetable.txt` into `sources/<festival-id>/`
- open `/festival/<festival-id>`
- rate acts from `0` to `10`
- optionally import your Last.fm username to seed weights
- get an automatic conflict-free route based on your weights

It is designed to stay easy to deploy on **Vercel** because the app reads local files, stores preferences in **localStorage**, and keeps the Last.fm API key on the server only.

## Run locally

```bash
npm install
npm run dev
```

Set your Last.fm API key if you want profile import:

```bash
LASTFM_API_KEY=your_key_here
```

Or copy `.env.example` to `.env.local` and set it there:

```bash
LASTFM_API_KEY=your_key_here
```

Then open:

- `http://localhost:3000/`
- `http://localhost:3000/festival/lir-2026`
- `http://localhost:3000/festival/lir-2025`

## TXT folder format

```txt
sources/
  lir-2026/
    festival.txt
    lineup.txt
    timetable.txt
```

### `festival.txt`

Simple `key: value` pairs:

```txt
name: Let It Roll 2026
timezone: Europe/Prague
startDate: 2026-08-06
endDate: 2026-08-08
notes: Optional freeform note shown in the UI.
```

### `lineup.txt`

One act per line:

```txt
PENDULUM LIVE
CHASE & STATUS DJ SET
A.M.C
CAMO & KROOKED & MEFJUS
```

### `timetable.txt`

Pipe-separated rows:

```txt
# date|stage|start|end|act
2025-08-01|Main Stage|22:30|23:30|PENDULUM LIVE
2025-08-01|Temple|22:45|23:45|A.M.C
2025-08-01|Storm Club|23:00|00:00|KANINE
```

Notes:

- blank lines are ignored
- lines starting with `#` are ignored
- if `end` is earlier than `start`, the app treats it as crossing midnight
- acts found only in `timetable.txt` are still added automatically

## What the app does today

- parses festival data from local `.txt` files
- lists acts from lineup + timetable
- stores your act weights in browser localStorage
- can import a Last.fm username and raise weights for matching festival acts
- computes a recommended route using weighted interval scheduling
- shows the timetable grouped by day and stage
- highlights clashes for chosen sets

## Included example data

- `sources/lir-2026` → official lineup seed and 2026 timetable
- `sources/lir-2025` → full parsed timetable and lineup data for route planning

## Last.fm import

The Last.fm importer calls the public Last.fm API from a server route:

- enter your Last.fm username in the festival page
- the app fetches your top artists across multiple time windows
- it matches them against festival acts like `PENDULUM LIVE`, `FRICTION B2B MOZEY`, or `CAMO & KROOKED & MEFJUS`
- matching acts get boosted weights automatically
- imported values use a max-merge rule, so they do not lower your existing manual picks

Environment variable required:

```bash
LASTFM_API_KEY=your_key_here
```

## Security + Vercel deployment

- Keep `LASTFM_API_KEY` in local `.env.local` only, and set the same variable in **Vercel → Project Settings → Environment Variables** for production.
- Do **not** commit `.env` files. `.gitignore` keeps them out of git, and `.vercelignore` keeps them out of CLI uploads.
- Festival pages are generated from `sources/**/*` at build time, so changing source files on Vercel means **redeploying**.
- The Last.fm import route bundles `sources/**/*` for runtime, validates input, disables caching, and applies a lightweight per-instance rate limit.
- Security headers are configured in `next.config.ts` for Vercel deployment.

## Deploy to Vercel

1. Push the project to GitHub/GitLab/Bitbucket or deploy it with the Vercel CLI.
2. Import the repo into Vercel.
3. Add `LASTFM_API_KEY` in the project environment settings.
4. Redeploy whenever `sources/**/*` changes.

## Next useful additions

- import official lineup directly from Let It Roll
- OCR or vision extraction for timetable images
- YAML export/import
- shared schedules

## Plan

The broader product plan still lives in [`plan.md`](./plan.md).
