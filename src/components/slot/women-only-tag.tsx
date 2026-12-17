import { ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";

import { ICON_PROPS } from "@/components/ui/icon";
import { cn } from "@/lib/utils";

/** 여성 전용 태그(05 6.7): plum-100 / plum-600 + ShieldCheck */
export function WomenOnlyTag({ className }: { className?: string }) {
  const t = useTranslations("badges");
  return (
    <span
      data-slot="women-only-tag"
      className={cn("inline-flex items-center gap-1 rounded-chip bg-plum-100 px-2 py-0.5 text-caption text-plum-600", className)}
    >
      <ShieldCheck {...ICON_PROPS} className="size-4" />
      {t("womenOnly")}
    </span>
  );
}
