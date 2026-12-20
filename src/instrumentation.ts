// 서버 오류 수집(JT-906): 서버 컴포넌트, Route Handler, Server Action, proxy에서 잡히지 않은 오류를 한 줄 JSON으로 남긴다.
// 사용자에게는 오류 화면(error.tsx)과 digest만 보이고, 상세는 서버 로그에만 있다.
import type { Instrumentation } from "next";

import { errorFields, log } from "@/lib/log";

export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  log.error("request", "unhandled error", {
    ...errorFields(error),
    digest: typeof error === "object" && error && "digest" in error ? String(error.digest) : undefined,
    method: request.method,
    path: request.path,
    route: context.routePath,
    routeType: context.routeType,
    routerKind: context.routerKind,
    renderSource: "renderSource" in context ? context.renderSource : undefined,
  });
};
