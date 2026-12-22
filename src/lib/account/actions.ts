"use server";

import { createClient } from "@/lib/supabase/server";
import { runDeleteAccount, type DeleteAccountResult } from "./delete";

/** Me 화면의 "Delete account"(04 S10). 본인 확인과 처리 순서는 서버 흐름이 정한다 */
export async function deleteAccountAction(): Promise<DeleteAccountResult> {
  return runDeleteAccount(await createClient());
}
