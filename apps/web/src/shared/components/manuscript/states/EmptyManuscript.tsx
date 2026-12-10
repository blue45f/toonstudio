import { useState, type CSSProperties } from "react";

import { cn } from "@/shared/lib/utils";

import { ManuscriptArt } from "../art/ManuscriptArt";
import type { ManuscriptArtId } from "../art/manuscript-art-catalog.generated";
import { SFX_MEANINGS } from "../core/sfx-glyph-paths";
import type { PlateId, SfxId } from "../core/print-types";
import { useRoutePlate } from "../core/route-plate";
import { usePrintCopy } from "../core/use-print-copy";
import { usePrintReveal } from "../core/use-print-reveal";
import "../core/print-motion.css";
import "./ms-states.css";

/** 빈 화면의 원인 여섯 — 원인마다 다른 빈 원고 그림. */
export type EmptyManuscriptCause = "search" | "library" | "notifications" | "generic" | "connection" | "done";

export interface EmptyManuscriptProps {
  readonly cause: EmptyManuscriptCause;
  /** 생략하면 지금 경로 구역의 판(useRoutePlate). */
  readonly plate?: PlateId;
  /** sm = 칸 하나(뒷장·기울기 없음, 움직임 없음). 기본 md. */
  readonly size?: "sm" | "md";
  readonly className?: string;
}

/** 그림 속에 붓으로 쓴 효과음 — 영어 화면에서만 뜻 낱말을 곁에 붙인다. */
const CAUSE_SFX: Readonly<Partial<Record<EmptyManuscriptCause, SfxId>>> = {
  search: "teong",
  connection: "tuk",
  done: "chak",
};

/**
 * 빈 원고 한 장. 옆 글(제목·다음 행동)이 같은 말을 하므로 그림은 읽히지 않는다.
 * md 는 원인별로 세션에 한 번 "컷이 놓임"(220ms) — 모션 감소·직접 고른 차분히·데이터 절약이면 끝 그림.
 * 그림을 못 불러오면 자리를 비운다(글과 단추는 그대로).
 */
export function EmptyManuscript({ cause, plate, size = "md", className }: EmptyManuscriptProps) {
  const routePlate = useRoutePlate();
  const activePlate = plate ?? routePlate;
  const { text, korean } = usePrintCopy();
  const [failed, setFailed] = useState(false);
  const placing = size === "md";
  const reveal = usePrintReveal({ trigger: "session", sessionKey: `empty-manuscript:${cause}`, budget: placing ? "auto" : "none" });
  if (failed) return null;
  const art = `empty-${cause}-${activePlate}` as ManuscriptArtId;
  const sfx = CAUSE_SFX[cause];
  const meaning = sfx && size === "md" && !korean ? SFX_MEANINGS[sfx] : null;
  return (
    <span
      ref={placing ? reveal.ref : undefined}
      className={cn("ms-empty", placing && "pm-host", className)}
      data-size={size}
      data-empty-cause={cause}
      data-plate={activePlate}
      data-pm-state={placing ? reveal.state : undefined}
      aria-hidden="true"
    >
      <span className={cn("ms-empty__plate", placing && "pm-place")} style={placing ? ({ "--dur": "220ms" } as CSSProperties) : undefined}>
        <ManuscriptArt art={art} labels="none" decorative onError={() => setFailed(true)} />
        {meaning ? <span className="ms-empty__meaning">{text(meaning)}</span> : null}
      </span>
    </span>
  );
}
