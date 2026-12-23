# GT TournamentBuilder

GT TournamentBuilder runs club volleyball tournaments: live schedules, pool standings, Swiss rounds and
brackets for viewers, plus the organizers' tools (Format Builder, schedule, scoring, live scoreboards). Built with Next.js (App Router),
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
| 2 | Public site in the Otto layout (GT colors) | ✅ |
| 3 | Admin restyle to match | ✅ |
| 4 | Full tests and deploy guide | ✅ |

## Requirements

- Node 20+
- pnpm: `npm install -g pnpm` (or `brew install pnpm` on a Mac)
- A Postgres database: a free [Neon](https://neon.tech) project, or local Postgres

## Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. For Neon, use the **pooled** string (hostname contains `-pooler`). |
| `ADMIN_PASSWORD` | The **setup password**: used once, on a site with no accounts yet, to create the first owner account. |
| `SESSION_SECRET` | Random string used to sign sign-in cookies. Generate with `openssl rand -base64 32`. |

`.env*` files are git-ignored. Never commit them.

## Run locally — the easy way (Docker)

Needs only [Docker Desktop](https://www.docker.com/products/docker-desktop/) (no Node, pnpm or database setup).

```bash
git clone https://github.com/graybart/tournament-builder.git
cd tournament-builder
./start.sh
```

The first run downloads everything, creates the database, loads a demo tournament (Men's and Women's
divisions), and opens http://localhost:3000. Admin is http://localhost:3000/admin: the first visit asks for
the setup password `letmein` (`ADMIN_PASSWORD` in `.env.local`) and has you create your owner account. Ctrl+C stops it; your data is kept for next time.

```bash
./start.sh --seed       # reload the demo tournament (--seed-one for a single division)
./start.sh --local      # database in Docker, site with your own Node + pnpm (faster reloads)
./start.sh --stop       # stop the database too
./start.sh --reset      # delete all local data and start over
```

## Run locally — by hand

```bash
pnpm install
cp .env.example .env.local   # then edit it
pnpm db:migrate              # create tables
pnpm db:seed                 # optional: a 22-team demo tournament, made active
pnpm dev                     # http://localhost:3000
```

Other scripts:

```bash
pnpm test         # unit tests (see Testing below)
pnpm lint         # TypeScript type check
pnpm smoke        # check a running site: every public page, the live API, admin lock
pnpm db:generate  # create a new migration after editing src/db/schema.ts
pnpm db:studio    # browse the database
pnpm db:seed --format pool-swiss-bracket   # demo with a Swiss stage
pnpm db:seed --no-schedule                 # demo without the pool schedule
pnpm db:seed --played 0                    # schedule only, no results (default: 3 rounds final, 4th live)
pnpm db:seed --played all                  # pool play done, first Gold (or Swiss) round played
pnpm db:seed --divisions                   # two divisions: Men's (22 teams, Courts 1–6), Women's (12, Courts 7–9)
```

Teams tab: a team whose club doesn't match its name (e.g. "Auburn A" under club "Anderson" while the
other Auburn teams are under "Auburn") gets a "Check the club" hint with a one-click fix, and the import
message lists them.

## How scheduling works

- **Order within a pool:** full 3- and 4-team pools use the standard USAV order (top two seeds play last).
  Larger pools are ordered so teams rest as long as possible; 5- and 6-team pools have no back-to-backs.
- **Work teams:** never a team in the match, spread evenly, preferring a team that just played on that court.
- **Courts:** each pool gets its own court; extra pools follow on the least-busy courts.
- **Times:** each court is a queue. A match is estimated to start when the one before it ends, never before the
  stage start or a pinned "don't start before" time. Real start/end times take over once matches are played,
  unless a real start is more than 3 hours from the plan (scores entered while testing), which is ignored.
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

## Formats (the Format Builder)

The admin tabs are Settings, Teams, Format Builder, Schedule, Scores (with the edit Log) and
Boards. Everything about a division's format lives in the Format Builder: click a stage to set
it up (**Setup**: who's in it, pools by snake or by hand, courts, times, scoring, refs) and, once
built, to run it (**Live**: Swiss draws, pool standings and ties, bracket lines set by hand,
matches to review). A banner lists stages that need you (e.g. "Round 2 is ready to draw").

The format builder describes a division's day as a **plan**: rounds of the day, each holding
stages (pools, a Swiss, or brackets). Every team slot says where its team comes from: a division
seed, a pool finish, a cross-pool pick ("Best pool winner", "2nd-best 3rd-place team"), a Swiss rank, the winner/loser of a match,
or a fixed team. Three views edit the same plan, and you can switch at any time:

- **Rounds** (AES-style): cards per round; click a stage to edit it in a side panel.
- **Flow**: boxes per round with arrows showing how many teams move where; drag a box to another round.
- **Grid**: every match the plan will create, sorted by time, with times, courts, labels and refs editable in place.

**Save draft** keeps the plan; **Build schedule** replaces the division's stages and unplayed matches
with it (refused once anything is scored). Checks flag problems as you go, for example a seed used
twice or teams whose day ends early.

- **Swiss is a stage type:**
  - round 1 is the top half vs the bottom half (or 1v2, 3v4…), split into waves;
  - each later round is a **draw** within W-L groups. Each wave can name the group it plays (2A = 0-1, 2B = 1-0), otherwise groups fill waves fewest wins first. Each round can have its own scoring;
  - wave refs can be set per match from any source, including earlier Swiss matches ("Loser of 1A match 2"), or as "same court slot of an earlier wave";
  - teams can stop after N losses, and the final order can be tiered (wins×10, +1 for the top group of the last round);
  - live draws run below the builder: **Draw**, edit pairs to match the physical draw or re-draw a group, then **Publish**.
- **Brackets:**
  - any line source, plus a play-in option (play only the first N rounds);
  - per-round scoring and per-round times and courts, with overrides per match;
  - a **rematch guard** moves the lines you pick with the fewest moves, so first-round opponents haven't met before (or weren't in the same pool).
- **Scoring options:** "start at" (e.g. 4-4; enter totals) and a cap (e.g. 29).
- **Match length:** each match has its own expected minutes for time estimates. Set it per stage, per Swiss or bracket round, or per match in the builder (or on a match's Edit dialog on the Schedule tab); anything unset uses the site default (Settings → Public site).
- **Timing:** a bracket waits only for the matches that decide its lines. With elimination, a Swiss's bottom places (e.g. 13th–16th of 16 at 2 losses) are settled once those teams are out, so a play-in using them can run alongside the last Swiss round.

- **Templates:** **Templates → Save this plan as a template** keeps a plan under a name ("GT Classic") to
  load in a later tournament. Specific teams are saved as their seeds and courts are kept by position
  (court 3 stays the third court). Loading one replaces the draft; nothing changes until you build.
- **Match numbers:** building numbers the whole day in time order (then court order) and holds numbers
  for Swiss rounds that aren't drawn yet, at their planned wave times, so a draw drops into its slots
  without renumbering. Once anything is scored, rebuilding leaves numbers alone.
- **No projected matchups:** a bracket line or work slot gets its team only once the results behind it
  are final. Until then it shows what it waits on: "Winner of M39", "Loser of M12", "3rd Swiss",
  "1st Pool X". Swiss rounds not drawn yet show at their held numbers, times and courts as
  "Swiss 1-1 TBD" (admin Schedule tab and public site) and fill in when the draw is published.
- **Starting over:** if the builder is locked by a score, the warning names the match. If built stages
  aren't part of the plan, a banner lists them and offers **Start division over** (type RESET), which
  deletes the division's Swiss, bracket and pool matches, scores included, and keeps the draft plan.

Seed a demo built from a GT Classic plan: `pnpm db:seed --format gt-classic` (Swiss round 1 played, draw 1 ready).
Add `--played all` to play out the whole day.

## Advanced features: stream links and live scoreboards

Both are off by default. Turn them on per tournament under **Settings → Advanced features**. Turning
either on adds an **Advanced Features** tab with a card per court holding whichever are on:

- **Stream link:** viewers get a Watch button and the Online Streaming page.
- **Live scoreboard**, from either source:
  - **Another scoring app's live page:** paste the iPhone *Scoreboard* app's Live Display code
    (e.g. `JG34KGN3`) or link, or any other app's live-score link. Viewers get a **Live score**
    button on the court page and in each match's menu. The app allows about 20 screens per code,
    so viewers open it in a new tab rather than as an embed. The admin card has an on-demand preview.
  - **The court scoreboards, through the USB hub:** see below.

Turning a feature off hides it from viewers and keeps the setup for later.

### Live scoring from the court scoreboards (USB hub)

Each court's Daktronics console has an ESP32 unit that sends the score over ESP-NOW to a hub ESP32,
which plugs into the scorer's-desk laptop over USB (115200 baud). That is the only way live scores
come in: there's no device key or public endpoint for scores.

- **Setup:** each court's **Hub court #** (the number its unit reports) starts as the court's own
  number ("Court 3" → 3, else its position) and can be changed or cleared on the Advanced Features tab.
  Then open **Advanced Features → Open Hub** in Chrome or Edge on the laptop and click **Connect
  hub**. The page reconnects by itself after a replug or reload (Web Serial). Other browsers get a
  message instead.
- **Debug:** the collapsed **Debug** section at the bottom of the Hub page holds the hub commands
  (`info`, `stats`, `help`, and a box for any other command) and the raw log, so nothing gets sent by
  accident.
- **Path of a score:** the hub page reads the serial lines (`src/lib/hub/serial.ts`, `protocol.ts`).
  It posts court messages to `POST /api/admin/t/<tid>/hub`, which needs a signed-in director.
  - Score messages go immediately (batched every 0.5 s).
  - Heartbeats go at most every 5 s per court, and only refresh "last heard" and fill gaps.
- **No double counting:** each score is stored once per (court, boot, seq). A `reboot` starts a new
  boot, so seq numbers can start over. The history lives in `court_score_events`, attached to a match,
  and is pruned a day after the match is final.
- **Sets:** the console's set number and sets-won are never trusted.
  - `src/engine/setInference.ts` replays the score history against the match's format (targets,
    win-by and cap per set, best-of or fixed sets).
  - A set ends when a team reaches the target with the lead and the score then drops back toward
    0–0. A one- or two-point drop is a correction.
  - If points keep counting after a set has ended, the console wasn't reset: the next set is
    counted from there and flagged.
  - Raw console values and derived sets are both kept on the court's board (`court_boards`).
- **Which match:** a court scores the match that's live on it, else the first unplayed one. When
  a match is over and the console is reset, new points go to the next match. On the Hub page the
  director can:
  - pick another match, optionally moving the recorded points with it (for a match started early
    or late)
  - set which team was HOME **per set**: HOME/GUEST follow the end of the court, and teams may or
    may not change ends between sets. Press **Switch** on a set when the teams changed ends; later
    sets follow it until switched again. Stored on the match (`matches.home_sides`), used for the
    viewers' live score and to pre-fill Confirm result.
  - go back to automatic
- **Auto-live:** with **Settings → Start matches from the scoreboard** on (the default; shown once
  live scoreboards are on), a match is marked Live at its first point played. When sets start at 4-4,
  tapping the console from 0-0 up to 4-4 doesn't count: the match goes Live at the first point after
  that. Results are **never** finalized automatically.
- **Starting score:** a format's **Sets start at** (e.g. 4 for 4-4). A best-of-3's deciding set starts at
  0-0 unless "the deciding set also starts at 4-4" is checked. Scores are always entered as totals.
  The match page, the live scoreboard and the report form show it.
- **One computer at a time:** the page with the hub connected checks in every few seconds. Anyone else
  opening the Hub page sees "Connected on another computer logged in as …" with that computer's
  hub details, and the same live courts (signal, console score, match being scored). Admins can
  **Kick them out**: that page lets go of the hub within seconds and says who disconnected it. A
  page that closes lets go at once; one that goes silent is released after 20 seconds.
- **Hub-only accounts:** add one under Settings → People → Hub only for a spare computer at the desk.
  It signs in straight to `/report/<link>/hub` and keeps the hub connected. It sees everything but
  can't change scores, which match a court scores, sides, results or device commands. Admins still
  use the full Hub page.
- **Confirm result:** when a match is over on the scoreboard, the Hub page (and a banner on the
  Scores tab) offers a pre-filled, editable result. Confirming saves it like any score entry.
- **Notifications** (all tournaments, not just scoreboards): the bell next to the tournament name
  lists what needs the director and pops up new items; it polls every 5 s (`src/db/notifications.ts`).
  Each links to where to fix it and can be dismissed.
  - Scoreboards: a reset without SET +1 or sets-won not updated; a console not reset after a set,
    or reset mid-set; points after the match was over; a next match started before the last one
    was confirmed; a hub court number with no court; a live match's court silent for a minute.
  - Swiss: a round is ready to draw, or a draw is waiting to be published.
  - Matches: a live match 10+ minutes past its expected end (report the score or check the court).
  - Courts: a court idle 10+ minutes after its last match while the next one hasn't started.
- **Viewers:** matches being scored show a **LIVE** score on the court, schedule and team pages
  (team A first). A court not heard from for 15 s shows as not live.
  - While any scoreboard is reporting, the scores ride along with the page's normal update poll,
    every 3 s and cached at Vercel for 2 s, so each phone makes one request, not two.
  - Rough budget: 100 phones × 1 request / 3 s × 8 h ≈ 1 million requests a day. Check your
    Vercel usage page if crowds are large.

## Accounts and score reporting

Everyone signs in with their own username and password at `/admin/login`.

- **Owner:** everything, including adding and removing owners and site admins. The first visit to a new
  site creates the owner: enter the setup password (`ADMIN_PASSWORD`) and pick your username and password.
  After that `ADMIN_PASSWORD` isn't used for anything.
- **Site admin:** runs every tournament, creates tournaments, adds tournament admins.
- **Tournament admin:** runs only the tournaments they're added to (no new tournaments, no deleting, no
  site-wide settings).
