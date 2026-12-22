import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { RequestDetailView } from "@/components/admin/request-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadRequest, RequestLoadError, type RequestDetail } from "@/lib/admin/venue-requests";
import { loadAreas, VenueLoadError, type AreaOption } from "@/lib/admin/venues";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

// 장소 요청 한 건과 처리(JT-805). id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다.
// ?venue=<id>: 방금 추가한 확인된 장소를 승인 폼에서 골라 둔다
export default function AdminRequestPage({ params, searchParams }: PageProps<"/[locale]/admin/requests/[id]">) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <RequestFromParams params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function RequestFromParams({
  params,
  searchParams,
}: {
  params: PageProps<"/[locale]/admin/requests/[id]">["params"];
  searchParams: PageProps<"/[locale]/admin/requests/[id]">["searchParams"];
}) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.requests");
  return (
    <>
      <Link href="/admin/requests" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <RequestContent locale={locale as Locale} id={id} searchParams={searchParams} />
    </>
  );
}

async function RequestContent({
  locale,
  id,
  searchParams,
}: {
  locale: Locale;
  id: string;
  searchParams: PageProps<"/[locale]/admin/requests/[id]">["searchParams"];
}) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.requests");
  const raw = await searchParams;
  const selectedVenueId = typeof raw.venue === "string" ? raw.venue : null;

  let request: RequestDetail | null;
  let areas: AreaOption[];
  try {
    [request, areas] = await Promise.all([loadRequest(id), loadAreas()]);
  } catch (error) {
    log.error("admin", "request load failed", {
      step: error instanceof RequestLoadError || error instanceof VenueLoadError ? error.step : "thrown",
      code: error instanceof RequestLoadError || error instanceof VenueLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!request) return <h1 className="text-title-lg text-ink">{t("notFound")}</h1>;
  return <RequestDetailView request={request} areas={areas} selectedVenueId={selectedVenueId} locale={locale} />;
}
