import type { CSSProperties, ReactNode } from "react";

import { InkStroke } from "@/shared/components/manuscript/core/InkStroke";
import type { Bi, PlateId } from "@/shared/components/manuscript/core/print-types";
import { PrintStage } from "@/shared/components/manuscript/core/PrintStage";
import { usePrintCopy } from "@/shared/components/manuscript/core/use-print-copy";

import "./structure.css";

export interface BeforeAfterPanelsProps {
  /** 앞 컷(지금). */
  readonly before: ReactNode;
  /** 뒤 컷(바뀐 뒤). */
  readonly after: ReactNode;
  readonly labels: { readonly before: Bi; readonly after: Bi };
  readonly plate: PlateId;
  /** 넓은 칸에서 두 컷 사이 화살표 방향. 좁은 칸에서는 언제나 아래. 기본 "right". */
  readonly arrow?: "right" | "down";
  /** 뒤 컷이 들어오는 박자. pen = 화살표만 그어지고 컷은 그대로. 기본 "drop". */
  readonly beat?: "drop" | "fan" | "pen" | "none";
  readonly className?: string;
}

/** 화살표 한 획(24×24 칸, 오른쪽). 아래 방향은 CSS 로 돌린다. */
const ARROW_SHAFT = "M3 12H20";
const ARROW_HEAD = "M14 6l6 6-6 6";

/**
 * 전·후 두 컷 — 같은 자리를 바뀌기 전과 뒤로 나란히 놓고, 먹 화살표로 잇는다.
 * 컷 테두리·이름표·화살표는 먹, 판은 컷 안의 면(소비처가 그린다)에만. 무엇이 바뀌는지를 글 대신 그림으로 보인다.
 * 홈의 사실 카드에는 쓰지 않는다(전·후가 있는 동작에만).
 */
export function BeforeAfterPanels({ before, after, labels, plate, arrow = "right", beat = "drop", className }: BeforeAfterPanelsProps) {
  const { text } = usePrintCopy();
  const afterMotion = beat === "drop" ? "pm-drop" : beat === "fan" ? "pm-fan" : undefined;
  return (
    <PrintStage
      as="figure"
      reveal="view"
      plate={plate}
      hideReplay
      className={["ps-pair", className].filter(Boolean).join(" ")}
      aria-label={`${text(labels.before)} → ${text(labels.after)}`}
    >
      <div className="ps-pair__row" data-arrow={arrow}>
        <div className="ps-pair__panel pm-set" style={{ "--at": "0ms" } as CSSProperties}>
          <p className="ps-pair__tag">{text(labels.before)}</p>
          <div className="ps-pair__body">{before}</div>
        </div>
        <svg className="ps-pair__arrow" viewBox="0 0 24 24" aria-hidden="true">
          {beat === "none" ? (
            <path d={`${ARROW_SHAFT}${ARROW_HEAD}`} fill="none" stroke="var(--print-ink)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <>
              <InkStroke d={ARROW_SHAFT} weight="bold" layer="ink" at={160} dur={200} />
              <InkStroke d={ARROW_HEAD} weight="bold" layer="ink" at={300} dur={120} />
            </>
          )}
        </svg>
        <div className={["ps-pair__panel", afterMotion].filter(Boolean).join(" ")} style={{ "--at": "340ms" } as CSSProperties}>
          <p className="ps-pair__tag">{text(labels.after)}</p>
          <div className="ps-pair__body">{after}</div>
        </div>
      </div>
    </PrintStage>
  );
}
