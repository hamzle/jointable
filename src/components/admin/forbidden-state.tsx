import { ShieldAlert } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Link } from "@/lib/i18n/navigation";

/** 운영자가 아닐 때 보이는 403 상태. proxy의 403 화면과 페이지 가드(proxy를 거치지 않은 경우 대비)가 함께 쓴다 */
export async function ForbiddenState() {
  const t = await getTranslations("forbidden");
  return (
    <EmptyState
      icon={ShieldAlert}
      title={t("title")}
      description={t("description")}
      action={
        <Button asChild variant="secondary">
          <Link href="/">{t("home")}</Link>
        </Button>
      }
    />
  );
}
