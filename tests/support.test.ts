import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { supportMailto } from "@/lib/support";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("supportMailto (JT-505)", () => {
  it("builds a mailto link with the subject only", () => {
    vi.stubEnv("SUPPORT_EMAIL", " help@example.com ");
    expect(supportMailto("JoinTable profile change")).toBe("mailto:help@example.com?subject=JoinTable%20profile%20change");
  });

  it("returns null when the address is missing or not an email", () => {
    vi.stubEnv("SUPPORT_EMAIL", "");
    expect(supportMailto("x")).toBeNull();
    vi.stubEnv("SUPPORT_EMAIL", "javascript:alert(1)");
    expect(supportMailto("x")).toBeNull();
  });
});
