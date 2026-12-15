import { Check, Eye } from "lucide-react";

import { PublishReadinessThreePillarSvg } from "../components/StudioWorkflowVisualDiagrams";
import { PublishingPreflightVisualStrip } from "../review/export/PublishAndReviewVisualCards";
import {
  formatStudioPreflightIssueSummary,
  type StudioPublicationPreflightResult,
} from "../workspace/publication-preflight";
import Link from "@/shared/navigation/router-link";
import { cn } from "@/shared/lib/utils";

interface StudioPublishingPreflightPanelProps {
  readonly preflight: StudioPublicationPreflightResult;
  readonly hasRightsBom: boolean;
}

export function StudioPublishingPreflightPanel({
  preflight,
  hasRightsBom,
}: StudioPublishingPreflightPanelProps) {
  return (
    <section
      className={cn(
        "rounded-2xl border p-4",
        preflight.errors.length
          ? "border-bad/40 bg-bad/5"
          : preflight.warnings.length
            ? "border-warn/40 bg-warn/5"
            : "border-good/40 bg-good/5",
      )}
    >
      <h2 className="flex items-center gap-2 text-sm font-bold text-fg">
        <Eye size={15} className={preflight.errors.length ? "text-bad" : "text-good"} />
        최종 사전검사
      </h2>
      <p className="mt-2 text-xs leading-relaxed text-fg-2">
        오류 {preflight.errors.length}건 · 경고 {preflight.warnings.length}건
      </p>
      <div className="mt-2">
        <PublishReadinessThreePillarSvg
          layoutOk={preflight.errors.length === 0}
          rightsOk={hasRightsBom}
          altTextOk={preflight.warnings.length === 0}
        />
      </div>
      <PublishingPreflightVisualStrip preflight={preflight} hasRightsBom={hasRightsBom} />
      {hasRightsBom && (
        <Link
          href="/studio/ecosystem#ecosystem-preflight"
          className="mt-1 inline-flex min-h-11 items-center text-xs font-semibold text-accent underline underline-offset-4"
        >
          권리 X-Ray · 출고 크레딧 시트 확인
        </Link>
      )}
      {preflight.issues.length > 0 ? (
        <ul
          className="mt-3 max-h-80 space-y-2 overflow-y-auto overscroll-contain pr-1 [scrollbar-gutter:stable]"
          aria-label="게시 사전검사 전체 결과"
        >
          {preflight.issues.map((issue) => {
            const summary = formatStudioPreflightIssueSummary(issue);
            return (
              <li
                key={`${issue.code}:${issue.path}`}
                className={cn(
                  "rounded-lg border px-2.5 py-2 text-xs leading-relaxed",
                  issue.severity === "error"
                    ? "border-bad/30 bg-bad/8 text-bad"
                    : "border-line bg-card/55 text-fg-2",
                )}
              >
                <span className="block font-semibold">{summary.categoryKo}</span>
                <span className="mt-0.5 block">{issue.message}</span>
                <details className="mt-1.5 text-fg-3">
                  <summary className="cursor-pointer select-none text-xs hover:text-fg-2">
                    조치 위치 · 기술 상세 ({summary.guidanceKo})
                  </summary>
                  <code className="mt-1 block break-all font-mono text-xs text-fg-3">
                    {issue.code} · {issue.path}
                  </code>
                </details>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-good">
          <Check size={13} /> 게시할 수 있는 상태예요.
        </p>
      )}
    </section>
  );
}
