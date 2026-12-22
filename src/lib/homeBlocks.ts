// The public home page is a list of blocks the organizer can reorder, hide and edit
// (Settings → Home page). Pure helpers shared by the admin editor and the public site.

export type HomeBlockType = "favorites" | "search" | "live" | "event" | "sponsors" | "streams" | "custom";

/** Text for a block: Markdown (the usual), or HTML + CSS in advanced mode (shown sandboxed, no scripts). */
export interface BlockContent {
  format: "markdown" | "html";
  body: string;
}

export interface Sponsor {
  name: string;
  logoUrl: string;
  url: string;
}

export interface HomeBlock {
  /** Stable id: the type for built-in blocks, "custom-…" for custom ones. */
  id: string;
  type: HomeBlockType;
  /** Heading shown above the block (built-in blocks have a default). */
  title?: string;
  hidden?: boolean;
  /** Event info (replaces the About text when set), sponsors (shown under the logos) and custom blocks. */
  content?: BlockContent;
  /** Sponsors block: logos with links. */
  sponsors?: Sponsor[];
}

export const BLOCK_LABEL: Record<HomeBlockType, string> = {
  favorites: "Favorites",
  search: "Search",
  live: "Live matches",
  event: "Event info",
  sponsors: "Sponsors",
  streams: "Streams",
  custom: "Custom block",
};

export const BLOCK_HELP: Record<HomeBlockType, string> = {
  favorites: "Teams this viewer starred, with their next matches.",
  search: "Find a team, club, court, match number or pool.",
  live: "Every match in progress, with its score.",
  event: "Dates, venue and your event information.",
  sponsors: "Sponsor logos and links.",
  streams: "Links to court streams (when stream links are on).",
  custom: "Your own text, in Markdown or HTML.",
};

/** The default layout: favorites first, then search, live matches, event info, sponsors, streams. */
export const DEFAULT_HOME: HomeBlock[] = [
  { id: "favorites", type: "favorites" },
  { id: "search", type: "search" },
  { id: "live", type: "live" },
  { id: "event", type: "event" },
  { id: "sponsors", type: "sponsors", sponsors: [] },
  { id: "streams", type: "streams" },
];

const BUILT_IN = new Set<HomeBlockType>(["favorites", "search", "live", "event", "sponsors", "streams"]);
const MAX_BODY = 50_000;

const cleanUrl = (u: unknown) => {
  const s = String(u ?? "").trim().slice(0, 500);
  if (!s) return "";
  try {
    const p = new URL(s);
    return p.protocol === "https:" || p.protocol === "http:" ? p.toString() : "";
  } catch {
    return "";
  }
};

/**
 * A saved layout made safe and complete: unknown or duplicate blocks dropped, every built-in
 * block present (missing ones are added at the end, so new block types appear for old events),
 * text trimmed to a sane size, links limited to http(s).
 */
export function normalizeHome(raw: unknown): HomeBlock[] {
  const list = Array.isArray(raw) ? raw : DEFAULT_HOME;
  const out: HomeBlock[] = [];
  const seen = new Set<string>();
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const b = r as Partial<HomeBlock>;
    const type = b.type as HomeBlockType;
    if (!(type in BLOCK_LABEL)) continue;
    const id = type === "custom" ? String(b.id ?? "").slice(0, 40) || `custom-${out.length}` : type;
    if (seen.has(id)) continue;
    seen.add(id);
    const block: HomeBlock = { id, type };
    const title = String(b.title ?? "").trim().slice(0, 80);
    if (title) block.title = title;
    if (b.hidden) block.hidden = true;
    if (b.content && typeof b.content === "object" && String(b.content.body ?? "").trim())
      block.content = { format: b.content.format === "html" ? "html" : "markdown", body: String(b.content.body).slice(0, MAX_BODY) };
    if (type === "sponsors")
      block.sponsors = (Array.isArray(b.sponsors) ? b.sponsors : [])
        .slice(0, 60)
        .map((s) => ({ name: String(s?.name ?? "").trim().slice(0, 80), logoUrl: cleanUrl(s?.logoUrl), url: cleanUrl(s?.url) }))
        .filter((s) => s.name || s.logoUrl);
    out.push(block);
  }
  for (const d of DEFAULT_HOME) if (BUILT_IN.has(d.type) && !seen.has(d.id)) out.push({ ...d });
  return out;
}

export const blockTitle = (b: HomeBlock) => b.title || BLOCK_LABEL[b.type];
