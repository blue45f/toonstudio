import { FlaskConical, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING, STUDIO_TOUCH_TARGET } from "../studio-panel-ui";

import type { StudioWorkflowPack } from "../assistant/studio-workflow-pack";

import { useT } from "@/shared/lib/i18n";
import { buildReaderTrustSeal } from "@/shared/lib/reader-trust-seal";
import {
  executePortfolioBatchReissuance,
  scanPortfolioRevocationImpact,
  type PortfolioSealRecord,
} from "@/shared/lib/reader-trust-seal-batch-reissuance";
import { buildSealRevocationLedger } from "@/shared/lib/reader-trust-seal-revocation";
import { cn } from "@/shared/lib/utils";

import "./studio-portfolio-batch-reissue-i18n";

/**
 * 포트폴리오 연재작 인증이 철회되면 영향 회차를 찾아 한 번에 재발급하는 흐름을 샘플 데이터로 보여 주는 예시 카드.
 * 회차 3개·철회 기록 2건·대체 소재 증빙은 모두 예시 값이고 실제 작품의 인증을 철회하거나 재발급하지 않는다.
 * 독자 페이지에는 운영자가 발급한 인증만 보인다(apps/web/src/domains/catalog/use-title-trust-seal.ts).
 */
export function StudioPortfolioBatchReissuanceCard({
  seriesTitle = "내 연재작",
  pack,
}: {
  readonly seriesTitle?: string;
  readonly pack: StudioWorkflowPack;
}) {
  const t = useT();
  const [batchExecuted, setBatchExecuted] = useState(false);

  const { impact, batchResult } = useMemo(() => {
    const ts = "2026-11-20T00:00:00.000Z";
    const seals: PortfolioSealRecord[] = [1, 2, 3].map((ep) => ({
      episodeKey: `${pack.id}-ep0${ep}`,
      seal: buildReaderTrustSeal({
        seriesTitle: `${seriesTitle} ${ep}화`,
        verifiedStagesCount: 10,
        totalStagesCount: 10,
        commercialAssetsCleared: true,
        aiTrainingOptOut: true,
        voiceConsentVerified: true,
        globalLocalesCount: 2,
        masterAuditHash: `fnv1a-3000000${ep}`,
        issuedAtIso: ts,
      }),
    }));

    const ledger = buildSealRevocationLedger({
      entries: [
        {
          revocationId: "REV-PORTFOLIO-01",
          sealDigestHash: seals[0].seal.sealDigestHash,
          reasonCode: "font-license-expired",
          reasonDetail: "공유 타이틀 폰트 만료",
          revokedAtIso: "2026-11-21T00:00:00.000Z",
        },
        {
          revocationId: "REV-PORTFOLIO-02",
          sealDigestHash: seals[1].seal.sealDigestHash,
          reasonCode: "font-license-expired",
          reasonDetail: "공유 타이틀 폰트 만료",
          revokedAtIso: "2026-11-21T00:00:00.000Z",
        },
      ],
      updatedAtIso: "2026-11-21T00:00:00.000Z",
    });

    const impactReport = scanPortfolioRevocationImpact({
      records: seals,
      ledger,
      asOfIso: "2026-11-22T00:00:00.000Z",
    });

    const batch = executePortfolioBatchReissuance({
      records: seals,
      ledger,
      asOfIso: "2026-11-22T00:00:00.000Z",
      remediationProofsByReason: {
        "font-license-expired": {
          resolvedReasonCode: "font-license-expired",
          replacementAssetLabel: "Pretendard Commercial (OFL)",
          evidenceReferenceId: "LIC-OFL-PORTFOLIO-30",
          verifiedBy: "ToonStudio Portfolio Ops",
        },
      },
    });

    return { impact: impactReport, batchResult: batch };
  }, [seriesTitle, pack.id]);

  const title = t("studio.portfolioBatchReissue.title", "예시 데이터로 본 포트폴리오 일괄 재발급");
  const statusLabel = batchExecuted
    ? t(
        "studio.portfolioBatchReissue.status.reissued",
        { reissued: batchResult.reissuedCount, total: batchResult.totalCount },
        "재발급 시뮬레이션 완료 {reissued}/{total}화 · 실제 인증이 아니에요",
      )
    : t(
        "studio.portfolioBatchReissue.status.scanned",
        { revoked: impact.revokedCount, total: impact.totalCount, active: impact.activeCount },
        "철회 감지 {revoked}/{total}화 · 유지 {active}화 · 실제 인증이 아니에요",
      );

  return (
    <section
      data-testid="studio-portfolio-batch-reissuance-card"
      aria-label={title}
      className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-fg"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <FlaskConical className="size-4 text-fg-3" aria-hidden />
          <span>{title}</span>
        </div>
        <span
          data-testid="portfolio-batch-status-badge"
          className="inline-flex items-center gap-1 rounded bg-warn/10 px-2 py-0.5 text-[0.62rem] font-bold text-warn"
        >
          {statusLabel}
        </span>
      </div>

      <p
        data-testid="portfolio-batch-sample-note"
        className="text-[0.64rem] leading-relaxed text-fg-2 [word-break:keep-all]"
      >
        {t("studio.portfolioBatchReissue.note", "샘플 회차 3개와 샘플 철회 기록으로 계산한 예시예요. 실제 작품의 인증을 철회하거나 재발급하지 않아요. 독자 페이지에는 운영자가 발급한 인증만 보여요.")}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2">
        <span className="font-mono text-[0.6rem] text-fg-3 [overflow-wrap:anywhere]">
          {t("studio.portfolioBatchReissue.hash", { hash: batchResult.batchReissuanceDigestHash }, "예시 배치 해시 · {hash}")}
        </span>
        <button
          type="button"
          data-testid="portfolio-batch-reissue-btn"
          onClick={() => setBatchExecuted(true)}
          className={cn(
            "inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-[0.64rem] font-bold text-fg hover:bg-raised",
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
            STUDIO_TOUCH_TARGET,
          )}
        >
          <RefreshCw className="size-3" aria-hidden />
          <span>
            {batchExecuted
              ? t("studio.portfolioBatchReissue.doneButton", "일괄 재발급 시뮬레이션 완료")
              : t("studio.portfolioBatchReissue.runButton", "영향 회차 일괄 재발급 시뮬레이션")}
          </span>
        </button>
      </div>
    </section>
  );
}
