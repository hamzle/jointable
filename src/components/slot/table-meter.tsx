"use client";

import { useTranslations } from "next-intl";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * 테이블 미터(05 6.1): 접시 원으로 자리 상태를 보여준다.
 * - 찬 자리: soju-600 채움 + 흰 이니셜, 호스트는 indigo-600 바깥 링
 * - 성사에 필요한 빈자리(1~min번째 중 빈 곳): ember-400 2px 점선
 * - 선택 빈자리(min 초과 ~ max): border 1.5px 점선
 * 확정되면(joined >= min) 호박색 점선이 사라진다. 문구는 두 줄(가운뎃점으로 잇지 않음).
 * 인원이 늘면 새 접시만 0.85 → 1로 커진다(reduced motion이면 전환 없음). 첫 렌더에는 움직이지 않는다.
 */
export type MeterParticipant = { initial: string; isHost?: boolean };

type Seat = { kind: "taken"; initial: string; isHost: boolean; isNew: boolean } | { kind: "needed" } | { kind: "optional" };

export type TableMeterProps = {
  joined: number;
  min: number;
  max: number;
  /** 찬 자리 순서대로(호스트 먼저). joined보다 적으면 남은 찬 자리는 이니셜 없이 채운다 */
  participants?: MeterParticipant[];
  /** 활동 그룹(activity_categories.group_code). 문구의 table/group을 고른다 */
  group?: string;
  size?: "card" | "detail";
  className?: string;
};

function clampInt(value: number, low: number, high: number) {
  return Math.min(Math.max(Math.trunc(Number.isFinite(value) ? value : 0), low), high);
}

/** 입력을 정리한다: max ≥ 1, 0 ≤ joined ≤ max, 1 ≤ min ≤ max */
export function meterState({ joined, min, max }: Pick<TableMeterProps, "joined" | "min" | "max">) {
  const safeMax = clampInt(max, 1, Number.MAX_SAFE_INTEGER);
  const safeJoined = clampInt(joined, 0, safeMax);
  const safeMin = clampInt(min, 1, safeMax);
  const needed = Math.max(safeMin - safeJoined, 0);
  return { joined: safeJoined, min: safeMin, max: safeMax, needed, left: safeMax - safeJoined, confirmed: needed === 0 };
}

function initialOf(value: string | undefined) {
  const first = value?.trim().codePointAt(0);
  return first === undefined ? "" : String.fromCodePoint(first).toLocaleUpperCase();
}

/** 직전 렌더의 joined. 처음에는 현재 값과 같아서 새 접시가 없다 */
function usePrevious(value: number) {
  const [state, setState] = React.useState({ current: value, previous: value });
  if (state.current !== value) setState({ current: value, previous: state.current });
  return state.current !== value ? state.current : state.previous;
}

export function TableMeter({
  joined,
  min,
  max,
  participants = [],
  group = "dining",
  size = "card",
  className,
}: TableMeterProps) {
  const t = useTranslations("tableMeter");
  const state = meterState({ joined, min, max });
  const previousJoined = usePrevious(state.joined);
  const changed = previousJoined !== state.joined;

  const seats: Seat[] = Array.from({ length: state.max }, (_, index) => {
    if (index < state.joined) {
      const person = participants[index];
      return {
        kind: "taken",
        initial: initialOf(person?.initial),
        isHost: Boolean(person?.isHost),
        isNew: index >= previousJoined,
      };
    }
    return index < state.min ? { kind: "needed" } : { kind: "optional" };
  });

  const line1 = t("taken", { joined: state.joined, max: state.max });
  const line2 = state.confirmed
    ? t("confirmed", { left: state.left })
    : t("needed", { count: state.needed, group });
  const label = `${line1}. ${state.confirmed ? `${line2}.` : t("ariaNeeded", { count: state.needed })}`;

  return (
    <div className={cn("flex flex-col gap-2", className)} data-slot="table-meter" data-confirmed={state.confirmed}>
      <div role="img" aria-label={label} className="flex flex-wrap gap-1.5">
        {seats.map((seat, index) => (
          <span
            key={index}
            data-seat={seat.kind}
            data-host={seat.kind === "taken" && seat.isHost ? true : undefined}
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-plate",
              size === "card" ? "size-7" : "size-9",
              seat.kind === "taken" && "bg-soju-600 text-label font-bold text-primary-foreground",
              seat.kind === "taken" && seat.isHost && "ring-2 ring-indigo-600 ring-offset-1 ring-offset-surface",
              seat.kind === "taken" && seat.isNew && "motion-safe:animate-plate-in",
              seat.kind === "needed" && "border-2 border-dashed border-ember-400",
              seat.kind === "optional" && "border-[1.5px] border-dashed border-border",
            )}
          >
            {seat.kind === "taken" ? seat.initial : null}
          </span>
        ))}
      </div>
      {/* 같은 내용이 위 role="img"의 이름에 있으므로 보조기기에는 한 번만 읽힌다 */}
      <div aria-hidden className="flex flex-col">
        <p className="text-label text-ink">{line1}</p>
        <p key={line2} className={cn(
            "text-body-sm",
            changed && "motion-safe:animate-fade-in",
            state.confirmed ? "text-soju-700" : "text-muted-foreground",
          )}>
          {line2}
        </p>
      </div>
    </div>
  );
}
