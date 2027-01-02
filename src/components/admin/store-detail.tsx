import { ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";

import { ICON_PROPS } from "@/components/ui/icon";
import type { AdminStore } from "@/lib/admin/stores";
import type { AreaOption } from "@/lib/admin/venues";
import { Link } from "@/lib/i18n/navigation";
import { TIME_ZONE, type Locale } from "@/lib/i18n/routing";
import { PersonName } from "./person-name";
import { StoreLinkForm, StoreUnlinkForm } from "./store-link-form";

/** 점포 상세(JT-312b): 점포 정보와 제휴 장소 연결·해제 */
export async function StoreDetailView({ store, areas, locale }: { store: AdminStore; areas: AreaOption[]; locale: Locale }) {
  const t = await getTranslations("admin.stores");
  const tStore = await getTranslations("trust.store");
  const tUsers = await getTranslations("admin.users");
  const area = areas.find((a) => a.code === store.areaCode);
  const areaName = area ? (locale === "ko" ? area.labelKo : area.labelEn) : store.areaCode;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: TIME_ZONE });
  const areaLabel = (code: string) => {
    const a = areas.find((x) => x.code === code);
    return a ? (locale === "ko" ? a.labelKo : a.labelEn) : code;
  };

  return (
    <div className="flex flex-col gap-6" data-testid="store-detail">
      <div className="flex flex-col gap-1">
        <h1 className="text-title-lg text-ink">{store.name}</h1>
        <p className="text-body-sm text-muted-foreground">
          {tStore(`types.${store.storeType}`)}, {areaName}
        </p>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body-sm">
        <dt className="text-muted-foreground">{t("owner")}</dt>
        <dd>
          <Link href={`/admin/users/${store.userId}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
            <PersonName person={{ id: store.userId, name: store.owner.name, deleted: store.owner.deleted }} fallback={tUsers("unknownPerson")} />
          </Link>
        </dd>
        <dt className="text-muted-foreground">{t("address")}</dt>
        <dd className="text-ink">{store.address}</dd>
        <dt className="text-muted-foreground">{t("link")}</dt>
        <dd>
          <a
            href={store.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1 text-label text-indigo-600 underline-offset-4 hover:underline"
          >
            {tStore(`urlKinds.${store.urlKind}`)}
            <ExternalLink {...ICON_PROPS} className="size-4" />
          </a>
        </dd>
        <dt className="text-muted-foreground">{t("columns.partner")}</dt>
        <dd className="text-ink" data-testid="store-partner-place">
          {store.partner ? (
            <span className="flex flex-col">
              <Link href={`/admin/venues/${store.partner.id}`} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">
                {store.partner.name}
              </Link>
              {store.linkedAt ? <span className="text-caption text-muted-foreground">{t("linkedAt", { date: date.format(new Date(store.linkedAt)) })}</span> : null}
            </span>
          ) : (
            <span className="text-muted-foreground">{t("notLinked")}</span>
          )}
        </dd>
      </dl>

      {store.partner ? (
        <StoreUnlinkForm userId={store.userId} />
      ) : (
        <StoreLinkForm userId={store.userId} options={store.options.map((o) => ({ id: o.id, label: `${o.name} (${areaLabel(o.areaCode)})` }))} />
      )}
    </div>
  );
}
