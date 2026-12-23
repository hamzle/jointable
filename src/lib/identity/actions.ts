"use server";

import { createClient } from "@/lib/supabase/server";
import { runStartIdentity, type StartIdentityResult } from "./flow";

/** 신뢰 인증 화면의 "Verify your ID"(04 S6, JT-504). 성공하면 브라우저가 Veriff 화면으로 이동한다 */
export async function startIdentityAction(): Promise<StartIdentityResult> {
  return runStartIdentity(await createClient());
}
