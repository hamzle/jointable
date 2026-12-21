import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { TableDetailView } from "@/components/admin/table-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadAdminTable, TableLoadError, tableReportParam, type AdminTable } from "@/lib/admin/tables";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

type Props = PageProps<"/[locale]/admin/tables/[id]">;

// 모임 상세와 강제 취소(JT-804). id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다.
// ?report=<신고 id>는 신고 화면에서 넘어온 관련 신고(취소 기록에 연결)
export default function AdminTablePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <TableFromParams params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function TableFromParams({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.tables");
  return (
    <>
      <Link href="/admin/tables" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <TableContent locale={locale as Locale} id={id} searchParams={searchParams} />
    </>
  );
}

async function TableContent({ locale, id, searchParams }: { locale: Locale; id: string; searchParams: Props["searchParams"] }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.tables");
  const raw = await searchParams;
  const reportId = tableReportParam.parse(typeof raw.report === "string" ? raw.report : undefined);

  let table: AdminTable | null;
  try {
    table = await loadAdminTable(id);
  } catch (error) {
    log.error("admin", "table load failed", {
      step: error instanceof TableLoadError ? error.step : "thrown",
      code: error instanceof TableLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!table) return <h1 className="text-title-lg text-ink">{t("notFound")}</h1>;
  return <TableDetailView table={table} locale={locale} reportId={reportId} />;
}
