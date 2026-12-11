import type { ReactNode } from "react";

import { cn } from "@/shared/lib/utils";

import type { Bi, StatusMarkKind } from "./print-types";
import { STATUS_MARK_NAMES } from "./print-words";
import { usePrintCopy } from "./use-print-copy";
import "./ms-core.css";

const LINE = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const KNOCK = "var(--ms-mark-knock)";

/** 24칸 그림. 모양만으로 일곱이 갈린다 — 선은 글자색(먹), 판은 채움에만. */
const SHAPES: Readonly<Record<StatusMarkKind, ReactNode>> = {
  done: (
    <>
      <circle cx={12} cy={12} r={9.5} fill="var(--print-plate)" />
      <circle cx={12} cy={12} r={9.5} {...LINE} />
      <path d="M7.4 12.4l3.1 3.1 6-6.6" {...LINE} strokeWidth={2.2} />
    </>
  ),
  filled: (
    <>
      <rect x={3} y={3} width={18} height={18} rx={2} fill="var(--print-plate)" />
      <rect x={3} y={3} width={18} height={18} rx={2} {...LINE} />
    </>
  ),
  empty: <rect x={3} y={3} width={18} height={18} rx={2} {...LINE} fill={KNOCK} />,
  half: (
    <>
      <circle cx={12} cy={12} r={9.5} fill={KNOCK} />
      <path d="M12 2.5a9.5 9.5 0 0 0 0 19Z" fill="var(--print-plate)" />
      <circle cx={12} cy={12} r={9.5} {...LINE} />
      <path d="M12 2.5v19" {...LINE} />
    </>
  ),
  alert: (
    <>
      <path d="M12 2.8L22 20.6H2Z" fill="var(--print-plate)" />
      <path d="M12 2.8L22 20.6H2Z" {...LINE} />
      <path d="M12 9v5.4" {...LINE} strokeWidth={2.2} />
      <circle cx={12} cy={17.4} r={1.25} fill="currentColor" />
    </>
  ),
  blocked: (
    <>
      <circle cx={12} cy={12} r={9.5} fill={KNOCK} />
      <circle cx={12} cy={12} r={9.5} {...LINE} />
      <path d="M5.4 18.6L18.6 5.4" {...LINE} strokeWidth={2.4} />
    </>
  ),
  draft: (
    <>
      <circle cx={12} cy={12} r={9.5} {...LINE} strokeDasharray="3 2.6" />
      <path d="M8 15.8l1-3.4 6-6 2.4 2.4-6 6Z" {...LINE} strokeWidth={1.4} />
    </>
  ),
};

export interface StatusMarkProps {
  readonly kind: StatusMarkKind;
  readonly size?: 16 | 20 | 24;
  /** 보이는 이름표. 없으면 그림 자체가 상태 이름을 읽힌다. */
  readonly label?: Bi;
  readonly className?: string;
}

/** 상태 글리프 일곱 — 반·주의·막힘·초안·완료·채움·빔. 색을 빼도 모양으로 갈린다. */
export function StatusMark({ kind, size = 20, label, className }: StatusMarkProps) {
  const { text } = usePrintCopy();
  return (
    <span className={cn("ms-mark", className)} data-kind={kind}>
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        role={label ? undefined : "img"}
        aria-label={label ? undefined : text(STATUS_MARK_NAMES[kind])}
        aria-hidden={label ? "true" : undefined}
      >
        {SHAPES[kind]}
      </svg>
      {label ? <span>{text(label)}</span> : null}
    </span>
  );
}
