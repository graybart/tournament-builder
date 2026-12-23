import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { hashPassword, passwordProblem, verifyPassword } from "./password";

describe("password hashing", () => {
  it("verifies the right password only", async () => {
    const h = await hashPassword("correct horse");
    expect(h.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse", h)).toBe(true);
    expect(await verifyPassword("Correct horse", h)).toBe(false);
    expect(await verifyPassword("correct horse", null)).toBe(false);
    expect(await hashPassword("correct horse")).not.toBe(h);
  });
  it("asks for 8+ characters", () => {
    expect(passwordProblem("short")).toMatch(/8/);
    expect(passwordProblem("long enough")).toBeNull();
  });
});

import { reportingOf } from "./reporting";
describe("reportingOf", () => {
  it("reads settings saved before modes", () => {
    expect(reportingOf({ password: true, approval: true })).toMatchObject({ mode: "password", passwordApproval: true, scorerApproval: true });
    expect(reportingOf({ links: true })).toMatchObject({ mode: "links", linkApproval: false });
    expect(reportingOf(undefined)).toMatchObject({ mode: "scorers", scorerApproval: false });
    expect(reportingOf({ mode: "password", passwordApproval: false, approval: true }).passwordApproval).toBe(false);
  });
});
