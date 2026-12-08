import { ChevronDown, Scissors, ShieldAlert, ShieldCheck, Smartphone } from "lucide-react";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { UnifiedCommercialExportPreflightResult } from "../export/studio-unified-preflight-contract";

function QualityCheck({ id, icon, title, status, detail, tone }: {
  readonly id: string;
  readonly icon: ReactNode;
  readonly title: string;
  readonly status: string;
  readonly detail: string;
  readonly tone: "good" | "warn" | "bad" | "neutral";
}) {
  const toneClass = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "text-fg-2";
  return (
    <details className="group/check min-w-0 rounded-xl border border-line bg-card" data-testid={id} data-check-tone={tone}>
      <summary className="flex min-h-20 cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className={`grid size-9 shrink-0 place-items-center rounded-lg bg-panel ${toneClass}`}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-semibold text-fg">{title}</span>
          <span className={`mt-1 block text-xs font-semibold tabular-nums ${toneClass}`}>{status}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-fg-2 transition-transform group-open/check:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <p className="border-t border-line px-3 py-3 text-xs leading-relaxed text-fg-2">{detail}</p>
    </details>
  );
}

/** 실제 검사 상태를 그린다. 미측정 대사는 통과 색이나 완료 아이콘으로 표시하지 않는다. */
export function StudioPublishQualityChecks({ report, width, height }: {
  readonly report: UnifiedCommercialExportPreflightResult;
  readonly width: number;
  readonly height: number;
}) {
  const bt = useBilingual("StudioPublishQualityChecks");
  const { mobileLegibility, smartSlice, rightsBom } = report;
  return (
    <section aria-label={bt("상용 출고 3대 실검사", "Three export checks")} data-testid="publish-preflight-commercial-checks" className="my-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-fg">{bt("원고 검사", "Manuscript checks")}</h3>
        <span className="text-xs tabular-nums text-fg-3">{width} × {height}px</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <QualityCheck id="publish-preflight-check-legibility" icon={<Smartphone size={20} />}
          title={bt("모바일 대사", "Mobile dialogue")}
          tone={mobileLegibility.status === "pass" ? "good" : mobileLegibility.status === "warning" ? "warn" : "neutral"}
          status={mobileLegibility.status === "pass"
            ? bt("가독성 충족", "Legibility checked")
            : mobileLegibility.status === "warning"
              ? bt(`작은 대사 ${mobileLegibility.warningCount}곳`, `${mobileLegibility.warningCount} small text areas`)
              : bt("직접 확인 필요", "Needs visual review")}
          detail={bt(mobileLegibility.summaryKo, mobileLegibility.status === "unverified"
            ? "Dialogue boxes are not connected. Check the manuscript preview before publishing."
            : `${mobileLegibility.checkedBubbleCount} dialogue boxes checked; ${mobileLegibility.warningCount} size warnings.`)} />
        <QualityCheck id="publish-preflight-check-smart-slice" icon={<Scissors size={20} />}
          title={bt("컷 나누기", "Page slicing")}
          tone={smartSlice.status === "adjusted" ? "neutral" : "good"}
          status={bt(`${smartSlice.sliceCount}조각 계획`, `${smartSlice.sliceCount} planned slices`)}
          detail={bt(smartSlice.summaryKo, `${smartSlice.sliceCount} slices planned; ${smartSlice.adjustedCount} boundaries moved to avoid dialogue.`)} />
        <QualityCheck id="publish-preflight-check-rights-bom" icon={rightsBom.status === "blocked" ? <ShieldAlert size={20} /> : <ShieldCheck size={20} />}
          title={bt("소재 권리", "Asset rights")}
          tone={rightsBom.status === "blocked" ? "bad" : rightsBom.status === "pass" && rightsBom.checkedAssetCount > 0 ? "good" : "neutral"}
          status={rightsBom.status === "blocked"
            ? bt(`상업 출고 차단 ${rightsBom.blockerCount}건`, `${rightsBom.blockerCount} commercial export blockers`)
            : rightsBom.status === "pass" ? rightsBom.checkedAssetCount > 0 ? bt("등록 소재 통과", "Registered assets cleared") : bt("등록 소재 없음", "No registered assets") : bt("개인 백업 전용", "Personal backup only")}
          detail={bt(rightsBom.summaryKo, `${rightsBom.checkedAssetCount} assets checked; ${rightsBom.blockerCount} blockers. ${report.exportMode === "commercial" ? "Commercial export rules apply." : "Personal backup does not clear commercial usage rights."}`)} />
      </div>
    </section>
  );
}
