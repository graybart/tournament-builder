#!/usr/bin/env bash
# Start the whole tournament site locally with Docker. Run from the project folder:
#
#   ./start.sh              everything in Docker (database + site). Only needs Docker Desktop.
#   ./start.sh --local      database in Docker, site with your own Node + pnpm (faster reloads)
#   ./start.sh --seed       reload the demo tournament (Men's + Women's divisions) before starting
#   ./start.sh --seed-one   reload the demo as a single division
#   ./start.sh --stop       stop everything (your data is kept)
#   ./start.sh --reset      stop and DELETE all local data, then start fresh with the demo
#
# The first run loads the demo tournament automatically. Press Ctrl+C to stop the site.
set -euo pipefail
cd "$(dirname "$0")"

MODE=docker
SEED=auto
SEED_ARGS="--divisions"
RESET=0
URL="http://localhost:3000"
DB_URL_LOCAL="postgresql://postgres:postgres@localhost:54329/tourney"

for arg in "$@"; do
  case "$arg" in
    --local) MODE=local ;;
    --seed) SEED=1 ;;
    --seed-one) SEED=1; SEED_ARGS="" ;;
    --reset) RESET=1; SEED=1 ;;
    --stop) MODE=stop ;;
    -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)"; exit 1 ;;
  esac
done

say() { printf '\n\033[1;34m▸ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# ---- Docker checks ----
command -v docker >/dev/null 2>&1 || die "Docker isn't installed. Get Docker Desktop: https://www.docker.com/products/docker-desktop/ — then run ./start.sh again."
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname)" = "Darwin" ]; then
    say "Starting Docker Desktop…"
    open -a Docker || true
    for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
  fi
  docker info >/dev/null 2>&1 || die "Docker isn't running. Open Docker Desktop, wait for it to say it's running, then try again."
fi
docker compose version >/dev/null 2>&1 || die "This needs Docker Compose v2 (included with Docker Desktop). Update Docker Desktop."

if [ "$MODE" = "stop" ]; then
  say "Stopping…"
  docker compose stop
  echo "Stopped. Your data is kept; ./start.sh starts it again."
  exit 0
fi

if [ "$RESET" = "1" ]; then
  printf '\nThis deletes ALL local tournaments and scores. Type "yes" to continue: '
  read -r answer
  [ "$answer" = "yes" ] || die "Cancelled."
  docker compose down -v --remove-orphans
fi

# ---- Settings file (.env.local) ----
# Keeps your admin password and session secret between runs. The database address is always
# set by this script, so an old or placeholder DATABASE_URL in the file doesn't matter here.
env_get() { [ -f .env.local ] && grep -E "^$1=" .env.local | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }
ADMIN_PASSWORD="$(env_get ADMIN_PASSWORD)"
SESSION_SECRET="$(env_get SESSION_SECRET)"
if [ -z "$ADMIN_PASSWORD" ] || [ "$ADMIN_PASSWORD" = "change-me" ]; then ADMIN_PASSWORD="letmein"; fi
if [ -z "$SESSION_SECRET" ] || [ "${#SESSION_SECRET}" -lt 16 ] || [ "$SESSION_SECRET" = "replace-with-a-long-random-string" ]; then
  SESSION_SECRET="$(openssl rand -base64 32 2>/dev/null || date +%s%N | shasum | cut -c1-40)"
fi
if [ -f .env.local ] && ! grep -q "localhost:54329" .env.local; then
  cp .env.local .env.local.bak
  echo "(Saved your previous .env.local as .env.local.bak)"
fi
cat > .env.local <<EOF
# Written by start.sh for local development. Safe to edit ADMIN_PASSWORD.
DATABASE_URL=$DB_URL_LOCAL
ADMIN_PASSWORD=$ADMIN_PASSWORD
SESSION_SECRET=$SESSION_SECRET
EOF
export ADMIN_PASSWORD SESSION_SECRET

# ---- Port check ----
if command -v lsof >/dev/null 2>&1 && lsof -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  if ! docker compose ps --status running app 2>/dev/null | grep -q app; then
    die "Something else is already using port 3000 (maybe an old 'pnpm dev' in another window). Stop it with Ctrl+C there, then run ./start.sh again."
  fi
fi

# ---- Database ----
say "Starting the database…"
docker compose up -d --wait db

if [ "$SEED" = "auto" ]; then
  count="$(docker compose exec -T db psql -U postgres -d tourney -tAc 'select count(*) from tournaments' 2>/dev/null | tr -d '[:space:]' || true)"
  if [ -z "$count" ] || [ "$count" = "0" ]; then SEED=1; echo "Empty database: the demo tournament will be loaded."; else SEED=0; fi
fi

# Open the browser once the site answers.
open_when_ready() {
  for _ in $(seq 1 300); do
    if curl -fsS -o /dev/null "$URL/admin/login" 2>/dev/null; then
      printf '\n\033[1;32m✓ Ready: %s   (admin: %s/admin, password: %s)\033[0m\n\n' "$URL" "$URL" "$ADMIN_PASSWORD"
      if command -v open >/dev/null 2>&1; then open "$URL"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1; fi
      return
    fi
    sleep 2
  done
}
open_when_ready &
OPENER=$!
trap 'kill $OPENER 2>/dev/null || true' EXIT

if [ "$MODE" = "docker" ]; then
  say "Starting the site in Docker (the first run installs packages, which takes a few minutes)…"
  echo "Press Ctrl+C to stop."
  SEED="$SEED" SEED_ARGS="$SEED_ARGS" docker compose up --attach app app
else
  command -v pnpm >/dev/null 2>&1 || die "--local needs pnpm (npm install -g pnpm). Or run ./start.sh without --local to use Docker for everything."
  export DATABASE_URL="$DB_URL_LOCAL"
  say "Installing packages…"
  pnpm install
  say "Updating the database…"
  pnpm db:migrate
  if [ "$SEED" = "1" ]; then
    say "Loading the demo tournament…"
    # shellcheck disable=SC2086
    pnpm db:seed $SEED_ARGS
  fi
  say "Starting the site… (Ctrl+C to stop; the database keeps running — ./start.sh --stop stops it)"
  pnpm dev
fi
