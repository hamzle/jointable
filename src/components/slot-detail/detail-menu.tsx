"use client";

import { ChevronLeft, Ellipsis, Flag } from "lucide-react";
import { useTranslations } from "next-intl";
import { DropdownMenu } from "radix-ui";
import * as React from "react";

import { hasSessionCookie, useAuthStatus } from "@/components/shell/auth-status";
import { useSignInPrompt } from "@/components/shell/sign-in-prompt";
import { ReportSheet } from "@/components/report/report-sheet";
import { ICON_PROPS } from "@/components/ui/icon";
import { useRouter } from "@/lib/i18n/navigation";

/** "‹ Back": 앱 안에서 왔으면 뒤로, 링크로 바로 들어왔으면 피드로 */
export function BackButton() {
  const t = useTranslations("slotDetail");
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
      className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-chip pr-3 pl-1 text-label text-ink"
    >
      <ChevronLeft {...ICON_PROPS} className="size-5" />
      {t("back")}
    </button>
  );
}

/**
 * ⋯ 메뉴(04 S3): Report → 모임 신고 시트(04 S8, JT-602). 비로그인이면 로그인 시트를 연다.
 */
export function DetailMenu({ slotId, group }: { slotId: string; group: string }) {
  const t = useTranslations("slotDetail");
  const auth = useAuthStatus();
  const signIn = useSignInPrompt();
  const [reporting, setReporting] = React.useState(false);

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          aria-label={t("menu")}
          className="inline-flex size-11 items-center justify-center rounded-chip text-ink hover:bg-muted"
        >
          <Ellipsis {...ICON_PROPS} className="size-5" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-40 min-w-44 rounded-card border border-border bg-surface p-1 shadow-toast"
          >
            <DropdownMenu.Item
              onSelect={() => {
                const signedOut = auth === "signedOut" || (auth === "loading" && !hasSessionCookie());
                if (signedOut) signIn.open();
                else setReporting(true);
              }}
              className="flex min-h-11 cursor-default items-center gap-2 rounded-input px-3 text-body text-ink outline-none data-highlighted:bg-muted"
            >
              <Flag {...ICON_PROPS} className="size-4" />
              {t("report")}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <ReportSheet open={reporting} onOpenChange={setReporting} slotId={slotId} target={{ kind: "table", group }} />
    </>
  );
}
