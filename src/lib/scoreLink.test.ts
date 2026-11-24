import { describe, expect, it } from "vitest";
import { describeScoreLink, normalizeScoreLink } from "./scoreLink";

describe("score links", () => {
  it("turns a Scoreboard-app display code into its Live Display link", () => {
    expect(normalizeScoreLink(" jg34kgn3 ")).toBe("https://scoreboard-bba48.web.app/live/JG34KGN3");
    expect(describeScoreLink("https://scoreboard-bba48.web.app/live/JG34KGN3")).toBe("Scoreboard app · JG34KGN3");
  });
  it("keeps other http(s) links and refuses the rest", () => {
    expect(normalizeScoreLink("https://example.com/live/1")).toBe("https://example.com/live/1");
    expect(normalizeScoreLink("javascript:alert(1)")).toBeNull();
    expect(normalizeScoreLink("not a link")).toBeNull();
    expect(normalizeScoreLink("")).toBeNull();
  });
});
