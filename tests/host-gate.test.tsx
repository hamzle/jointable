// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import { OnlineStatusProvider } from "@/components/shell/online-status";
import { HostGate } from "@/components/slot-new/host-gate";
import { INTENT_COOKIE, readIntent } from "@/lib/intent";
import { LEGAL_VERSION } from "@/lib/legal/version";
import type { Db } from "@/lib/rpc/call";
import { HostAccessError, loadHostAccess } from "@/lib/slot/host-access";
import { opensHostGate } from "@/lib/slot/host-gate";

const mocks = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/lib/i18n/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: vi.fn() }) }));
vi.mock("@/components/shell/sign-in-prompt", () => ({ useSignInPrompt: () => ({ open: vi.fn(), openOnboarding: vi.fn() }) }));

const USER_ID = "00000000-0000-4000-a000-00000000000a";

type Result = { data?: unknown; count?: number | null; error: { code: string } | null };

/** 테이블별 결과를 돌려주는 가짜 클라이언트. 체인(eq/neq/maybeSingle)은 끝에서 결과로 풀린다 */
function fakeDb({
  userId = USER_ID as string | null,
  onboarded = true,
  suspended = false,
  legalVersion = LEGAL_VERSION as string | null,
  verifiedLinks = 0,
  identities = 0,
  openCategories = 0,
  failing,
}: {
  userId?: string | null;
  onboarded?: boolean;
  suspended?: boolean;
  legalVersion?: string | null;
  verifiedLinks?: number;
  identities?: number;
  openCategories?: number;
  failing?: string;
} = {}) {
  const calls: { table: string; filters: unknown[][] }[] = [];
  const from = vi.fn((table: string) => {
    const call = { table, filters: [] as unknown[][] };
    calls.push(call);
    const result = (): Result => {
      if (failing === table) return { error: { code: "42501" } };
      switch (table) {
        case "users":
          return { data: { is_onboarded: onboarded, is_suspended: suspended, legal_version: legalVersion }, error: null };
        case "social_links":
          return { count: verifiedLinks, error: null };
        case "identity_verifications":
          return { count: identities, error: null };
        default:
          return { count: openCategories, error: null };
      }
    };
    const chain = {
      select: () => chain,
      eq: (...args: unknown[]) => (call.filters.push(["eq", ...args]), chain),
      neq: (...args: unknown[]) => (call.filters.push(["neq", ...args]), chain),
      maybeSingle: async () => result(),
      then: (resolve: (value: Result) => unknown) => resolve(result()),
    };
    return chain;
  });
  const db = { auth: { getClaims: async () => ({ data: userId ? { claims: { sub: userId } } : null }) }, from };
  return { db: db as unknown as Db, from, calls };
}

beforeEach(() => {
  mocks.push.mockReset();
  document.cookie = `${INTENT_COOKIE}=; Path=/; Max-Age=0`;
});
afterEach(cleanup);

describe("loadHostAccess", () => {
  it("asks nothing when signed out", async () => {
    const { db, from } = fakeDb({ userId: null });
    expect(await loadHostAccess(db)).toEqual({ kind: "signedOut" });
    expect(from).not.toHaveBeenCalled();
  });

  it("sends a user without a profile to onboarding first", async () => {
    expect(await loadHostAccess(fakeDb({ onboarded: false }).db)).toEqual({ kind: "onboarding" });
  });

  it("shows the restricted state to a suspended user, even if verified (JT-803)", async () => {
    expect(await loadHostAccess(fakeDb({ suspended: true, verifiedLinks: 1 }).db)).toEqual({ kind: "restricted" });
  });

  it("asks for consent to the updated Terms before anything else, but not for a suspended user", async () => {
    expect(await loadHostAccess(fakeDb({ legalVersion: "old", verifiedLinks: 1 }).db)).toEqual({ kind: "consent" });
    expect(await loadHostAccess(fakeDb({ legalVersion: null }).db)).toEqual({ kind: "consent" });
    expect(await loadHostAccess(fakeDb({ legalVersion: "old", suspended: true }).db)).toEqual({ kind: "restricted" });
    expect(await loadHostAccess(fakeDb({ legalVersion: "old", onboarded: false }).db)).toEqual({ kind: "onboarding" });
  });

  it("gates a user with only unverified social accounts", async () => {
    const { db, calls } = fakeDb();
    expect(await loadHostAccess(db)).toEqual({ kind: "gate" });
    // 미인증 SNS는 세지 않는다
    expect(calls.find((c) => c.table === "social_links")?.filters).toContainEqual(["neq", "verification", "unverified"]);
  });

  it("opens step 1 for a verified social account or an identity check", async () => {
    expect(await loadHostAccess(fakeDb({ verifiedLinks: 1 }).db)).toEqual({ kind: "ready", userId: USER_ID });
    expect(await loadHostAccess(fakeDb({ identities: 1 }).db)).toEqual({ kind: "ready", userId: USER_ID });
  });

  it("does not gate when an enabled category lets anyone host (category data, not names)", async () => {
    const { db, calls } = fakeDb({ openCategories: 1 });
    expect(await loadHostAccess(db)).toEqual({ kind: "ready", userId: USER_ID });
    expect(calls.find((c) => c.table === "activity_categories")?.filters).toEqual([
      ["eq", "enabled", true],
      ["eq", "host_trust_required", false],
    ]);
  });

  it("throws on a failed lookup so the page shows its error state", async () => {
    await expect(loadHostAccess(fakeDb({ failing: "identity_verifications" }).db)).rejects.toBeInstanceOf(HostAccessError);
  });
});

describe("opensHostGate", () => {
  it("is true only for HOST_VERIFICATION_REQUIRED", () => {
    expect(opensHostGate({ ok: false, kind: "business", code: "HOST_VERIFICATION_REQUIRED", details: {} })).toBe(true);
    expect(opensHostGate({ ok: false, kind: "business", code: "VENUE_BUSY", details: {} })).toBe(false);
    expect(opensHostGate({ ok: false, kind: "system" })).toBe(false);
    expect(opensHostGate({ ok: true, data: {} })).toBe(false);
  });
});

function renderWithIntl(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Seoul">
      <OnlineStatusProvider>{node}</OnlineStatusProvider>
    </NextIntlClientProvider>,
  );
}

describe("HostGate", () => {
  it("keeps the create intent and goes to verification", async () => {
    renderWithIntl(<HostGate />);
    expect(screen.getByRole("heading", { name: "Verify to host a table" })).toBeTruthy();
    expect(screen.getByText("Guests don't need to verify.")).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("button", { name: "Go to verification" }));
    expect(readIntent()).toEqual({ kind: "create" });
    expect(mocks.push).toHaveBeenCalledWith("/me/trust");
  });
});
