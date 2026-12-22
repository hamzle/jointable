import type * as React from "react";

import { BackButton } from "@/components/slot-detail/detail-menu";
import { HostGate } from "@/components/slot-new/host-gate";
import { NewSlotOnboarding, NewSlotConsent, NewSlotRestricted, NewSlotSignedOut } from "@/components/slot-new/new-slot-states";
import { resolveFeedContext } from "@/lib/entry/resolve";
import { createClient } from "@/lib/supabase/server";
import { loadRequestEntry, RequestOptionsError, type RequestEntry } from "@/lib/venue-request/options";
import { RequestForm } from "./request-form";
import { RequestError, RequestNotAllowed } from "./request-states";
import { log } from "@/lib/log";

/**
 * 장소 요청 화면 본문(04 S4b, JT-701). 요청 시점에 세션으로 진입을 판단한다.
 * 비로그인·온보딩 전은 개설과 같은 안내(로그인 후 개설 화면으로), 인증이 없으면 호스트 인증 게이트,
 * 비제휴 요청을 받지 않는 카테고리면 진입할 수 없다는 안내.
 */
export async function RequestPlace({ categoryParam, locale }: { categoryParam: string | null; locale: string }) {
  let entry: RequestEntry;
  try {
    const db = await createClient();
    entry = await loadRequestEntry(db, { categoryParam, locale, context: await resolveFeedContext(db) });
  } catch (error) {
    if (error instanceof RequestOptionsError) log.error("venue-request", "entry failed", { step: error.step, code: error.code });
    else log.error("venue-request", "entry failed");
    return (
      <Shell>
        <RequestError />
      </Shell>
    );
  }
  return (
    <Shell>
      {entry.kind === "signedOut" ? (
        <NewSlotSignedOut />
      ) : entry.kind === "onboarding" ? (
        <NewSlotOnboarding />
      ) : entry.kind === "consent" ? (
        <NewSlotConsent />
      ) : entry.kind === "restricted" ? (
        <NewSlotRestricted />
      ) : entry.kind === "gate" ? (
        <HostGate />
      ) : entry.kind === "notAllowed" ? (
        <RequestNotAllowed />
      ) : (
        <RequestForm category={entry.category} alternatives={entry.alternatives} />
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4" data-testid="request-place">
      <div className="flex items-center">
        <BackButton />
      </div>
      {children}
    </div>
  );
}
