# Tournament Builder

Live schedules, pool standings, and brackets for club volleyball tournaments. Built with Next.js (App Router),
TypeScript, Tailwind, Drizzle ORM, and Postgres (Neon). Deploys to Vercel.

## Status

| Phase | Scope | State |
| --- | --- | --- |
| a | Data model, admin auth, teams and pools | ✅ |
| b | Pool schedule generation, court queues | ✅ |
| c | Score entry, standings, tiebreakers | ⏳ |
| d | Swiss rounds, bracket seeding and display | ⏳ |
| e | Public team, pool, and court views | ⏳ |
| f | Full tests and deploy guide | ⏳ |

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
