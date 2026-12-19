import { UserX } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { EmptyState } from "@/components/ui/empty-state";
import { listMyBlocks } from "@/lib/rpc/user";
import { dateLabel } from "@/lib/slot/when";
import { createClient } from "@/lib/supabase/server";
import { BlockedRows, type BlockedRow } from "./blocked-rows";
import { BlockedError, BlockedSignedOut } from "./blocked-states";

/**
 * 차단 목록 본문(04 S8, JT-603). 요청 시점에 세션으로 list_my_blocks를 부른다(내가 차단한 사람의 first name만).
 * 차단당한 쪽에는 이 목록도, 차단 사실도 보이지 않는다.
 */
export async function BlockedScreen() {
  const db = await createClient();
  const { data: claims } = await db.auth.getClaims();
  if (!claims?.claims.sub) return <BlockedSignedOut />;

  const result = await listMyBlocks(db);
  if (!result.ok) return <BlockedError />;

  const t = await getTranslations("blocks");
  if (result.data.length === 0) {
    return <EmptyState icon={UserX} title={t("emptyTitle")} description={t("emptyBody")} />;
  }

  const locale = await getLocale();
  const rows: BlockedRow[] = result.data.map((b) => ({
    userId: b.out_user_id,
    name: b.out_first_name?.trim() || t("someone"),
    blockedOn: t("blockedOn", { date: dateLabel(new Date(b.out_blocked_at), locale) }),
  }));
  return <BlockedRows rows={rows} />;
}
