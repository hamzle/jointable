import "server-only";

import type { NextRequest } from "next/server";

import { startOAuth } from "@/lib/social/oauth/flow";

/** SNS OAuth 인증 시작(JT-503). 신뢰 인증 화면의 "Verify with X"가 여기로 온다 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/social/oauth/[platform]/start">) {
  const { platform } = await params;
  return startOAuth(request, platform);
}
