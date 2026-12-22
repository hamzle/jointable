import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import en from "../messages/en.json";
import { emailContent } from "@/lib/email/content";
import { runEmailDispatch, type Sender } from "@/lib/email/dispatch";
import { sendWithResend } from "@/lib/email/resend";
import { unsubscribeUrl, verifyUnsubscribe } from "@/lib/email/unsubscribe";
import { loadMessages } from "@/lib/i18n/messages";
import type { NotificationView } from "@/lib/notifications/view";
import type { Db } from "@/lib/rpc/call";

const APP = "https://jointable.test";
const USER = "00000000-0000-4000-a000-00000000000a";
const SLOT = "00000000-0000-4000-8000-00000000c001";
const SECRET = "link-secret";
const CONFIG = { resendApiKey: "re_test", from: "JoinTable <alerts@jointable.test>", appUrl: APP, cronSecret: "c", linkSecret: SECRET };

const view = (over: Partial<NotificationView> = {}): NotificationView => ({
  id: "n1",
  type: "slot_confirmed",
  values: { title: "Samgyeopsal night", group: "dining", n: 1, venue: null, place: null, platform: "other", start: null },
  href: `/slots/${SLOT}`,
  unread: true,
  createdAt: "2026-12-19T09:00:00Z",
  ...over,
});

describe("emailContent", () => {
  it("uses the alert text as the subject and links back to the table", () => {
    const mail = emailContent({ view: view(), locale: "en", messages: en, appUrl: APP, unsubscribeUrl: `${APP}/u` });
    expect(mail.subject).toBe("Your table is confirmed: Samgyeopsal night");
    expect(mail.text).toContain(`Open JoinTable: ${APP}/slots/${SLOT}`);
    expect(mail.text).toContain(`Turn off email alerts in Me: ${APP}/me`);
    expect(mail.text).toContain(`Unsubscribe from email alerts: ${APP}/u`);
    expect(mail.text).toContain(`Privacy Policy: ${APP}/privacy`);
    expect(mail.html).toContain(`<a href="${APP}/privacy">Privacy Policy: ${APP}/privacy</a>`);
    expect(mail.html).toContain(`<a href="${APP}/slots/${SLOT}">Open JoinTable</a>`);
  });

  it("writes in the user's language", async () => {
    const ko = await loadMessages("ko");
    const mail = emailContent({ view: view({ type: "host_promoted" }), locale: "ko", messages: ko, appUrl: APP, unsubscribeUrl: `${APP}/u` });
    expect(mail.subject).toBe(ko.notifications.types.host_promoted.replace("{title}", "Samgyeopsal night"));
    expect(mail.html).toContain('<html lang="ko">');
  });

  it("escapes user text in HTML and falls back when the table can't be read", () => {
    const mail = emailContent({
      view: view({ values: { title: '<b>"Hi"</b>', group: "dining", n: 1, venue: null, place: null, platform: "other", start: null } }),
      locale: "en",
      messages: en,
      appUrl: APP,
      unsubscribeUrl: `${APP}/u`,
    });
    expect(mail.html).toContain("&lt;b&gt;&quot;Hi&quot;&lt;/b&gt;");
    expect(mail.html).not.toContain("<b>");
    const unknown = emailContent({ view: view({ type: "unknown", href: null }), locale: "en", messages: en, appUrl: APP, unsubscribeUrl: "u" });
    expect(unknown.subject).toBe("You have an update.");
    expect(unknown.text).toContain(`${APP}/notifications`);
    const untitled = emailContent({ view: view({ values: { title: null, group: "tour", n: 1, venue: null, place: null, platform: "other", start: null } }), locale: "en", messages: en, appUrl: APP, unsubscribeUrl: "u" });
    expect(untitled.subject).toBe("Your group is confirmed: your group");
  });
});

describe("reminder email (I-7)", () => {
  it("says the start time in Seoul and how to check in", () => {
    const mail = emailContent({
      view: view({ type: "reminder", href: "/my", values: { title: "Samgyeopsal night", group: "dining", n: 1, venue: null, place: null, platform: "other", start: "2026-12-19T09:30:00Z" } }),
      locale: "en",
      messages: en,
      appUrl: APP,
      unsubscribeUrl: `${APP}/u`,
    });
    expect(mail.text).toContain("Samgyeopsal night starts at 18:30. Check in at the place from 30 minutes before.");
    expect(mail.text).toContain(`${APP}/my`);
  });

  it("falls back to 'soon' when the table can't be read", async () => {
    const ko = await loadMessages("ko");
    const mail = emailContent({
      view: view({ type: "reminder", href: "/my", values: { title: null, group: "dining", n: 1, venue: null, place: null, platform: "other", start: null } }),
      locale: "ko",
      messages: ko,
      appUrl: APP,
      unsubscribeUrl: `${APP}/u`,
    });
    expect(mail.text).toContain("곧 시작해요");
    expect(mail.text).not.toContain("none");
  });
});

