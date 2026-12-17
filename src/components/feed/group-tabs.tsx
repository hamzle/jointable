import { getTranslations } from "next-intl/server";

import { feedQueryString, type FeedFilters } from "@/lib/feed/filters";
import { Link } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { cn } from "@/lib/utils";

/**
 * 그룹 탭(Dine / Explore / Show, 04 S2). enabled 카테고리의 그룹이 2개 이상일 때만 그린다.
 * 그룹 목록은 activity_categories 행에서 오고, 이름만 messages의 feed.groups.<group_code>로 찾는다.
 */
/** activity_categories.group_code의 CHECK 값. 이름이 없는 그룹은 코드 그대로 보인다. */
const GROUP_KEYS = ["dining", "tour", "show"] as const;

export async function GroupTabs({
  locale,
  groups,
  active,
  filters,
}: {
  locale: Locale;
  groups: string[];
  active: string;
  filters: FeedFilters;
}) {
  const t = await getTranslations({ locale, namespace: "feed.groups" });

  return (
    <nav aria-label={t("label")} data-testid="group-tabs">
      <ul className="flex border-b border-border">
        {groups.map((group) => {
          const selected = group === active;
          const key = labelKey(group);
          // 그룹을 바꾸면 카테고리 선택은 비운다(다른 그룹의 카테고리이므로)
          const href = `/${feedQueryString({ ...filters, group, cat: undefined })}`;
          return (
            <li key={group} className="flex flex-1">
              <Link
                href={href}
                scroll={false}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "-mb-px flex min-h-11 flex-1 items-center justify-center border-b-2 text-label",
                  selected ? "border-primary text-soju-700" : "border-transparent text-muted-foreground",
                )}
              >
                {key ? t(key) : group}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function labelKey(group: string) {
  return GROUP_KEYS.find((key) => key === group);
}
