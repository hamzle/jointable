"use client";

import { Bell, CalendarDays, CircleUser, Soup, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";

import { ICON_PROPS } from "@/components/ui/icon";
import { Link, usePathname } from "@/lib/i18n/navigation";
import type { Intent } from "@/lib/intent";
import { cn } from "@/lib/utils";
import { hasSessionCookie, useAuthStatus } from "./auth-status";
import { useSignInPrompt } from "./sign-in-prompt";
import { useUnreadCount } from "./use-unread-count";

/**
 * 하단 탭 4개 (04 1절, 05 6.7절): 높이 56 + safe-area, 선택 탭은 soju-700 글자와 채운 아이콘.
 * 비로그인 사용자가 My·Alerts·Me를 누르면 이동하지 않고 로그인 시트를 연다(이동할 탭을 의도로 보존).
 */
type Tab = {
  key: "tables" | "my" | "alerts" | "me";
  href: "/" | Extract<Intent, { kind: "navigate" }>["to"];
  icon: LucideIcon;
  requiresSignIn: boolean;
  isActive: (pathname: string) => boolean;
};

const TABS: Tab[] = [
  { key: "tables", href: "/", icon: Soup, requiresSignIn: false, isActive: (p) => p === "/" || p.startsWith("/slots") },
  { key: "my", href: "/my", icon: CalendarDays, requiresSignIn: true, isActive: (p) => p.startsWith("/my") },
  { key: "alerts", href: "/notifications", icon: Bell, requiresSignIn: true, isActive: (p) => p.startsWith("/notifications") },
  { key: "me", href: "/me", icon: CircleUser, requiresSignIn: true, isActive: (p) => p.startsWith("/me") },
];

/**
 * 현재 경로는 Suspense 안에서 읽는다. 동적 경로(/slots/[id])의 정적 셸에서는 선택 탭 없이 그리고,
 * 요청 시점에 선택 탭이 채워진다.
 */
export function TabBar() {
  return (
    <React.Suspense fallback={<TabBarView pathname={null} />}>
      <TabBarWithPath />
    </React.Suspense>
  );
}

function TabBarWithPath() {
  return <TabBarView pathname={usePathname()} />;
}

function TabBarView({ pathname }: { pathname: string | null }) {
  const t = useTranslations("tabs");
  const auth = useAuthStatus();
  const signIn = useSignInPrompt();
  const unread = useUnreadCount();
  const tAlerts = useTranslations("notifications");

  return (
    <nav
      aria-label={t("label")}
      className="fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-md border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex h-(--jt-tabbar-height)">
        {TABS.map(({ key, href, icon: Icon, requiresSignIn, isActive }) => {
          const active = pathname !== null && isActive(pathname);
          return (
            <li key={key} className="flex flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                onClick={(event) => {
                  const signedOut = auth === "signedOut" || (auth === "loading" && !hasSessionCookie());
                  if (requiresSignIn && href !== "/" && signedOut) {
                    event.preventDefault();
                    signIn.open({ kind: "navigate", to: href });
                  }
                }}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 text-caption",
                  active ? "text-soju-700" : "text-muted-foreground",
                )}
              >
                <span className="relative">
                  <Icon {...ICON_PROPS} className={cn("size-6", active && "fill-soju-100")} />
                  {key === "alerts" && unread ? (
                    <span
                      aria-hidden
                      className="absolute -top-1 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-indigo-600 px-1 text-caption leading-none text-primary-foreground"
                      data-testid="unread-badge"
                    >
                      {unread > 9 ? "9+" : unread}
                    </span>
                  ) : null}
                </span>
                {t(key)}
                {key === "alerts" && unread ? <span className="sr-only">{` ${tAlerts("badge", { count: unread })}`}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