- **Scorer:** belongs to one tournament and can only report its scores.
- **Hub only:** belongs to one tournament and can only run its live scoring hub page.

Owners and site admins manage accounts under **Accounts** (header). Each tournament's **Settings → People**
lists its tournament admins (site admins add or remove them) and its scorers (any of its admins can add,
turn off, reset or remove them). Anyone changes their own name and password under **My account**. Nobody's
password is ever shown; a forgotten one is replaced by an admin, which also signs that person out.

**Settings → Score reporting** picks one way for people besides admins to report final scores:

- **Admins and scorer accounts:** scorers (Settings → People) sign in and report on the report page. To
  keep reporting to admins only, don't add scorers. Toggle: scorer submissions need admin approval.
- **Anyone with the scoring password:** they sign in on the report page with their name and the password.
  Toggle: needs approval. Any admin can show the password (eye button) or change it; changing it signs out
  everyone using the old one.
- **Per-match QR links:** every match gets a secret link (`/r/…`) for a QR code on its score sheet; it
  reports that one match. Toggles: require the QR password (its own password, shown and changed the same
  way), and needs approval. Scores → **Match links** lists them (copy, CSV download, or **New links** to
  cancel the old ones).

Scores that need approval wait in a box at the top of the Scores tab (and in the bell) until an admin
approves or rejects them. The scoring and QR passwords are stored encrypted with `SESSION_SECRET` so admins
can view them; changing `SESSION_SECRET` means setting them again.

