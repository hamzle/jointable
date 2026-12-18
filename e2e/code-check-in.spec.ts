import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { skipIntro, waitForHydration } from "./support/page";
import {
  adminClient,
  createSlotFixture,
  createTestUser,
  deleteSlotFixture,
  deleteTestUser,
  markOnboarded,
  participantRows,
  signInContext,
  userClient,
} from "./support/supabase";

// JT-405: 참가자의 체크인 코드 입력(host_code). 코드는 호스트 세션으로 RPC를 불러 받는다(호스트는 이때 체크인된다, JT-404b).
test.describe.configure({ mode: "serial" });

type User = { id: string; email: string; password: string };
const users: User[] = [];
const slots: string[] = [];
const MIN = 60_000;
let visitSlot: string;
let limitSlot: string;
let methodSlot: string;

/** 피드 스펙이 빈 지역으로 쓰는 종로·을지로를 피한 홍대 장소들 */
const VENUES = [
  "00000000-0000-4000-8000-000000000301",
  "00000000-0000-4000-8000-000000000202",
  "00000000-0000-4000-8000-000000000203",
];

async function issueCode(host: User, slotId: string): Promise<string> {
  const { data } = await (await userClient(host)).rpc("issue_checkin_code", { p_slot_id: slotId });
  const result = data as { ok: boolean; code: string };
  expect(result.ok).toBe(true);
  return result.code;
}

async function visits(ids: string[]): Promise<number[]> {
  const { data } = await adminClient().from("users").select("id, verified_visits").in("id", ids).throwOnError();
  return ids.map((id) => data.find((row) => row.id === id)!.verified_visits);
}

const u = (i: number) => users[i]!;

test.beforeAll(async () => {
  for (let i = 0; i < 9; i++) {
    const user = await createTestUser();
    await markOnboarded(user.id);
    users.push(user);
  }
  const start = new Date(Date.now() + 10 * MIN);
  const common = { start, status: "confirmed" as const, checkinMethod: "host_code" as const, venueSource: "curated" as const };
  // 0: 호스트, 1~3: 게스트, min 4
  visitSlot = await createSlotFixture({
    ...common,
    hostId: u(0).id,
    guestIds: [u(1).id, u(2).id, u(3).id],
    min: 4,
    max: 6,
    venueId: VENUES[0],
    title: "E2E code visit",
  });
  limitSlot = await createSlotFixture({ ...common, hostId: u(4).id, guestIds: [u(5).id], max: 6, venueId: VENUES[1], title: "E2E code limit" });
  // QR 방식 모임(제휴 장소). checkin_method는 생성 후 바꿀 수 없다(DB 트리거)
  methodSlot = await createSlotFixture({
    hostId: u(6).id,
    guestIds: [u(7).id],
    max: 6,
    start,
    status: "confirmed",
    venueId: VENUES[2],
    title: "E2E code method",
  });
  slots.push(visitSlot, limitSlot, methodSlot);
});

test.afterAll(async () => {
  for (const id of slots) await deleteSlotFixture(id);
  for (const user of users) await deleteTestUser(user.id);
});

test.beforeEach(async ({ page }) => {
  await skipIntro(page);
});

test("the first guest sees the visit note, and the 4th check-in counts everyone's visit (BR-22)", async ({
  page,
  context,
  baseURL,
}) => {
  const people = [u(0).id, u(1).id, u(2).id, u(3).id];
  const before = await visits(people);
  const code = await issueCode(u(0), visitSlot); // 호스트 체크인: 1명

  await signInContext(context, baseURL!, u(1));
  await page.goto(`/slots/${visitSlot}/check-in`);
  await waitForHydration(page);
  const input = page.getByLabel("Enter the 6-digit code from your host");
  await expect(input).toBeFocused();
  expect((await new AxeBuilder({ page }).include("main").analyze()).violations).toEqual([]);
  await input.fill(code); // 2명
  await expect(page.getByText("You're checked in")).toBeVisible();
  await expect(page.getByTestId("visit-pending")).toHaveText("Your visit counts once 4 people have checked in.");
  expect(await participantRows(visitSlot, u(1).id)).toEqual([{ status: "checked_in" }]);
  expect(await visits(people)).toEqual(before);

  for (const guest of [u(2), u(3)]) {
    const { data } = await (await userClient(guest)).rpc("check_in_with_code", { p_slot_id: visitSlot, p_code: code });
    expect(data).toMatchObject({ ok: true });
  }
  // 4번째 체크인 순간 앞선 3명까지 모두 +1
  expect(await visits(people)).toEqual(before.map((n) => n + 1));
});

test("after 5 tries in a minute the server stops calling the RPC", async ({ page, context, baseURL }) => {
  const code = await issueCode(u(4), limitSlot);
  const wrong = code === "000000" ? "111111" : "000000";
  await signInContext(context, baseURL!, u(5));
  await page.goto(`/slots/${limitSlot}/check-in`);
  await waitForHydration(page);
  const input = page.getByLabel("Enter the 6-digit code from your host");
  for (let i = 0; i < 5; i++) {
    await input.fill(wrong);
    await expect(page.getByRole("main").getByRole("alert")).toHaveText("That code isn't valid or has expired. Ask your host for a new one.");
    await expect(input).toHaveValue("");
  }
  // 6번째는 맞는 코드여도 RPC를 부르지 않는다: 체크인되지 않는다
  await input.fill(code);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Too many attempts. Wait a minute and try again.");
  expect(await participantRows(limitSlot, u(5).id)).toEqual([{ status: "joined" }]);
});

test("a venue_qr table has no code box, and the server answers CHECKIN_METHOD_MISMATCH", async ({ page, context, baseURL }) => {
  await signInContext(context, baseURL!, u(7));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await page.goto(`/slots/${methodSlot}/check-in`);
  await expect(page.getByText("Allow camera access to scan the table's QR code")).toBeVisible();
  await expect(page.getByLabel("Enter the 6-digit code from your host")).toHaveCount(0);

  // 화면을 거치지 않고 코드를 보내도 서버가 막는다(문구 표시는 tests/code-entry.test.tsx)
  const { data } = await (await userClient(u(7))).rpc("check_in_with_code", { p_slot_id: methodSlot, p_code: "123456" });
  expect(data).toEqual({ ok: false, code: "CHECKIN_METHOD_MISMATCH" });
  expect(await participantRows(methodSlot, u(7).id)).toEqual([{ status: "joined" }]);
});
