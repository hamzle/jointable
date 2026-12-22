import { connection } from "next/server";
import type * as React from "react";

import { BackButton } from "@/components/slot-detail/detail-menu";
import { resolveFeedContext } from "@/lib/entry/resolve";
import type { Locale } from "@/lib/i18n/routing";
import { CreateOptionsError, loadCreateOptions, type CreateOptions } from "@/lib/slot/create-options";
import { HostAccessError, loadHostAccess, type HostAccess } from "@/lib/slot/host-access";
import { createClient } from "@/lib/supabase/server";
import { HostGate } from "./host-gate";
import { CreateWizard } from "./create-wizard";
import { NewSlotError, NewSlotOnboarding, NewSlotConsent, NewSlotRestricted, NewSlotSignedOut } from "./new-slot-states";
import { log } from "@/lib/log";

/**
 * 모임 개설 진입(04 S4, JT-301): 비로그인 → 로그인, 온보딩 전 → 온보딩, 호스트 인증 없음 → 게이트, 그 밖 → 단계(JT-302~).
 * 화면 판단은 보조 수단이며 최종 판단은 create_slot이 한다.
 * requestId(?request=, JT-703): My 요청 카드의 "Host a table here". 승인 요청의 장소를 고른 채 시작한다.
 */
export async function NewSlot({ locale, requestId = null }: { locale: Locale; requestId?: string | null }) {
  await connection();
  let access: HostAccess;
  let options: CreateOptions | null = null;
  try {
    const db = await createClient();
    access = await loadHostAccess(db);
    if (access.kind === "ready") {
      options = await loadCreateOptions(db, { locale, context: await resolveFeedContext(db), now: new Date(), userId: access.userId });
    }
  } catch (error) {
    if (error instanceof HostAccessError || error instanceof CreateOptionsError)
      log.error("slot", "create entry failed", { step: error.step, code: error.code });
    else log.error("slot", "create entry failed");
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
      ) : access.kind === "consent" ? (
        <NewSlotConsent />
      ) : access.kind === "restricted" ? (
        <NewSlotRestricted />
      ) : access.kind === "gate" ? (
        <HostGate />
      ) : options ? (
        // 앞서 본 개설 화면의 상태가 남아 있어도(라우트 상태 보존) 다른 요청으로 들어오면 새로 시작한다(JT-903 M6)
        <CreateWizard key={requestId ?? "new"} {...options} requestId={requestId} />
      ) : null}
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
