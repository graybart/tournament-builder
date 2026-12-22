import { describe, it, expect, beforeAll, vi, afterEach } from "vitest";
import { setupPasswordMatches, signReporter, signSession, verifyReporter, verifySession } from "@/lib/auth";

vi.mock("server-only", () => ({}));

beforeAll(() => {
  process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
  process.env.ADMIN_PASSWORD = "spike";
});
afterEach(() => vi.useRealTimers());

const grady = { id: 7, name: "Grady", sessionVersion: 2 };

describe("account session", () => {
  it("round-trips a signed session", async () => {
    const s = await verifySession(await signSession(grady));
    expect(s).toMatchObject({ uid: 7, name: "Grady", v: 2 });
  });

  it("rejects a tampered token", async () => {
    const token = await signSession(grady);
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ typ: "account", uid: 1, name: "Mallory", v: 0, exp: 9e9 })).toString("base64url");
    expect(await verifySession(`${forged}.${sig}`)).toBeNull();
    expect(await verifySession(`${payload}.${sig}x`)).toBeNull();
    expect(await verifySession("garbage")).toBeNull();
    expect(await verifySession(undefined)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const token = await signSession(grady);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 1000 * 60 * 60 * 24 * 4);
    expect(await verifySession(token)).toBeNull();
  });

  it("keeps reporter and account tokens apart", async () => {
    const r = await signReporter(3, "Sam", 1);
    expect(await verifyReporter(r)).toMatchObject({ tid: 3, name: "Sam", v: 1 });
    expect(await verifySession(r)).toBeNull();
    expect(await verifyReporter(await signSession(grady))).toBeNull();
  });

  it("checks the setup password", async () => {
    expect(await setupPasswordMatches("spike")).toBe(true);
    expect(await setupPasswordMatches("Spike")).toBe(false);
    expect(await setupPasswordMatches("")).toBe(false);
  });
});
