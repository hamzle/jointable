import { Soup } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";

import { SlotCard } from "@/components/slot/slot-card";
import { EmptyState } from "@/components/ui/empty-state";
import { resolveFeedContext } from "@/lib/entry/resolve";
import { parseFeedFilters, type FeedSearchParams } from "@/lib/feed/filters";
import { FeedLoadError, loadFeed, type FeedResult } from "@/lib/feed/query";
import type { Locale } from "@/lib/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { FeedError } from "./feed-error";
import { FeedFilters } from "./feed-filters";
import { GroupTabs } from "./group-tabs";
import { HostTableButton } from "./host-table-button";

/**
 * 피드 목록(04 S2): 그룹 탭 → 필터 → 카드 목록(또는 빈 상태·오류) → "Host a table".
 * 검색 매개변수와 쿠키를 읽으므로 페이지에서 Suspense로 감싼다.
 * 카드의 행동 버튼(참여 규칙)은 JT-206, 실시간 갱신은 JT-205에서 붙인다.
 */
export async function Feed({ locale, searchParams }: { locale: Locale; searchParams: Promise<FeedSearchParams> }) {
  await connection();
  const filters = parseFeedFilters(await searchParams);
  const supabase = await createClient();
  const context = await resolveFeedContext(supabase);
  const now = new Date();
  const t = await getTranslations({ locale, namespace: "feed.list" });

  let feed: FeedResult;
  try {
    feed = await loadFeed(supabase, { filters, locale, now, context });
  } catch (error) {
    // 개인정보 없이 단계와 오류 코드만 남긴다
    if (error instanceof FeedLoadError) console.error("[feed] load failed", error.step, error.code);
    else console.error("[feed] load failed");
    return (
      <section aria-labelledby="feed-title" className="flex flex-col gap-4">
        <h2 id="feed-title" className="sr-only">
          {t("title")}
        </h2>
        <FeedError />
      </section>
    );
  }

  return (
    <section aria-labelledby="feed-title" className="flex flex-col gap-4" data-testid="feed">
      <h2 id="feed-title" className="sr-only">
        {t("title")}
      </h2>
      {feed.activeGroup ? (
        <GroupTabs locale={locale} groups={feed.groups} active={feed.activeGroup} filters={feed.filters} />
      ) : null}
      <FeedFilters
        filters={feed.filters}
        categories={feed.categories}
        areas={feed.areas}
        area={feed.area}
        contextArea={feed.contextArea}
        showAreaSwitch={context?.kind === "hotel"}
      />
      {feed.slots.length ? (
        <ul className="flex flex-col gap-3" data-testid="feed-list">
          {feed.slots.map((slot) => (
            <li key={slot.id}>
              <SlotCard slot={slot} now={now} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={Soup}
          title={t("emptyTitle")}
          description={t("emptyBody")}
          action={<HostTableButton />}
          className="py-8"
        />
      )}
      {feed.slots.length ? (
        <div className="sticky bottom-[calc(var(--jt-tabbar-height)+env(safe-area-inset-bottom)+--spacing(4))] z-20 flex justify-center">
          <HostTableButton />
        </div>
      ) : null}
    </section>
  );
}
