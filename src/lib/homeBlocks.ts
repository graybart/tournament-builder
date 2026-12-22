// The public home page is a list of blocks the organizer can reorder, hide and edit
// (Settings → Home page). Pure helpers shared by the admin editor and the public site.

export type HomeBlockType = "favorites" | "search" | "live" | "event" | "streams" | "custom";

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
  /** Event info (replaces the About text when set) and custom blocks. */
  content?: BlockContent;
  /** Visitors can fold the block away (on unless turned off). Event info folds only its details. */
  collapsible?: boolean;
  /** Starts folded for a visitor who hasn't opened it before. */
  collapsed?: boolean;
}

export const BLOCK_LABEL: Record<HomeBlockType, string> = {
  favorites: "Favorites",
  search: "Search",
  live: "Live matches",
  event: "Event info",
  streams: "Streams",
  custom: "Custom",
};

/** The default layout: favorites first, then search, live matches, event info, streams. */
export const DEFAULT_HOME: HomeBlock[] = [
  { id: "favorites", type: "favorites" },
  { id: "search", type: "search" },
  { id: "live", type: "live" },
  { id: "event", type: "event" },
  { id: "streams", type: "streams" },
];

const BUILT_IN = new Set<HomeBlockType>(["favorites", "search", "live", "event", "streams"]);
/** The search box is a single field; there's nothing to fold. */
export const canCollapse = (b: HomeBlock) => b.type !== "search";
export const isCollapsible = (b: HomeBlock) => canCollapse(b) && b.collapsible !== false;
const MAX_BODY = 50_000;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * HTML + CSS for a grid of sponsor logos, for a custom block in advanced mode. With no sponsors
 * it shows two examples to copy.
 */
export function sponsorTemplate(sponsors: Sponsor[] = []): string {
  const list = sponsors.length
    ? sponsors
    : [
        {
          name: "Sponsor name",
          logoUrl: "https://example.com/logo.png",
          url: "https://example.com",
        },
        { name: "Another sponsor", logoUrl: "", url: "https://example.org" },
      ];
  const items = list
    .map((s) => {
      const inner = s.logoUrl ? `<img src="${esc(s.logoUrl)}" alt="${esc(s.name || "Sponsor")}">` : `<span>${esc(s.name)}</span>`;
      return s.url ? `  <a class="sponsor" href="${esc(s.url)}" title="${esc(s.name)}">${inner}</a>` : `  <div class="sponsor" title="${esc(s.name)}">${inner}</div>`;
    })
    .join("\n");
  return `<style>
  .sponsors { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; }
  .sponsor { display: flex; align-items: center; justify-content: center; height: 88px; padding: 12px;
    border: 1px solid #ddd; border-radius: 10px; background: #fff; color: #111; font-weight: 700; text-decoration: none; text-align: center; }
  .sponsor:hover { box-shadow: 0 2px 10px rgba(0,0,0,.12); }
  .sponsor img { max-height: 64px; max-width: 100%; object-fit: contain; }
</style>
<div class="sponsors">
${items}
</div>`;
}

const cleanUrl = (u: unknown) => {
  const s = String(u ?? "")
    .trim()
    .slice(0, 500);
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
    const b = r as Omit<Partial<HomeBlock>, "type"> & {
      type?: string;
      sponsors?: Partial<Sponsor>[];
    };
    // The old built-in sponsors block becomes a custom block with the same logos.
    if (b.type === "sponsors") {
      const sponsors = (Array.isArray(b.sponsors) ? b.sponsors : [])
        .slice(0, 60)
        .map((s) => ({
          name: String(s?.name ?? "")
            .trim()
            .slice(0, 80),
          logoUrl: cleanUrl(s?.logoUrl),
          url: cleanUrl(s?.url),
        }))
        .filter((s) => s.name || s.logoUrl);
      const extra = String(b.content?.body ?? "").trim();
      if (!sponsors.length && !extra) continue;
      const body = [sponsors.length ? sponsorTemplate(sponsors) : "", extra && b.content?.format === "html" ? extra : extra ? `<p>${esc(extra)}</p>` : ""]
        .filter(Boolean)
        .join("\n");
      const id = "custom-sponsors";
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        type: "custom",
        title:
          String(b.title ?? "")
            .trim()
            .slice(0, 80) || "Sponsors",
        ...(b.hidden ? { hidden: true } : {}),
        content: { format: "html", body: body.slice(0, MAX_BODY) },
      });
      continue;
    }
    const type = b.type as HomeBlockType;
    if (!(type in BLOCK_LABEL)) continue;
    const id = type === "custom" ? String(b.id ?? "").slice(0, 40) || `custom-${out.length}` : type;
    if (seen.has(id)) continue;
    seen.add(id);
    const block: HomeBlock = { id, type };
    const title = String(b.title ?? "")
      .trim()
      .slice(0, 80);
    if (title) block.title = title;
    if (b.hidden) block.hidden = true;
    if (b.content && typeof b.content === "object" && String(b.content.body ?? "").trim())
      block.content = {
        format: b.content.format === "html" ? "html" : "markdown",
        body: String(b.content.body).slice(0, MAX_BODY),
      };
    if (canCollapse(block)) {
      if (b.collapsible === false) block.collapsible = false;
      else if (b.collapsed) block.collapsed = true;
    }
    out.push(block);
  }
  for (const d of DEFAULT_HOME) if (BUILT_IN.has(d.type) && !seen.has(d.id)) out.push({ ...d });
  return out;
}

export const blockTitle = (b: HomeBlock) => b.title || (b.type === "custom" ? "Custom block" : BLOCK_LABEL[b.type]);
