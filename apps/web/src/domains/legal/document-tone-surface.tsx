import type { ReactNode } from "react";

import { toneForSurface, type SurfaceKind } from "@/shared/language/tone-policy";

/**
 * 합니다체 예외 표면의 선언 (BLUEPRINT §3.4, shared/language/tone-policy.ts).
 *
 * 법적 문서(legal)와 설명 문서(explanation)는 PageShell과 다른 자체 Container 간격을 쓴다.
 * PageShell로 바꾸면 배치가 달라지므로, 상자를 만들지 않는 래퍼(display: contents)에
 * PageShell과 같은 `data-tone`을 붙여 같은 선언을 남긴다. 간격이 PageShell과 같은
 * 표면(기술 허브·벤치마크)은 PageShell surfaceKind를 직접 쓴다.
 */
export function DocumentToneSurface({
  kind,
  children,
}: {
  readonly kind: Exclude<SurfaceKind, "general">;
  readonly children: ReactNode;
}) {
  return (
    <div className="contents" data-surface-kind={kind} data-tone={toneForSurface(kind)}>
      {children}
    </div>
  );
}
