import "server-only";
// 크론 감시(JT-901). cron_health()(service role 전용)를 읽어 잡별 상태를 만든다.
// 응답에는 잡 이름·상태·시각만 담는다(개인정보 없음).
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type { Db } from "@/lib/rpc/call";

const row = z.object({
  job_name: z.string(),
  active: z.boolean(),
  last_status: z.string().nullable(),
  last_run_at: z.string().nullable(),
  last_success_at: z.string().nullable(),
  healthy: z.boolean(),
});

export type CronJobHealth = {
  name: string;
  healthy: boolean;
  active: boolean;
  lastStatus: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
};

export type CronHealth = { ok: true; healthy: boolean; jobs: CronJobHealth[] } | { ok: false };

/** 외부 업타임 모니터가 보내는 Authorization: Bearer <CRON_HEALTH_SECRET> 확인(시간 일정 비교) */
export function bearerMatches(header: string | null, secret: string): boolean {
  const given = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** 감시 대상이 하나도 없거나 하나라도 비정상이면 healthy=false */
export async function loadCronHealth(admin: Db): Promise<CronHealth> {
  const { data, error } = await admin.rpc("cron_health");
  if (error) return { ok: false };
  const parsed = z.array(row).safeParse(data);
  if (!parsed.success) return { ok: false };
  const jobs = parsed.data.map((r) => ({
    name: r.job_name,
    healthy: r.healthy,
    active: r.active,
    lastStatus: r.last_status,
    lastRunAt: r.last_run_at,
    lastSuccessAt: r.last_success_at,
  }));
  return { ok: true, healthy: jobs.length > 0 && jobs.every((j) => j.healthy), jobs };
}
