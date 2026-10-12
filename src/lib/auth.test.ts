import { describe, it, expect, beforeAll, vi, afterEach } from "vitest";
import { passwordMatches, signSession, verifySession } from "@/lib/auth";

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
  process.env.ADMIN_PASSWORD = "spike";
});
afterEach(() => vi.useRealTimers());

describe("admin session", () => {
  it("round-trips a signed session", async () => {
    const token = await signSession("Grady");
    expect((await verifySession(token))?.name).toBe("Grady");
  });

  it("rejects a tampered token", async () => {
    const token = await signSession("Grady");
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ name: "Mallory", exp: 9e9 })).toString("base64url");
    expect(await verifySession(`${forged}.${sig}`)).toBeNull();
    expect(await verifySession(`${payload}.${sig}x`)).toBeNull();
    expect(await verifySession("garbage")).toBeNull();
    expect(await verifySession(undefined)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const token = await signSession("Grady");
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 1000 * 60 * 60 * 24 * 4);
    expect(await verifySession(token)).toBeNull();
  });

  it("checks the shared password", async () => {
    expect(await passwordMatches("spike")).toBe(true);
    expect(await passwordMatches("Spike")).toBe(false);
    expect(await passwordMatches("")).toBe(false);
  });
});
