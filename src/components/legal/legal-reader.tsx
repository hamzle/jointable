"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { Button } from "@/components/ui/button";
import type { LegalDoc } from "@/lib/legal/documents";
import { LegalDocument } from "./legal-document";

/**
 * 동의 화면 안에서 본문을 펼쳐 읽는다(시트를 떠나지 않아 입력이 남는다).
 * 버튼이 펼친 영역을 aria-controls로 가리키고, 영역은 스크롤되며 키보드로도 스크롤할 수 있다(tabIndex).
 */
export function LegalReader({ doc }: { doc: LegalDoc }) {
  const t = useTranslations("onboarding.read");
  const tLegal = useTranslations("legal");
  const [open, setOpen] = React.useState(false);
  const regionId = React.useId();
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="quiet"
        size="sm"
        offlineSafe
        aria-expanded={open}
        aria-controls={regionId}
        className="self-start"
        onClick={() => setOpen((v) => !v)}
        data-testid={`read-${doc}`}
      >
        {open ? t("hide") : t(doc)}
      </Button>
      {open ? (
        <div
          id={regionId}
          role="region"
          aria-label={tLegal("documentLabel", { title: tLegal(`${doc}.title`) })}
          tabIndex={0}
          className="max-h-72 overflow-y-auto rounded-card border border-border bg-surface p-3"
        >
          <LegalDocument doc={doc} headingLevel={3} />
        </div>
      ) : null}
    </div>
  );
}
