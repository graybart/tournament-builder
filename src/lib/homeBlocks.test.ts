import { describe, expect, it } from "vitest";
import { DEFAULT_HOME, normalizeHome, sponsorTemplate } from "./homeBlocks";

describe("normalizeHome", () => {
  it("starts from the default layout", () => {
    expect(normalizeHome(undefined).map((b) => b.id)).toEqual(DEFAULT_HOME.map((b) => b.id));
  });
  it("keeps the saved order, adds missing built-in blocks at the end, drops junk", () => {
    const out = normalizeHome([
      { id: "x1", type: "custom", title: "Parking", content: { format: "markdown", body: "Lot **B**" }, collapsed: true },
      { type: "live", hidden: true, collapsible: false, collapsed: true },
      { type: "live" },
      { type: "nope" },
      { type: "search", collapsed: true },
    ]);
    expect(out.map((b) => b.id)).toEqual(["x1", "live", "search", "favorites", "event", "streams"]);
    expect(out[0]!.collapsed).toBe(true);
    expect(out[1]).toMatchObject({ hidden: true, collapsible: false });
    expect(out[1]!.collapsed).toBeUndefined();
    expect(out[2]!.collapsed).toBeUndefined();
  });
  it("turns the old sponsors block into a custom HTML block with safe links", () => {
    const out = normalizeHome([{ type: "sponsors", sponsors: [{ name: "Acme <b>", logoUrl: "javascript:alert(1)", url: "https://acme.test" }] }]);
    const s = out.find((b) => b.id === "custom-sponsors")!;
    expect(s).toMatchObject({ type: "custom", title: "Sponsors", content: { format: "html" } });
    expect(s.content!.body).toContain('href="https://acme.test/"');
    expect(s.content!.body).toContain("Acme &lt;b&gt;");
    expect(s.content!.body).not.toContain("javascript:");
    expect(normalizeHome([{ type: "sponsors", sponsors: [] }]).some((b) => b.id === "custom-sponsors")).toBe(false);
  });
  it("sponsor template has examples when empty", () => {
    expect(sponsorTemplate()).toContain("Sponsor name");
  });
});
