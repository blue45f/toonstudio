/**
 * 접이식 분기 웹툰 엔딩 도감(발견한 엔딩은 상세 표시, 미발견 엔딩은 스포일러 방지 실루엣).
 */

import { BookMarked } from "lucide-react";
import type { ReactElement } from "react";

import { cn } from "@/shared/lib/utils";

import type { EndingCodexSummary } from "./branching-reader-engine";

export interface BranchingReaderEndingCodexProps {
  readonly codex: EndingCodexSummary;
}

export function BranchingReaderEndingCodex({ codex }: BranchingReaderEndingCodexProps): ReactElement {
  const completionPct = Math.round(codex.completionRatio * 100);

  return (
    <details
      data-testid="branching-reader-ending-codex"
      className="rounded-2xl border border-line bg-panel px-4 py-2"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        <span className="inline-flex items-center gap-2">
          <BookMarked size={16} aria-hidden="true" />
          <span>엔딩 도감</span>
        </span>
        <span
          data-testid="branching-reader-codex-count"
          className="font-mono text-xs font-semibold text-fg-2 tabular-nums"
        >
          {codex.unlockedCount} / {codex.totalEndingCount} ({completionPct}%)
        </span>
      </summary>
      <div className="space-y-2 border-t border-line py-3">
        {codex.entries.length === 0 ? (
          <p className="text-xs text-fg-3">아직 등록된 엔딩 장면이 없어요.</p>
        ) : (
          <ul className="m-0 list-none space-y-2 p-0">
            {codex.entries.map((entry) => (
              <li
                key={entry.nodeId}
                data-testid={`branching-codex-entry-${entry.nodeId}`}
                data-unlocked={entry.unlocked ? "true" : "false"}
                className={cn(
                  "rounded-xl border px-3.5 py-3 text-xs",
                  entry.unlocked
                    ? "border-good/35 bg-card text-fg"
                    : "border-dashed border-line bg-canvas/60 text-fg-3",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {entry.unlocked ? entry.title : `미발견 엔딩 #${entry.order}`}
                  </span>
                  <span className="font-mono text-[11px]">
                    {entry.unlocked ? (entry.endingTag ?? "발견 완료") : "잠김"}
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-fg-2">
                  {entry.unlocked
                    ? (entry.summary || "이 결말에 도달했어요.")
                    : "아직 열리지 않은 결말이에요. 다른 선택지를 골라 탐험해 보세요."}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
