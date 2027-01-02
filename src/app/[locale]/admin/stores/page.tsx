import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { StoresTable } from "@/components/admin/stores-index";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadStores, StoreLoadError, type AdminStoreRow } from "@/lib/admin/stores";
import { loadAreas, VenueLoadError, type AreaOption } from "@/lib/admin/venues";
import { redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 점포 관리(JT-312b): 점포 호스트 목록. 연결·해제는 상세 화면에서
export default async function AdminStoresPage({ params }: PageProps<"/[locale]/admin/stores">) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.stores");

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{t("title")}</h1>
        <p className="text-body-sm text-muted-foreground">{t("description")}</p>
      </div>
      <Suspense fallback={<div className="h-64 w-full rounded-card bg-surface-sunken" aria-hidden />}>
        <StoresContent locale={locale as Locale} />
      </Suspense>
    </>
  );
}

async function StoresContent({ locale }: { locale: Locale }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;

  let rows: AdminStoreRow[] | null;
  let areas: AreaOption[] = [];
  try {
    [rows, areas] = await Promise.all([loadStores(), loadAreas()]);
  } catch (error) {
    log.error("admin", "stores load failed", {
      step: error instanceof StoreLoadError || error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof StoreLoadError || error instanceof VenueLoadError ? error.code : undefined,
    });
    rows = null;
  }
  return <StoresTable rows={rows} areas={areas} locale={locale} />;
}
