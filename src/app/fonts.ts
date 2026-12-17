import localFont from "next/font/local";

// Pretendard Variable (자체 호스팅). 서브셋 분할은 JT-002에서 검토한다.
export const pretendard = localFont({
  src: "../../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2",
  weight: "45 920",
  display: "swap",
  variable: "--font-pretendard",
});
