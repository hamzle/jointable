"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";

/** 브라우저 인쇄 창 열기(JT-807). PDF는 인쇄 창의 'PDF로 저장'으로 만든다 */
export function PrintButton() {
  const t = useTranslations("admin.venues.print");
  return (
    <Button type="button" offlineSafe onClick={() => window.print()} className="self-start">
      {t("printButton")}
    </Button>
  );
}
