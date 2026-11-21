# Tournament Builder

Live schedules, pool standings, and brackets for club volleyball tournaments. Built with Next.js (App Router),
TypeScript, Tailwind, Drizzle ORM, and Postgres (Neon). Deploys to Vercel.

## Status

| Phase | Scope | State |
| --- | --- | --- |
| a | Data model, admin auth, teams and pools | ✅ |
| b | Pool schedule generation, court queues | ✅ |
| c | Score entry, standings, tiebreakers | ✅ |
| d | Swiss rounds, bracket seeding and display | ✅ |
| e | Public team, pool, and court views | ✅ |
| 1 | Divisions, fixed bracket slots, stream links, About page data | ✅ |
| 2 | Public site in the Otto layout (GT colors) | ⏳ |
| 3 | Admin restyle to match | ⏳ |
| 4 | Full tests and deploy guide | ⏳ |

## Requirements

- Node 20+
- pnpm (run `corepack enable` once to get it)
- A Postgres database: a free [Neon](https://neon.tech) project, or local Postgres

## Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. For Neon, use the **pooled** string (hostname contains `-pooler`). |
| `ADMIN_PASSWORD` | The shared organizer password for `/admin`. |
| `SESSION_SECRET` | Random string used to sign the admin cookie. Generate with `openssl rand -base64 32`. |

`.env*` files are git-ignored. Never commit them.

## Run locally

```bash
pnpm install
cp .env.example .env.local   # then edit it
pnpm db:migrate              # create tables
pnpm db:seed                 # optional: a 22-team demo tournament, made active
pnpm dev                     # http://localhost:3000
```

Other scripts:

```bash
pnpm test         # unit tests (pure engine logic + auth)
pnpm lint         # TypeScript type check
pnpm db:generate  # create a new migration after editing src/db/schema.ts
pnpm db:studio    # browse the database
pnpm db:seed --format pool-swiss-bracket   # demo with a Swiss stage
pnpm db:seed --no-schedule                 # demo without the pool schedule
pnpm db:seed --played 0                    # schedule only, no results (default: 3 rounds final, 4th live)
pnpm db:seed --played all                  # pool play done, first Gold (or Swiss) round played
pnpm db:seed --divisions                   # two divisions: Men's (22 teams, Courts 1–6), Women's (12, Courts 7–9)
```

## How scheduling works

- **Order within a pool:** full 3- and 4-team pools use the standard USAV order (top two seeds play last).
  Larger pools are ordered so teams rest as long as possible; 5- and 6-team pools have no back-to-backs.
- **Work teams:** never a team in the match, spread evenly, preferring a team that just played on that court.
- **Courts:** each pool gets its own court; extra pools follow on the least-busy courts.
- **Times:** each court is a queue. A match is estimated to start when the one before it ends, never before the
  stage start or a pinned "don't start before" time. Real start/end times take over once matches are played.
- **Conflicts:** double-booking (playing or working in two places at once) is an error. Switching courts with no
  break, or three matches in a row, is a warning. Back-to-back on the same court is listed separately as normal.
- **Hand edits:** the scheduler remembers where it put every match. Anything you move is marked "✋ Moved by
  hand" (and the badge clears if you put it back exactly). Bracket and Swiss matches carry a colored stage label,
  and a later-stage match queued ahead of earlier-stage matches on a court is a warning. "Undo" reverses the last
  hand edit (moves and Edit-dialog changes, up to 30 steps); "Reset to computed schedule" puts every moved match
  back and can itself be undone. Undo history is cleared when matches are added or removed (generating/clearing
  the schedule, creating/deleting a bracket, adding a Swiss round).

## How scoring and standings work

- **Score entry** (Scores tab): pick your court once (remembered on that phone), tap a match, type set scores
  (the cursor jumps after two digits), save as live or final. Unusual scores (25–24, a set below 25) ask
  "Save anyway?" instead of blocking, since point caps and time limits aren't enforced by the app.
- **Two organizers, one match:** saves carry a version number. If someone else saved first you see their
  scores and choose to keep theirs or overwrite.
- **Corrections:** editing a final match flags it "Updated" for the public site and records who changed what,
  when, and why on the Log tab.
- **Standings:** only final matches count. Tiebreakers run in the order set on the Settings tab. When a
  tiebreaker splits a tied group, any smaller group that's still tied starts over at the first tiebreaker, so
  head-to-head applies as soon as a tie is down to two teams. Every broken tie gets a plain-English note. A tie
  nothing can break is marked with * and the pool asks for a manual order.

## Divisions

- Off by default (Settings → "Several divisions"). Off, there is one division and no division picker anywhere.
- On, each division has a name, a short code shown on schedules ("M", "W"), and its usual courts. The admin
  tabs work on one division at a time: pick it with the chips under the tabs (remembered per browser).
- Courts are shared. Each division's pool schedule is generated separately on the courts you tick; if another
  division's pool play is already on a court, the new matches follow it. Bracket matches stay on the
  division's usual courts (or the courts its pool play used).
- Team CSV imports and the new-tournament paste accept a `division` column (name or code).

## How brackets and Swiss work

- **Brackets** (Brackets tab): pick the source (pool play or Swiss) and which places qualify, e.g. 1st–2nd from
  every pool for Gold, 3rd–4th for Silver. With "advance best next-place teams" on (Settings), add the best N
  teams from the next place.
- **Fixed slots (default):** every bracket line is tied to a finishing place, e.g. "1st Pool A" vs "2nd Pool C",
  so teams know where they go next before pool play ends (like AES/Otto). Slots are laid out so no first-round
  match pairs two teams from the same pool. Each line's slot can be changed by hand ("Tied to").
- **Ranked seeding (optional):** all 1st-place teams first, then 2nds, and so on. Within a place, teams from different pools are
  compared by match win %, then set %, then point ratio, so a team from a 3-team pool isn't penalized against
  one from a 4-team pool. Byes go to the top seeds. Every seed can be set by hand (picking a team that already
  holds a seed swaps the two).
- **Projected vs locked:** until a bracket's first match starts, its seeds follow live standings, so the
  bracket always shows the projected path. After that, seeds freeze; if standings change later (a pool
  correction), the tab lists the new seeds with an "Apply" button.
- **Corrections:** when a result changes, unplayed later matches update automatically. Matches already played
  with the old teams are flagged "Needs review" with two choices: clear scores and use the correct teams, or
  keep as played. Undoing the correction clears the flag on its own.
- **Times:** bracket matches go on whichever court frees up first; a match can't be estimated to start before
  its feeder matches end, and a later stage waits for the previous stage to finish.
- **Swiss:** after pools, every team plays N rounds against teams on the same record, avoiding rematches. One
  round is generated at a time once the previous round is final; odd counts get a bye (never twice for the
  same team). Brackets can be seeded from the Swiss standings.

## How the public site works

- **Pages** (no login), at `/<tournament-link-name>`: home (live now, my teams, recently corrected scores), Find my
  team (search + ★ follow, saved on that phone), team page (next match, full schedule incl. work duties, pool
  standings, bracket path with "if they win"), pools, courts (now/next per court + all-courts grid with
  filters), and brackets (round tabs on phones, Swiss standings and rounds).
- **Live updates without hammering the server:** each open page polls `/api/t/<slug>/rev` (a ~50-byte response,
  cached at the CDN for 5 s) every 12 s while the page is visible, slowing to 20–30 s when nothing changes and
  stopping when the phone is locked or the tab is hidden. Only when the revision changes does it download
  `/api/t/<slug>/snapshot?rev=N` (all public data, ~5 KB gzipped), which is cached forever per revision.
- **Times are re-estimated on the phone** every 30 s from the court queues, so a court that's running late
  shows later "~" times without anyone editing the schedule.
- **Staleness is obvious:** a bar at the top always says when the last change was and when the page last
  checked. It turns amber if updates fail or nothing has been confirmed for the "stale after" minutes set on
  Settings, and red when the phone is offline or much later.
- **Bracket times** follow stage dependencies: brackets fed by pool play start when pool play ends and run side
  by side (Gold and Silver interleave on courts); a Swiss-fed bracket shows "TBD" until every Swiss round is
  paired.

## Project layout

```
src/
  app/
    [slug]/              public event pages (phase e)
    admin/login/         organizer sign-in
    admin/(authed)/      all signed-in organizer screens
  engine/                pure, unit-tested tournament logic (no DB)
  db/                    Drizzle schema, client, queries
  lib/                   auth (signed cookie via Web Crypto), helpers
  proxy.ts               redirects signed-out visitors away from /admin
scripts/                 migrate and seed
drizzle/                 SQL migrations
```

Every write bumps `tournaments.revision`. Public pages will poll it to know when data changed.