describe("unsubscribe links", () => {
  it("verify only the signed user", () => {
    const url = new URL(unsubscribeUrl(APP, USER, SECRET));
    expect(url.pathname).toBe("/api/email/unsubscribe");
    const [u, t] = [url.searchParams.get("u"), url.searchParams.get("t")];
    expect(verifyUnsubscribe(u, t, SECRET)).toBe(USER);
    expect(verifyUnsubscribe(u, t, "other-secret")).toBeNull();
    expect(verifyUnsubscribe("00000000-0000-4000-a000-00000000000b", t, SECRET)).toBeNull();
    expect(verifyUnsubscribe("not-a-user", t, SECRET)).toBeNull();
    expect(verifyUnsubscribe(u, null, SECRET)).toBeNull();
  });
});

describe("sendWithResend", () => {
  it("posts one email with an idempotency key and one-click unsubscribe headers", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
    const ok = await sendWithResend(
      { to: "a@b.test", subject: "S", text: "T", html: "<p>T</p>", unsubscribeUrl: `${APP}/u` },
      { apiKey: "re_test", from: CONFIG.from, idempotencyKey: "notification-1", fetchImpl },
    );
    expect(ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer re_test", "Idempotency-Key": "notification-1" });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      to: ["a@b.test"],
      headers: { "List-Unsubscribe": `<${APP}/u>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
  });

  it("reports a rejected or failed send without logging the address", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const rejected = vi.fn(async () => new Response("{}", { status: 422 }));
    const mail = { to: "a@b.test", subject: "S", text: "T", html: "H", unsubscribeUrl: "u" };
    expect(await sendWithResend(mail, { apiKey: "k", from: "f", idempotencyKey: "i", fetchImpl: rejected })).toBe(false);
    const thrown = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await sendWithResend(mail, { apiKey: "k", from: "f", idempotencyKey: "i", fetchImpl: thrown })).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toContain("a@b.test");
    log.mockRestore();
  });
});

describe("runEmailDispatch", () => {
  function admin(rows: unknown[], claimError: { code: string } | null = null) {
    const rpc = vi.fn(async (name: string) =>
      name === "claim_email_notifications" ? { data: rows, error: claimError } : { data: null, error: null },
    );
    const select = () => ({
      in: async () => ({
        data: [{ id: SLOT, title: "Samgyeopsal night", min_participants: 4, joined_count: 4, activity_categories: { group_code: "dining" } }],
        error: null,
      }),
    });
    const from = vi.fn(() => ({ select }));
    return { client: { rpc, from } as unknown as Db, rpc };
  }
  const row = (id: string, locale: string) => ({
    out_id: id,
    out_user_id: USER,
    out_type: "slot_confirmed",
    out_payload: { slot_id: SLOT },
    out_email: `${id}@b.test`,
    out_locale: locale,
    out_created_at: "2026-12-19T09:00:00Z",
  });

  it("sends each claimed alert in its language and records the result", async () => {
    const fake = admin([row("n1", "en"), row("n2", "ko"), row("n3", "xx")]);
    const sent: { to: string; subject: string; key: string }[] = [];
    const sender: Sender = async (email, key) => {
      sent.push({ to: email.to, subject: email.subject, key });
      return email.to !== "n3@b.test";
    };
    expect(await runEmailDispatch(fake.client, CONFIG, sender)).toEqual({ sent: 2, failed: 1 });
    expect(sent.map((s) => [s.to, s.key])).toEqual([
      ["n1@b.test", "notification-n1"],
      ["n3@b.test", "notification-n3"], // 모르는 언어는 en
      ["n2@b.test", "notification-n2"],
    ]);
    expect(sent[0]!.subject).toBe("Your table is confirmed: Samgyeopsal night");
    expect(fake.rpc).toHaveBeenCalledWith("claim_email_notifications", { p_limit: 50 });
    expect(fake.rpc).toHaveBeenCalledWith("finish_email_notification", { p_id: "n1", p_sent: true });
    expect(fake.rpc).toHaveBeenCalledWith("finish_email_notification", { p_id: "n3", p_sent: false });
  });

  it("sends nothing when claiming fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const sender = vi.fn();
    expect(await runEmailDispatch(admin([], { code: "XX000" }).client, CONFIG, sender)).toEqual({ sent: 0, failed: 0 });
    expect(sender).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
