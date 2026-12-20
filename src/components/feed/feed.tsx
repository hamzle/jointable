import { Soup } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";

import { EmptyState } from "@/components/ui/empty-state";
import { resolveFeedContext } from "@/lib/entry/resolve";
import { parseFeedFilters, type FeedSearchParams } from "@/lib/feed/filters";
import { FeedLoadError, loadFeed, type FeedResult } from "@/lib/feed/query";
import { loadFeedViewer } from "@/lib/feed/viewer";
import type { FeedViewer } from "@/lib/slot/card-action";
import type { Locale } from "@/lib/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { FeedError } from "./feed-error";
import { FeedFilters } from "./feed-filters";
import { GroupTabs } from "./group-tabs";
import { HostTableButton } from "./host-table-button";
import { LiveFeed } from "./live-feed";
import { log } from "@/lib/log";

/**
 * 피드 목록(04 S2): 그룹 탭 → 필터 → 카드 목록(또는 빈 상태·오류) → "Host a table".
 * 검색 매개변수와 쿠키를 읽으므로 페이지에서 Suspense로 감싼다.
 * 실시간 갱신과 카드 행동 버튼은 LiveFeed(클라이언트)가 맡는다.
 */
export async function Feed({ locale, searchParams }: { locale: Locale; searchParams: Promise<FeedSearchParams> }) {
  await connection();
  const filters = parseFeedFilters(await searchParams);
  const supabase = await createClient();
  const context = await resolveFeedContext(supabase);
  const now = new Date();
  const t = await getTranslations({ locale, namespace: "feed.list" });

  let feed: FeedResult;
  let viewer: FeedViewer;
  try {
    [feed, viewer] = await Promise.all([
      loadFeed(supabase, { filters, locale, now, context }),
      loadFeedViewer(supabase, now),
    ]);
  } catch (error) {
    // 개인정보 없이 단계와 오류 코드만 남긴다
    if (error instanceof FeedLoadError) log.error("feed", "load failed", { step: error.step, code: error.code });
    else log.error("feed", "load failed");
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
        <LiveFeed slots={feed.slots} now={now.toISOString()} viewer={viewer} />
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
