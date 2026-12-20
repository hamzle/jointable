import "server-only";
// 고객지원 연락처(JT-505). SUPPORT_EMAIL(서버 전용)이 올바른 주소일 때만 mailto 링크를 만든다.
// 제목만 넣고 개인정보(이름·이메일·계정 id)는 넣지 않는다.
import { z } from "zod";

const emailSchema = z.email();

export function supportMailto(subject: string): string | null {
  const parsed = emailSchema.safeParse(process.env.SUPPORT_EMAIL?.trim());
  if (!parsed.success) return null;
  return `mailto:${parsed.data}?subject=${encodeURIComponent(subject)}`;
}
