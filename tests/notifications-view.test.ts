import { describe, expect, it } from "vitest";

import { notificationView, referencedIds, type NotificationContext, type NotificationRow } from "@/lib/notifications/view";

const SLOT = "00000000-0000-4000-8000-00000000c001";
const VENUE = "00000000-0000-4000-8000-000000000201";
const REQUEST = "00000000-0000-4000-8000-00000000e001";
const ctx: NotificationContext = {
  slots: new Map([[SLOT, { title: "Samgyeopsal night", min: 4, joined: 3, group: "dining", start: "2026-12-19T11:30:00Z" }]]),
  venues: new Map([[VENUE, "Yeonnam Hansang"]]),
  requests: new Map([[REQUEST, "Mangwon Noodle House"]]),
};
const row = (type: string, payload: unknown, read_at: string | null = null): NotificationRow => ({
  id: "n1",
  type,
  payload,
  read_at,
  created_at: "2026-12-19T09:00:00Z",
});

describe("notificationView (04 S7 table)", () => {
  it.each([
    ["slot_confirmed", { slot_id: SLOT }, `/slots/${SLOT}`],
    ["slot_unconfirmed", { slot_id: SLOT }, `/slots/${SLOT}`],
    ["slot_auto_cancelled", { slot_id: SLOT }, "/"],
    ["slot_cancelled", { slot_id: SLOT }, "/"],
    ["host_promoted", { slot_id: SLOT }, `/slots/${SLOT}`],
    ["reminder", { slot_id: SLOT }, "/my"],
    ["venue_request_approved", { request_id: REQUEST, venue_id: VENUE }, "/slots/new"],
    ["venue_request_rejected", { request_id: REQUEST, reason: "fully_booked" }, "/my"],
    ["venue_request_expired", { request_id: REQUEST }, "/my"],
    ["social_verification_approved", { request_id: REQUEST, platform: "instagram" }, "/me/trust"],
    ["social_verification_rejected", { request_id: REQUEST, platform: "tiktok", reason: "private_account" }, "/me/trust"],
  ])("%s links to %s", (type, payload, href) => {
    const view = notificationView(row(type, payload), ctx);
    expect(view.type).toBe(type);
    expect(view.href).toBe(href);
    expect(view.unread).toBe(true);
  });

  it("passes the platform for social account results and doesn't treat them as place requests (JT-502)", () => {
    const view = notificationView(row("social_verification_approved", { request_id: REQUEST, platform: "instagram" }), ctx);
    expect(view.values.platform).toBe("instagram");
    expect(referencedIds([row("social_verification_rejected", { request_id: REQUEST, platform: "x", reason: "other" })]).requests).toEqual([]);
    expect(notificationView(row("social_verification_approved", { request_id: REQUEST }), ctx).type).toBe("unknown");
  });

  it("fills the values each message needs", () => {
    expect(notificationView(row("slot_unconfirmed", { slot_id: SLOT }), ctx).values).toMatchObject({
      title: "Samgyeopsal night",
      group: "dining",
      n: 1,
    });
    expect(notificationView(row("venue_request_approved", { request_id: REQUEST, venue_id: VENUE }), ctx).values.venue).toBe(
      "Yeonnam Hansang",
    );
    expect(notificationView(row("venue_request_rejected", { request_id: REQUEST }), ctx).values.place).toBe(
      "Mangwon Noodle House",
    );
  });

  it("passes the table's start time for reminders, or null when the table can't be read (I-7)", () => {
    expect(notificationView(row("reminder", { slot_id: SLOT }), ctx).values.start).toBe("2026-12-19T11:30:00Z");
    const other = "00000000-0000-4000-8000-00000000c002";
    expect(notificationView(row("reminder", { slot_id: other }), ctx).values).toMatchObject({ title: null, start: null });
  });

  it("leaves the title empty when the table can't be read, and needs at least one more", () => {
    const other = "00000000-0000-4000-8000-00000000c002";
    expect(notificationView(row("slot_unconfirmed", { slot_id: other }), ctx).values).toMatchObject({ title: null, n: 1 });
  });

  it("shows unknown types and broken payloads as a general update without a link", () => {
    expect(notificationView(row("brand_new_type", { slot_id: SLOT }), ctx)).toMatchObject({ type: "unknown", href: null });
    expect(notificationView(row("slot_confirmed", { slot: "x" }), ctx)).toMatchObject({ type: "unknown", href: null });
    expect(notificationView(row("venue_request_approved", null), ctx)).toMatchObject({ type: "unknown", href: null });
  });

  it("marks read rows as read", () => {
    expect(notificationView(row("reminder", { slot_id: SLOT }, "2026-12-19T09:05:00Z"), ctx).unread).toBe(false);
  });
});

describe("referencedIds", () => {
  it("collects slot, venue and request ids once", () => {
    expect(
      referencedIds([
        row("slot_confirmed", { slot_id: SLOT }),
        row("host_promoted", { slot_id: SLOT }),
        row("venue_request_approved", { request_id: REQUEST, venue_id: VENUE }),
        row("weird", "not an object"),
      ]),
    ).toEqual({ slots: [SLOT], venues: [VENUE], requests: [REQUEST] });
  });
});
