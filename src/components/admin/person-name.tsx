import { getTranslations } from "next-intl/server";

import type { PersonRef } from "@/lib/admin/reports";

/**
 * 운영자 화면의 사람 이름. 탈퇴한 계정(D-19)은 이름이 익명(Traveler)이라 "Deleted" 꼬리표를 함께 보인다.
 * 링크 안에 넣어도 되도록 span만 쓴다.
 */
export async function PersonName({ person, fallback }: { person: PersonRef; fallback: string }) {
  const t = await getTranslations("admin.people");
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{person.name ?? fallback}</span>
      {person.deleted ? (
        <span data-testid="person-deleted" className="rounded-chip bg-surface-sunken px-2 py-0.5 text-caption text-muted-foreground">
          {t("deleted")}
        </span>
      ) : null}
    </span>
  );
}
