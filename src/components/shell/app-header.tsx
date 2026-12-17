import { LocaleSwitcher } from "@/components/locale-switcher";
import { Link } from "@/lib/i18n/navigation";

/** 상단 머리글: 워드마크(05 7절, 브랜드 이름이라 번역하지 않는다)와 언어 선택 */
export function AppHeader() {
  return (
    <header className="flex items-center justify-between px-4 py-2">
      <Link href="/" className="inline-flex min-h-11 items-center text-title-lg font-extrabold text-ink">
        JoinTable
      </Link>
      <LocaleSwitcher />
    </header>
  );
}
