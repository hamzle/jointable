import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "JoinTable",
};

// 로케일(<html lang>)과 next-intl 연결은 JT-003에서 한다.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-dvh bg-background font-sans text-body text-foreground">
        <div className="mx-auto min-h-dvh w-full max-w-md">{children}</div>
      </body>
    </html>
  );
}
