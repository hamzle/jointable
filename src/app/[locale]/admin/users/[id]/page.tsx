import { getTranslations, setRequestLocale } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";

import { ForbiddenState } from "@/components/admin/forbidden-state";
import { UserDetailView } from "@/components/admin/user-detail";
import { ADMIN_MFA_PATH } from "@/lib/admin/access";
import { operatorSession } from "@/lib/admin/guard";
import { loadAdminUser, reportParam, UserLoadError, type AdminUser } from "@/lib/admin/users";
import { Link, redirect } from "@/lib/i18n/navigation";
import type { Locale } from "@/lib/i18n/routing";
import { log } from "@/lib/log";

type Props = PageProps<"/[locale]/admin/users/[id]">;

// 사용자 상세와 정지·해제(JT-803). id는 빌드 때 알 수 없으므로 params는 Suspense 안에서만 읽는다.
// ?report=<신고 id>는 신고 화면에서 넘어온 관련 신고(정지 이력에 연결)
export default function AdminUserPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<div className="h-96 w-full rounded-card bg-surface-sunken" aria-hidden />}>
      <UserFromParams params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function UserFromParams({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { locale, id } = await params;
  setRequestLocale(locale as Locale);
  const t = await getTranslations("admin.users");
  return (
    <>
      <Link href="/admin/users" className="inline-flex min-h-11 items-center self-start text-label text-primary underline-offset-4 hover:underline">
        {t("back")}
      </Link>
      <UserContent locale={locale as Locale} id={id} searchParams={searchParams} />
    </>
  );
}

async function UserContent({ locale, id, searchParams }: { locale: Locale; id: string; searchParams: Props["searchParams"] }) {
  await connection();
  const session = await operatorSession();
  if (session.access === "mfa_required") redirect({ href: ADMIN_MFA_PATH, locale });
  if (session.access !== "ok") return <ForbiddenState />;
  const t = await getTranslations("admin.users");
  const raw = await searchParams;
  const reportId = reportParam.parse(typeof raw.report === "string" ? raw.report : undefined);

  let user: AdminUser | null;
  try {
    user = await loadAdminUser(id);
  } catch (error) {
    log.error("admin", "user load failed", {
      step: error instanceof UserLoadError ? error.step : "thrown",
      code: error instanceof UserLoadError ? error.code : undefined,
    });
    return (
      <p className="text-body text-danger-600" role="alert">
        {t("error")}
      </p>
    );
  }
  if (!user) return <h1 className="text-title-lg text-ink">{t("notFound")}</h1>;
  return <UserDetailView user={user} locale={locale} reportId={reportId} operatorId={session.operatorId} />;
}
