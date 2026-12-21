import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { IdLookup } from "@/components/admin/id-lookup";
import { SuspendedUsers } from "@/components/admin/users-index";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadSuspendedUsers, UserLoadError, type SuspendedUserRow } from "@/lib/admin/users";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 사용자(JT-803): id로 열기 + 정지 중인 사용자. ?id=<uuid>면 상세로 보낸다
export default async function AdminUsersPage({ params, searchParams }: PageProps<"/[locale]/admin/users">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.users");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description")}</p>
      </div>
      <Suspense fallback={<div className="h-64 w-full rounded-card bg-surface-sunken" aria-hidden />}>
        <UsersContent locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function UsersContent({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/users">["searchParams"] }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  const raw = await searchParams;
  const id = typeof raw.id === "string" ? raw.id.trim() : undefined;
  if (id && z.uuid().safeParse(id).success) redirect({ href: `/admin/users/${id.toLowerCase()}`, locale });

  let rows: SuspendedUserRow[] | null;
  try {
    rows = await loadSuspendedUsers();
  } catch (error) {
    log.error("admin", "suspended users load failed", {
      step: error instanceof UserLoadError ? error.step : "thrown",
      code: error instanceof UserLoadError ? error.code : undefined,
    });
    rows = null;
  }
  return (
    <div className="flex flex-col gap-6">
      <IdLookup action="/admin/users" namespace="admin.users.lookup" invalid={Boolean(id)} testId="user-lookup" />
      <SuspendedUsers rows={rows} locale={locale} />
    </div>
  );
}
