import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { matchesSealed, open, seal } from "./secretBox";

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
});

describe("secretBox", () => {
  it("seals and opens, and checks a typed password", () => {
    const s = seal("spike2027");
    expect(s).not.toContain("spike2027");
    expect(open(s)).toBe("spike2027");
    expect(seal("spike2027")).not.toBe(s);
    expect(matchesSealed("spike2027", s)).toBe(true);
    expect(matchesSealed("Spike2027", s)).toBe(false);
    expect(open("v1.bad.data.here")).toBeNull();
    expect(open(null)).toBeNull();
  });
});
