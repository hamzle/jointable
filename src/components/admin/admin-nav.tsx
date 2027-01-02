"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Link, usePathname } from "@/lib/i18n/navigation";
import { cn } from "@/lib/utils";

/** 운영자 화면 메뉴(JT-802). 현재 화면은 aria-current로 알린다 */
const ITEMS = [
  { href: "/admin", key: "home", match: (path: string) => path === "/admin" },
  { href: "/admin/reports", key: "reports", match: (path: string) => path.startsWith("/admin/reports") },
  { href: "/admin/requests", key: "requests", match: (path: string) => path.startsWith("/admin/requests") },
  { href: "/admin/verifications", key: "verifications", match: (path: string) => path.startsWith("/admin/verifications") },
  { href: "/admin/tables", key: "tables", match: (path: string) => path.startsWith("/admin/tables") },
  { href: "/admin/venues", key: "venues", match: (path: string) => path.startsWith("/admin/venues") },
  { href: "/admin/hotels", key: "hotels", match: (path: string) => path.startsWith("/admin/hotels") },
  { href: "/admin/stores", key: "stores", match: (path: string) => path.startsWith("/admin/stores") },
  { href: "/admin/users", key: "users", match: (path: string) => path.startsWith("/admin/users") },
] as const;

export function AdminNav() {
  return (
    <React.Suspense fallback={<AdminNavView pathname={null} />}>
      <AdminNavWithPath />
    </React.Suspense>
  );
}

function AdminNavWithPath() {
  return <AdminNavView pathname={usePathname()} />;
}

function AdminNavView({ pathname }: { pathname: string | null }) {
  const t = useTranslations("admin.nav");
  return (
    <nav aria-label={t("label")}>
      <ul className="flex flex-wrap gap-1">
        {ITEMS.map((item) => {
          const current = pathname !== null && item.match(pathname);
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-input px-3 text-label",
                  current ? "bg-surface-sunken text-ink" : "text-muted-foreground hover:text-ink",
                )}
              >
                {t(item.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
