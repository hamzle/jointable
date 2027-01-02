"use client";

import { AtSign, IdCard, Store, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { ICON_PROPS } from "@/components/ui/icon";
import { useRouter } from "@/lib/i18n/navigation";
import { saveIntent } from "@/lib/intent";

/**
 * 호스트 자격 게이트(04 S4, D-21: SNS 주소, 점포 주소 또는 본인 인증). 1단계 전에 막는다. 사전 판단(loadHostAccess)이나
 * create_slot의 HOST_VERIFICATION_REQUIRED(opensHostGate)가 같은 화면을 연다.
 * "Add an account"는 개설 의도(create)를 보존하고 /me/trust로 간다. SNS 주소를 입력하거나 인증한 뒤 다시 시도하면 1단계가 열린다(D-21).
 */
export function HostGate() {
  const t = useTranslations("createSlot.gate");
  const router = useRouter();

  return (
    <section aria-labelledby="host-gate-title" className="flex flex-col gap-4" data-testid="host-gate">
      <ShieldCheck {...ICON_PROPS} className="size-10 text-soju-700" />
      <div className="flex flex-col gap-2">
        <h1 id="host-gate-title" className="text-title text-ink">
          {t("title")}
        </h1>
        <p className="text-body text-ink">{t("body")}</p>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-label text-muted-foreground">{t("choose")}</p>
        <ul className="flex flex-col gap-2">
          {[
            { icon: AtSign, label: t("social") },
            { icon: IdCard, label: t("identity") },
            { icon: Store, label: t("store") },
          ].map(({ icon: Icon, label }) => (
            <li key={label} className="flex items-center gap-3 rounded-card bg-surface-sunken p-3 text-body text-ink">
              <Icon {...ICON_PROPS} className="size-5 shrink-0 text-soju-700" />
              {label}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-body-sm text-muted-foreground">{t("guests")}</p>
      <Button
        className="w-full"
        offlineSafe
        onClick={() => {
          saveIntent({ kind: "create" });
          router.push("/me/trust");
        }}
      >
        {t("go")}
      </Button>
    </section>
  );
}
