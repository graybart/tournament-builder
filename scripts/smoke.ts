/**
 * Smoke test a running site (local or deployed): every public page loads, the live-update API
 * answers, and the organizer area is locked.
 *
 *   pnpm smoke                                  # http://localhost:3000, active tournament
 *   pnpm smoke https://your-app.vercel.app
 *
 * Exits non-zero if anything fails. Read-only: it never signs in or changes data.
 */
export {};

interface Snap {
  rev: number;
  divisions: { id: number }[];
  pools: { id: number }[];
  stages: { id: number; type: string }[];
  teams: { id: number }[];
  courts: { id: number }[];
}

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
let failures = 0;

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✗ ${name}: ${(e as Error).message}`);
  }
}

async function get(path: string, init?: RequestInit) {
  return fetch(base + path, { redirect: "manual", ...init });
}

function expectStatus(r: Response, ...ok: number[]) {
  if (!ok.includes(r.status)) throw new Error(`HTTP ${r.status}`);
}

console.log(`Smoke testing ${base}`);

// Find a live tournament: the home page redirects to the only one, or lists several.
const home = await get("/");
let loc = home.headers.get("location");
if (!loc && home.status === 200) {
  const html = await home.text();
  const m = html.match(/<li[^>]*>\s*<div[^>]*>\s*<a[^>]*href="\/([a-z0-9-]+)"/) ?? html.match(/href="\/([a-z0-9-]+)"[^>]*class="group/);
  if (m) loc = `/${m[1]}`;
}
if (!loc) {
  console.log("  ! No live tournament (home page didn't redirect or list one). Make one live in /admin and re-run.");
  process.exit(1);
}
const slug = new URL(loc, base).pathname.split("/")[1]!;
console.log(`  live tournament: ${slug}`);

const got: { snap: Snap | null } = { snap: null };

await check("revision endpoint", async () => {
  const r = await get(`/api/t/${slug}/rev?b=1`);
  expectStatus(r, 200);
  const j = (await r.json()) as { rev: number };
  if (typeof j.rev !== "number") throw new Error("no rev");
  if (!/s-maxage/.test(r.headers.get("cache-control") ?? "")) throw new Error("not CDN-cacheable");
});

await check("snapshot endpoint", async () => {
  const r = await get(`/api/t/${slug}/snapshot`);
  expectStatus(r, 200);
  got.snap = (await r.json()) as Snap;
  if (!got.snap?.teams) throw new Error("snapshot has no teams");
});

const pages = ["", "/teams", "/favorites", "/divisions", "/grid", "/more", "/about", "/streams"];
if (got.snap) {
  const s = got.snap;
  if (s.divisions[0]) pages.push(`/divisions/${s.divisions[0].id}`, `/divisions/${s.divisions[0].id}?tab=standings`);
  if (s.pools[0]) pages.push(`/pools/${s.pools[0].id}`);
  const bracket = s.stages.find((x) => x.type !== "pool");
  if (bracket) pages.push(`/brackets/${bracket.id}`);
  if (s.teams[0]) pages.push(`/teams/${s.teams[0].id}`);
  if (s.courts[0]) pages.push(`/courts/${s.courts[0].id}`);
}
for (const p of pages) {
  await check(`page /${slug}${p}`, async () => {
    const r = await get(`/${slug}${p}`);
    expectStatus(r, 200, 307, 308);
    if (r.status === 200 && !(await r.text()).includes("</html>")) throw new Error("incomplete page");
  });
}

await check("organizer pages need sign-in", async () => {
  const r = await get("/admin");
  expectStatus(r, 307, 308);
  if (!(r.headers.get("location") ?? "").includes("/admin/login")) throw new Error(`redirected to ${r.headers.get("location")}`);
});
await check("sign-in page loads", async () => expectStatus(await get("/admin/login"), 200));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