The report page is `/report/<tournament-link-name>` (or `/report`, which lists live tournaments that take
reports): a phone-friendly list of matches still needing a score, then one row of boxes per set with the same
checks as the admin score dialog. Reporters can't change a score that's already final; admins correct it on
the Scores tab. The edit log shows who reported each score and how ("Pat (reporting password)",
"Grady (approved Pat's report)").

## Admin safeguards

- **Unsaved changes:** on Settings (and the Advanced Features fields, Teams and the Tournament
  Builder), a save button stays grey until something changes, then turns primary with an
  **Unsaved changes** tag. Each changed field gets an **Unsaved** tag. Leaving the page with
  unsaved edits (a link, reload or closing the tab) asks first (`src/components/admin/DirtyForm.tsx`).
- **Event-day lock:** **Settings → Event-day lock** blocks changes to the schedule, Tournament
  Builder, teams, courts, divisions and event settings, and deleting the tournament. Score
  reporting, Swiss draws, bracket lines, scoreboard (hub) overrides, the public site, home page
  and advanced features still work. A banner shows on every admin tab while it's on.

## Interface (shadcn/ui)

The whole interface — public site and admin — is built from [shadcn/ui](https://ui.shadcn.com) components
(Radix primitives styled with Tailwind) in `src/components/ui/`, themed in `src/app/globals.css` with Georgia
Tech navy and gold. It follows the phone's or computer's light/dark setting automatically.

- Colors are theme tokens (`bg-primary`, `text-muted-foreground`, `bg-gold-soft`, `bg-live`…), so changing a
  value in `globals.css` restyles everything, in both light and dark.
- `components.json` is set up, so on your own computer you can add more components with
  `pnpm dlx shadcn@latest add <component>` (e.g. `tooltip`, `popover`).
- Lists of choices that phones handle best (division, court, team pickers) use the native-select component;
  confirmations use alert dialogs; quick results (schedule moves, manual standings) appear as toasts.

## How the public site works

Laid out like Otto/AES, in Georgia Tech navy and gold, at `/<tournament-link-name>` (no login). A tab bar
at the bottom of the screen:

- **Home:** blocks the organizer arranges under **Settings → Home page** (move up/down, hide, add):
  - **Favorites**: teams starred on that phone (an empty block explains how to add them)
  - **Search**: teams, clubs, courts ("3", "court 3"), match numbers ("12", "M12", "PI2") and pools
  - **Live matches**: a grid of matches in progress with their live score
  - **Event info**: logo, dates, venue map link, and the About text (or the block's own text)
  - **Streams**: court streams, when stream links are on
  - **Custom blocks**: your own text. Text is **Markdown**; **Advanced mode** takes HTML + CSS,
    shown in a sandboxed frame where scripts can't run. **Add sponsors block** (or **Insert sponsor
    logo template** in advanced mode) starts a grid of sponsor logos to fill in. An old built-in
    sponsors block turns into one of these automatically.
  - Blocks fold away (Event info folds only its details; the name, dates and venue stay). Per block,
    the organizer chooses whether it can fold and whether it starts folded; each visitor's browser
    remembers what they opened or folded.
- **Teams:** search; clubs expand to their teams; each team card shows its division, pool and
  place, record (match W-L, sets, point %), and when it next plays and works. Tap a team for its schedule
  inline (the team's name stays pinned while you scroll), or star a whole club.
- **Divisions** (called **Schedule** when there's only one division): rounds ("R1 Pools", "R2 Brackets");
  a card per pool or bracket with start time, format, courts and standings (folded at first; **Show / Hide all standings**);
  plus Teams and Standings tabs.
  Standings show every team's record and its final place once the brackets finish.
- **Pool page:** standings (match W-L, set W-L, point %), schedule with work teams in time order (played
  matches on top, tinted, with their set scores), and **Future**:
  where 1st, 2nd, 3rd… go next — with fixed bracket slots that's the actual match, time, court and opponent.
  Each section collapses (or **Expand all / Collapse all**), and a drop-down at the top jumps to any
  schedule in the division: every pool, the Swiss, play-ins and brackets.
- **Bracket page:** a tree with connecting lines, scrolling sideways, a "Show set scores" toggle, full screen, and
  the same schedule drop-down. Lines show what they wait on ("Winner of M39", "3rd Swiss") until decided.
- **Match page** (`/<link>/matches/<id>`; tap any match, or ⋮ → Match details): the live scoreboard
  in large type while it's on court, or the set scores; court, scheduled/started/ended times and length,
  when the result was finalized (and corrected), work team, format, and its pool or bracket.
- **Grid:** courts down the side, time across the top, each match placed at its time. Filter by day,
  division or team; zoom between 15- and 45-minute columns; a red line marks now. Each match's ⋮ menu links
  to the teams, its pool or bracket, the court, and the stream when there is one.
- The old **Favorites** and **More** tabs now live on Home (their links redirect there). The event name in
  the header goes Home; About Event and Online Streaming pages still exist and are linked from it.

Behind the scenes:

- **Live updates without hammering the server:** each open page polls `/api/t/<slug>/rev` (a ~50-byte response,
  cached at the CDN for 5 s) every 12 s while the page is visible, slowing to 20–30 s when nothing changes and
  stopping when the phone is locked or the tab is hidden. Only when the revision changes does it download
  `/api/t/<slug>/snapshot?rev=N` (all public data), which is cached forever per revision.
- **Times are re-estimated on the phone** every 30 s from the court queues, so a court that's running late
  shows later "~" times without anyone editing the schedule.
- **Staleness is obvious:** the header shows a green "Live" dot. If updates fail or nothing has been confirmed
  for the "stale after" minutes set on Settings, an amber bar appears; red when the phone is offline.

## Testing

```bash
pnpm test                 # ~125 unit tests: engine, public views, bracket layout, auth, time zones
pnpm lint                 # type check
pnpm smoke                # against http://localhost:3000 (run `pnpm build && pnpm start` first)
pnpm smoke https://your-app.vercel.app   # after a deploy
```

**Database tests** run the real scheduling, scoring and bracket code against Postgres. They're skipped unless
you point them at a throwaway database (never the real one — they create and roll back data):

```bash
createdb tourney_test     # or make a separate Neon branch
TEST_DATABASE_URL=postgresql://localhost:5432/tourney_test pnpm test
```

They cover: two divisions kept on their own courts with no double-bookings, a second division queued after the
first on shared courts, fixed bracket slots (no same-pool first-round matches; lines fill from final pool
standings), and score corrections moving teams in a bracket that hasn't started.

**Before an event**, a good dress rehearsal is `pnpm db:seed --divisions --played 3` locally (or on a Neon
branch), then walk the public site on your phone while entering scores from a laptop.

## Deploying (Vercel + Neon)

One-time setup:

1. **Database:** in [Neon](https://console.neon.tech), create a project. On the project dashboard click
   **Connect**, turn on **Connection pooling**, and copy the connection string (its host contains `-pooler`).
2. **Create the tables in Neon** from your computer: put that string in `.env.local` as `DATABASE_URL`, then
   run `pnpm db:migrate`. (Optional: `pnpm db:seed --divisions` to try it with demo data. Delete the demo in
   Admin before the real event, or just make your real tournament active.)
3. **Vercel:** at [vercel.com/new](https://vercel.com/new), import the GitHub repo. Framework: Next.js (detected).
   Before deploying, add three **Environment Variables**: `DATABASE_URL` (the pooled Neon string),
   `ADMIN_PASSWORD` (the one-time setup password), and `SESSION_SECRET` (`openssl rand -base64 32`). Click **Deploy**.
4. **Check it:** `pnpm smoke https://<your-project>.vercel.app`, then open `/admin`, create your owner account, and create or
   activate your tournament. The public link is `https://<your-project>.vercel.app/` (it goes to the active
   tournament).

Updating later:

- Pushing to `main` redeploys automatically.
- **When a change includes a new file in `drizzle/`** (a database migration), run `pnpm db:migrate` against
  Neon (with the Neon `DATABASE_URL` in `.env.local`) **before** pushing, so the new code finds the new columns.
  Migrations only add things, so the old site keeps working in the meantime.
- Changing `SESSION_SECRET` signs everyone out (admins, scorers and reporters).
- **Name and icons:** admin, sign-in and score-reporting pages say **GT TournamentBuilder** and use the
  gold "GT" tab icon (`src/lib/brand.ts`). Public tournament pages carry the
  event's name and icon (its logo, or its first letter on gold, written into the page so browsers can't mix it up with the admin icon; `/favicon.ico` is the live tournament's too); the app's name appears only in small print
  (the About page and the bottom of Home).
- **Upgrading from the shared password:** after migration `0014_accounts`, `/admin/login` asks for the old
  `ADMIN_PASSWORD` once to create your owner account; then add everyone else under **Accounts**.

Event day:

- Settings → **Stale after** controls when phones show the amber "having trouble updating" bar.
- Neon keeps a short restore history (longer on paid plans): if something goes badly wrong, the **Restore** page in the Neon console can roll
  the database back to a moment before the mistake (it restores everything, so use it as a last resort — the
  Schedule tab's Undo and the score Log are the everyday fixes).
- Venue wifi struggles with hundreds of phones: pages are small and data is cached at Vercel's edge, so the
  database sees only a few requests every 5 seconds no matter how many people are watching.

## Project layout

```
src/
  app/
    [slug]/              public event pages (Home, Teams, Divisions, Grid…)
    api/t/[slug]/        live-update endpoints (rev, snapshot)
    admin/login/         organizer sign-in
    admin/(authed)/      all signed-in organizer screens
  engine/                pure, unit-tested tournament logic (no DB)
  db/                    Drizzle schema, client, queries
  components/public/     public site UI (client components fed by one live snapshot)
  lib/                   auth (signed cookie via Web Crypto), public view helpers, bracket layout
  proxy.ts               redirects signed-out visitors away from /admin
scripts/                 migrate, seed, smoke test
drizzle/                 SQL migrations
```

Every write bumps `tournaments.revision`; public pages poll it to know when data changed.

## Live tournaments and site settings

Any number of tournaments can be live at once; each has its own link (`/<link name>`). The public
home page goes straight to the only live tournament, or lists them when several are live. Toggle
it with **Make live** / **Take off home page** on the tournament list or in a tournament's header.

Settings → **Public site** holds the tournament's link name and logo, plus two site-wide settings
that apply to every tournament: the stale-page warning and the default minutes per match.
