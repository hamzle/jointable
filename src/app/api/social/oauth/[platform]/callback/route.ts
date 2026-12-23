import "server-only";

import type { NextRequest } from "next/server";

import { finishOAuth } from "@/lib/social/oauth/flow";

/** SNS OAuth 콜백(JT-503). 제공자 콘솔에 등록하는 Redirect URI: {APP_URL}/api/social/oauth/<platform>/callback */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/social/oauth/[platform]/callback">) {
  const { platform } = await params;
  return finishOAuth(request, platform);
}
