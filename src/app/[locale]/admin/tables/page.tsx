import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { z } from "zod";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { IdLookup } from "@/components/admin/id-lookup";
import { ActiveTables } from "@/components/admin/tables-index";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadActiveTables, TableLoadError, type AdminTableRow } from "@/lib/admin/tables";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 모임 관리(JT-804): id로 열기 + 예정·진행 중인 모임. ?id=<uuid>면 상세로 보낸다
export default async function AdminTablesPage({ params, searchParams }: PageProps<"/[locale]/admin/tables">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.tables");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description")}</p>
      </div>
      <Suspense fallback={<div className="h-64 w-full rounded-card bg-surface-sunken" aria-hidden />}>
        <TablesContent locale={locale as Locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function TablesContent({ locale, searchParams }: { locale: Locale; searchParams: PageProps<"/[locale]/admin/tables">["searchParams"] }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  const raw = await searchParams;
  const id = typeof raw.id === "string" ? raw.id.trim() : undefined;
  if (id && z.uuid().safeParse(id).success) redirect({ href: `/admin/tables/${id.toLowerCase()}`, locale });

  let rows: AdminTableRow[] | null;
  try {
    rows = await loadActiveTables();
  } catch (error) {
    log.error("admin", "tables load failed", {
      step: error instanceof TableLoadError ? error.step : "thrown",
      code: error instanceof TableLoadError ? error.code : undefined,
    });
    rows = null;
  }
  return (
    <div className="flex flex-col gap-6">
      <IdLookup action="/admin/tables" namespace="admin.tables.lookup" invalid={Boolean(id)} testId="table-lookup" />
      <ActiveTables rows={rows} locale={locale} />
    </div>
  );
}
