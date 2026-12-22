// 알림 한 건을 이메일 한 통으로(04 S7, JT-605). 문구는 인앱 알림과 같은 키(notifications.types)를 쓴다.
// HTML은 스타일 없이 기본 태그만 쓰고(디자인 토큰을 쓸 수 없는 메일 클라이언트), 값은 모두 이스케이프한다.
import { createTranslator } from "next-intl";

import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/routing";
import type { NotificationView } from "@/lib/notifications/view";
import { timeLabel } from "@/lib/slot/when";

export type EmailContent = { subject: string; text: string; html: string };

const SUBJECT_MAX = 120;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function emailContent({
  view,
  locale,
  messages,
  appUrl,
  unsubscribeUrl,
}: {
  view: NotificationView;
  locale: Locale;
  messages: Messages;
  appUrl: string;
  unsubscribeUrl: string;
}): EmailContent {
  const tn = createTranslator({ locale, messages, namespace: "notifications" });
  const te = createTranslator({ locale, messages, namespace: "email" });
  const v = view.values;
  const line =
    view.type === "unknown"
      ? tn("types.unknown")
      : tn(`types.${view.type}`, {
          title: v.title ?? tn("untitled", { group: v.group }),
          group: v.group,
          n: v.n,
          venue: v.venue ?? tn("somePlace"),
          place: v.place ?? tn("somePlace"),
          platform: v.platform,
          time: v.start ? timeLabel(new Date(v.start), locale) : "none",
        });
  const subject = line.length > SUBJECT_MAX ? `${line.slice(0, SUBJECT_MAX - 1)}…` : line;
  const openUrl = `${appUrl}${view.href ?? "/notifications"}`;
  const meUrl = `${appUrl}/me`;
  const privacyUrl = `${appUrl}/privacy`;

  const text = [
    line,
    "",
    `${te("open")}: ${openUrl}`,
    "",
    "--",
    te("signature"),
    te("why"),
    te("manage", { url: meUrl }),
    te("unsubscribe", { url: unsubscribeUrl }),
    te("privacy", { url: privacyUrl }),
    "",
  ].join("\n");

  const link = (href: string, label: string) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const html = [
    `<!doctype html><html lang="${escapeHtml(locale)}"><body>`,
    `<p>${escapeHtml(line)}</p>`,
    `<p>${link(openUrl, te("open"))}</p>`,
    "<hr>",
    `<p>${escapeHtml(te("signature"))}<br>${escapeHtml(te("why"))}<br>`,
    `${link(meUrl, te("manage", { url: meUrl }))}<br>`,
    `${link(unsubscribeUrl, te("unsubscribe", { url: unsubscribeUrl }))}<br>`,
    `${link(privacyUrl, te("privacy", { url: privacyUrl }))}</p>`,
    "</body></html>",
  ].join("");

  return { subject, text, html };
}
