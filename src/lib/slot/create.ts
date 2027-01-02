import "server-only";

import type { Locale } from "@/lib/i18n/routing";
import type { Db } from "@/lib/rpc/call";
import { rpcErrorMessage, type RpcErrorMessage } from "@/lib/rpc/messages";
import { createFreeVenueSlot, createSlot } from "@/lib/rpc/user";
import type { CreateInput } from "./create-form";

/**
 * 개설(04 S4 5단계, 02 2.2). create_slot 한 번으로 슬롯 생성과 호스트 참가가 한 트랜잭션에서 처리된다.
 * 실패 코드는 그 값을 고칠 단계로 돌려보낸다(입력 옆에 문구). 화면 판단은 보조이고 최종 판단은 RPC다.
 */
export type CreateStep = 1 | 2 | 3 | 4 | 5;
export type CreateErrorField = "category" | "venue" | "start" | "max" | "womenOnly" | "form";

export type CreateFlowResult =
  | { kind: "created"; slotId: string }
  | { kind: "signedOut" }
  | { kind: "hostGate" }
  | { kind: "requestPlace" }
  /** 바뀐 약관에 다시 동의해야 한다(TERMS_UPDATED) */
  | { kind: "consent" }
  | { kind: "failed"; step: CreateStep; field: CreateErrorField; message: CreateErrorMessage };

/** errors.rpc.<CODE> 문구, 또는 개설에서만 쓰는 문구(createSlot.review.errors.<key>) */
export type CreateErrorMessage = RpcErrorMessage | { kind: "create"; key: "timeConflict" | "approvalRequired" };

const STEP_OF: Partial<Record<string, { step: CreateStep; field: CreateErrorField }>> = {
  CATEGORY_DISABLED: { step: 1, field: "category" },
  VENUE_INVALID: { step: 2, field: "venue" },
  VENUE_NOT_PARTNER: { step: 2, field: "venue" },
  // 직접 입력(JT-313): 허용되지 않은 카테고리, 장소 이름·주소·지역 형식
  FREE_VENUE_NOT_ALLOWED: { step: 2, field: "venue" },
  INVALID_INPUT: { step: 2, field: "venue" },
  START_TOO_SOON: { step: 3, field: "start" },
  START_TOO_FAR: { step: 3, field: "start" },
  END_TOO_LATE: { step: 3, field: "start" },
  VENUE_BUSY: { step: 3, field: "start" },
  TIME_CONFLICT: { step: 3, field: "start" },
  WOMEN_ONLY_HOST_REQUIRED: { step: 4, field: "womenOnly" },
};

export async function runCreateFlow(
  db: Db,
  { input, locale }: { input: CreateInput; locale: Locale },
): Promise<CreateFlowResult> {
  const common = {
    p_category: input.category,
    p_title: input.title,
    p_description: input.note || null,
    p_start: input.start,
    p_duration_min: null,
    p_min: input.min,
    p_max: input.max,
    p_women_only: input.womenOnly,
    p_similar_age: input.similarAge,
    p_main_language: input.language,
    p_details: input.details,
    // 호스트 계정은 항상 공개(D-21, JT-311). DB 트리거도 호스트 행을 true로 고정한다
    p_share_social: true,
  };
  // 목록의 장소는 create_slot, 직접 입력 장소는 create_free_venue_slot(JT-313). 둘 중 하나만 온다(createInputSchema)
  const outcome = input.place
    ? await createFreeVenueSlot(db, {
        ...common,
        p_place_name: input.place.name,
        p_place_address: input.place.address,
        p_area_code: input.place.areaCode,
      })
    : await createSlot(db, { ...common, p_venue_id: input.venueId ?? "" });
  if (outcome.ok) return { kind: "created", slotId: outcome.data.slot_id };

  if (outcome.kind === "business") {
    switch (outcome.code) {
      case "AUTH_REQUIRED":
        return { kind: "signedOut" };
      case "HOST_VERIFICATION_REQUIRED":
        return { kind: "hostGate" };
      case "VENUE_APPROVAL_REQUIRED":
        return { kind: "requestPlace" };
      case "TERMS_UPDATED":
        return { kind: "consent" };
      case "TIME_CONFLICT":
        return { kind: "failed", step: 3, field: "start", message: { kind: "create", key: "timeConflict" } };
      case "APPROVAL_OUT_OF_RANGE": {
        // 승인 시간대가 있으면 시간을, 점포 상시 허용(인원만)이면 인원을 고친다
        const message = rpcErrorMessage(outcome, locale);
        const window = message.kind === "message" && message.values.scope === "window";
        return window
          ? { kind: "failed", step: 3, field: "start", message }
          : { kind: "failed", step: 4, field: "max", message };
      }
    }
    const target = STEP_OF[outcome.code];
    if (target) return { kind: "failed", ...target, message: rpcErrorMessage(outcome, locale) };
  }
  return { kind: "failed", step: 5, field: "form", message: rpcErrorMessage(outcome, locale) };
}
