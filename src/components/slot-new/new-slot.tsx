import { connection } from "next/server";
import type * as React from "react";

import { BackButton } from "@/components/slot-detail/detail-menu";
import { HostAccessError, loadHostAccess, type HostAccess } from "@/lib/slot/host-access";
import { createClient } from "@/lib/supabase/server";
import { HostGate } from "./host-gate";
import { NewSlotError, NewSlotOnboarding, NewSlotSignedOut, NewSlotStepOne } from "./new-slot-states";

/**
 * 모임 개설 진입(04 S4, JT-301): 비로그인 → 로그인, 온보딩 전 → 온보딩, 호스트 인증 없음 → 게이트, 그 밖 → 1단계.
 * 화면 판단은 보조 수단이며 최종 판단은 create_slot이 한다.
 */
export async function NewSlot() {
  await connection();
  let access: HostAccess;
  try {
    access = await loadHostAccess(await createClient());
  } catch (error) {
    if (error instanceof HostAccessError) console.error("[slot] host access failed", error.step, error.code);
    else console.error("[slot] host access failed");
    return (
      <Shell>
        <NewSlotError />
      </Shell>
    );
  }
  return (
    <Shell>
      {access.kind === "signedOut" ? (
        <NewSlotSignedOut />
      ) : access.kind === "onboarding" ? (
        <NewSlotOnboarding />
      ) : access.kind === "gate" ? (
        <HostGate />
      ) : (
        <NewSlotStepOne />
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4" data-testid="new-slot">
      <div className="flex items-center">
        <BackButton />
      </div>
      {children}
    </div>
  );
}
