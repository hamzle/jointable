import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { StoreDetailView } from "@/components/admin/store-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadAdminStore, StoreLoadError } from "@/lib/admin/stores";
import { loadAreas, VenueLoadError } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

type Props = PageProps<"/[locale]/admin/stores/[id]">;

// 점포 상세(JT-312b): 점포 정보, 제휴 장소 연결·해제. id(점포 계정의 사용자 id)는 Suspense 안에서만 읽는다
export default function AdminStorePage({ params }: Props) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <StoreFromParams params={params} />
    </Suspense>
  );
}

async function StoreFromParams({ params }: Pick<Props, "params">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.stores");
  return (
    <>
      <Link href="/admin/stores" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <StoreContent locale={locale as Locale} id={id} />
    </>
  );
}

async function StoreContent({ locale, id }: { locale: Locale; id: string }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.stores");

  let loaded: Awaited<ReturnType<typeof load>>;
  try {
    loaded = await load(id);
  } catch (error) {
    log.error("admin", "store load failed", {
      step: error instanceof StoreLoadError || error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof StoreLoadError || error instanceof VenueLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!loaded) return <h1 className="text-title-lg text-ink">{t("notFound")}</h1>;
  return <StoreDetailView store={loaded.store} areas={loaded.areas} locale={locale} />;
}

async function load(id: string) {
  const store = await loadAdminStore(id);
  if (!store) return null;
  return { store, areas: await loadAreas() };
}
