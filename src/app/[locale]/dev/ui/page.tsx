import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import type { Locale } from "@/lib/i18n/routing";
import { UiGallery } from "@/components/dev/ui-gallery";

// 개발용 공통 컴포넌트 갤러리. Playwright의 axe·터치 영역 검사(e2e/ui-components.spec.ts)가 이 페이지를 본다.
// 운영 빌드에서는 404다.
export default async function UiGalleryPage({ params }: PageProps<"/[locale]/dev/ui">) {
  if (process.env.NODE_ENV === "production") notFound();
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  return <UiGallery />;
}
