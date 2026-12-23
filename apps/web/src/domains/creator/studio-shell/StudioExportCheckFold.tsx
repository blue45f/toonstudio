import { CircleCheck, FileCheck2, ListChecks, OctagonX, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioExportPreflightResult } from "../export/export-preflight";
import { StudioExportPreflightReportCard } from "../export/StudioExportPreflightReportCard";
import type { ExportPreflightReport } from "../export/studio-export-preflight-report";
import type { CommercialPreflightReport } from "../export/studio-commercial-preflight-gate";
import type { StudioExportSignal } from "./studio-export-signal";
import { StudioExportAssetFacts, type StudioExportProjectFacts } from "./StudioExportAssetFacts";

const LIGHTS = [
  { grade: "blocked", icon: OctagonX, ko: "차단", en: "Blocked", tone: "text-bad" },
  { grade: "warn", icon: TriangleAlert, ko: "주의", en: "Warnings", tone: "text-warn" },
  { grade: "pass", icon: CircleCheck, ko: "통과", en: "Passed", tone: "text-good" },
] as const;

/** 점검 신호등 한 줄. 접힌 채로 차단·주의·통과 수가 보이고, 펼치면 이유와 고칠 곳이 나온다. */
export function StudioExportCheckFold({
  projectId, open, onOpenChange, signal, report, result, gate, facts, requireRights, checking, onRun, children,
}: {
  readonly projectId: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly signal: StudioExportSignal;
  readonly report: ExportPreflightReport | null;
  readonly result: StudioExportPreflightResult | null;
  readonly gate: Pick<CommercialPreflightReport, "passed" | "blockerCount" | "warningCount">;
  readonly facts: StudioExportProjectFacts;
  readonly requireRights: boolean;
  /** 로그인 상태를 아직 모르면 검사를 시작하지 않는다. */
  readonly checking: boolean;
  readonly onRun: () => void;
  /** 고칠 자리로 바로 가는 검사 결과 목록. */
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("StudioExportPanel");
  const blocked = signal.grade === "blocked";
  return (
    <SiteDisclosure
      title={bt("점검", "Checks")}
      icon={blocked ? undefined : ListChecks}
      open={open}
      onToggle={onOpenChange}
      className={blocked ? "border-bad/60 bg-bad/10" : undefined}
      bodyClassName="space-y-4"
      badge={
        <>
          <span data-testid="studio-export-signal" data-grade={signal.grade} className="flex shrink-0 items-center gap-2.5">
            {LIGHTS.map(({ grade, icon: Icon, ko, en, tone }) => (
              <span key={grade} className={cn("inline-flex items-center gap-1 text-sm font-bold tabular-nums", signal.counts[grade] > 0 ? tone : "text-fg-3")}>
                <Icon size={16} aria-hidden="true" />
                <span className="sr-only">{bt(ko, en)} </span>
                {signal.counts[grade]}
              </span>
            ))}
          </span>
          {blocked ? (
            <span className="shrink-0 rounded-full border border-bad/50 px-2.5 py-1 text-xs font-bold text-bad group-open:hidden">
              {bt("고치기", "Fix")}
            </span>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="break-keep text-sm font-bold text-fg">
            {result
              ? bt(result.summaryKo, result.summaryEn)
              : bt("내보내기 전에 한 번 점검해 보세요", "Run preflight for these settings")}
          </h3>
          {result ? (
            <p className="mt-1 text-xs text-fg-3">
              {bt(
                `꼭 고칠 항목 ${result.blockingCount}건 · 참고 항목 ${result.warningCount}건`,
                `${result.blockingCount} blocking · ${result.warningCount} warnings`,
              )}
            </p>
          ) : null}
          <p
            data-testid="studio-export-commercial-gate-summary"
            className={cn(
              "mt-1 break-keep text-xs font-semibold",
              !gate.passed ? "text-bad" : gate.warningCount > 0 ? "text-warn" : "text-good",
            )}
          >
            {!requireRights
              ? bt(
                  `개인 백업 · 상업 이용 권리는 별도로 확인하세요 · 주의 ${gate.warningCount}건`,
                  `Personal backup · Check rights before commercial use · Warnings: ${gate.warningCount}`,
                )
              : gate.passed
                ? gate.warningCount > 0
                  ? bt(
                      `사용한 소재 상업 이용 가능 · 스마트폰 작은 화면 가독성 주의 ${gate.warningCount}건`,
                      `Commercial asset rights clear · ${gate.warningCount} mobile legibility warning`,
                    )
                  : bt(
                      "사용한 소재 상업 이용 가능 · 스마트폰 작은 화면 가독성 기준 충족",
                      "Commercial asset rights & mobile screen legibility clear",
                    )
                : bt(
                    `사용한 소재 상업 출고 차단 ${gate.blockerCount}건 (비상업 라이선스 소재 확인 필요)`,
                    `Commercial release blocked (${gate.blockerCount} non-commercial asset issue)`,
                  )}
          </p>
        </div>
        <button
          type="button"
          onClick={onRun}
          disabled={checking}
          className={buttonClass({ variant: "outline", className: "min-h-11 shrink-0 gap-2" })}
        >
          <FileCheck2 size={16} aria-hidden="true" />
          {bt("현재 상태 검사", "Run preflight")}
        </button>
      </div>

      {children}
      <StudioExportAssetFacts projectId={projectId} facts={facts} requireRights={requireRights} />
      {report ? (
        <StudioExportPreflightReportCard report={report} signal={signal} />
      ) : (
        <p className="text-sm font-semibold text-bad">
          {bt("세부 설정에서 가로 폭과 전체 높이를 1px 이상으로 적어 주세요.", "Set the width and height to at least 1px in Settings.")}
        </p>
      )}
    </SiteDisclosure>
  );
}
