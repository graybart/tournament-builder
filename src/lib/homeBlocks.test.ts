import { describe, expect, it } from "vitest";
import { DEFAULT_HOME, normalizeHome } from "./homeBlocks";

describe("normalizeHome", () => {
  it("starts from the default layout", () => {
    expect(normalizeHome(undefined).map((b) => b.id)).toEqual(DEFAULT_HOME.map((b) => b.id));
  });
  it("keeps the saved order, adds missing built-in blocks at the end, drops junk", () => {
    const out = normalizeHome([
      { id: "x1", type: "custom", title: "Parking", content: { format: "markdown", body: "Lot **B**" } },
      { type: "live", hidden: true },
      { type: "live" },
      { type: "nope" },
      { type: "sponsors", sponsors: [{ name: "Acme", logoUrl: "javascript:alert(1)", url: "https://acme.test" }] },
    ]);
    expect(out.map((b) => b.id)).toEqual(["x1", "live", "sponsors", "favorites", "search", "event", "streams"]);
    expect(out[1]!.hidden).toBe(true);
    expect(out[2]!.sponsors).toEqual([{ name: "Acme", logoUrl: "", url: "https://acme.test/" }]);
  });
});
