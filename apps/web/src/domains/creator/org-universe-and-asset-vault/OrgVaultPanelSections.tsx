/**
 * `StudioOrgUniverseVaultPanel` 보조 뷰 섹션:
 * - 탈-바이올렛 순수 OKLCH 거버넌스 요약 SVG 배지
 * - 프리팹 라이브 링크 및 에셋 계보·정산 원장 탭 뷰
 */

import { Layers } from "lucide-react";
import type { ReactElement } from "react";

import type { OrgAssetLineageReport } from "./org-prefab-and-lineage-ledger";
import type { PrefabLiveLinkPlan } from "./org-universe-vault-types";

// 탈-바이올렛 Calm Atelier 순수 OKLCH SVG 팔레트(보태니컬 포레스트 156°, 린넨 86°, 앰버 74°, 테라코타 28°, 슬레이트 222°)
const OKLCH_CANVAS = "oklch(0.975 0.008 86)";
const OKLCH_BORDER = "oklch(0.84 0.015 84)";
const OKLCH_FOREST = "oklch(0.42 0.09 156)";
const OKLCH_FOREST_SOFT = "oklch(0.93 0.028 156)";
const OKLCH_WARN = "oklch(0.65 0.14 74)";
const OKLCH_WARN_SOFT = "oklch(0.95 0.038 78)";
const OKLCH_BLOCK = "oklch(0.55 0.17 28)";
const OKLCH_BLOCK_SOFT = "oklch(0.94 0.036 28)";
const OKLCH_SLATE = "oklch(0.46 0.05 222)";

function formatKrw(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

export function OrgGovernanceStatusSvg({
  criticalConflictCount,
  contractorActiveLeaseCount,
}: {
  readonly criticalConflictCount: number;
  readonly contractorActiveLeaseCount: number;
}): ReactElement {
  const hasConflicts = criticalConflictCount > 0;
  const revokedAll = contractorActiveLeaseCount === 0;
  return (
    <svg
      width="244"
      height="58"
      viewBox="0 0 244 58"
      role="img"
      aria-label="세계관 브랜치 충돌 및 외주 보안 상태 요약 그래프"
      className="shrink-0 rounded-xl"
    >
      <rect x="0.5" y="0.5" width="243" height="57" rx="11" fill={OKLCH_CANVAS} stroke={OKLCH_BORDER} />
      <circle cx="24" cy="29" r="9" fill={OKLCH_FOREST_SOFT} stroke={OKLCH_FOREST} strokeWidth="1.8" />
      <text x="24" y="32" textAnchor="middle" fontSize="8" fontWeight="700" fill={OKLCH_FOREST}>
        M
      </text>
      <line x1="34" y1="29" x2="78" y2="29" stroke={OKLCH_SLATE} strokeWidth="1.5" strokeDasharray="3 2" />
      <rect
        x="80"
        y="14"
        width="68"
        height="30"
        rx="7"
        fill={hasConflicts ? OKLCH_BLOCK_SOFT : OKLCH_FOREST_SOFT}
        stroke={hasConflicts ? OKLCH_BLOCK : OKLCH_FOREST}
        strokeWidth="1.4"
      />
      <text
        x="114"
        y="27"
        textAnchor="middle"
        fontSize="8.5"
        fontWeight="700"
        fill={hasConflicts ? OKLCH_BLOCK : OKLCH_FOREST}
      >
        충돌 {criticalConflictCount}건
      </text>
      <text x="114" y="38" textAnchor="middle" fontSize="7.5" fill={OKLCH_SLATE}>
        {hasConflicts ? "병합 차단" : "병합 가능"}
      </text>
      <rect
        x="156"
        y="14"
        width="78"
        height="30"
        rx="7"
        fill={revokedAll ? OKLCH_FOREST_SOFT : OKLCH_WARN_SOFT}
        stroke={revokedAll ? OKLCH_FOREST : OKLCH_WARN}
        strokeWidth="1.4"
      />
      <text
        x="195"
        y="27"
        textAnchor="middle"
        fontSize="8.5"
        fontWeight="700"
        fill={revokedAll ? OKLCH_FOREST : OKLCH_WARN}
      >
        외주 리스 {contractorActiveLeaseCount}
      </text>
      <text x="195" y="38" textAnchor="middle" fontSize="7.5" fill={OKLCH_SLATE}>
        {revokedAll ? "회수 완료" : "프록시 제한"}
      </text>
    </svg>
  );
}

export function OrgPrefabAndLineageTabSection({
  prefabPlan,
  lineageReport,
}: {
  readonly prefabPlan: PrefabLiveLinkPlan;
  readonly lineageReport: OrgAssetLineageReport;
}): ReactElement {
  return (
    <div role="tabpanel" aria-label="프리팹 라이브 링크 및 계보 원장" className="mt-4 space-y-3">
      <div className="rounded-xl border border-line bg-card p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold">
            <Layers className="h-4 w-4 text-accent" aria-hidden="true" />
            마스터 프리팹 라이브 링크 ({prefabPlan.fromVersion} → {prefabPlan.toVersion})
          </span>
          <span className="tabular-nums text-fg-2">
            자동 반영 {prefabPlan.upgradeCount}화 · 버전 고정 {prefabPlan.pinnedCount}화
          </span>
        </div>
        <ul className="space-y-1.5 text-xs">
          {prefabPlan.decisions.map((decision) => (
            <li
              key={decision.episodeId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-canvas px-3 py-2"
            >
              <div>
                <span className="font-semibold">
                  {decision.titleName} {decision.episodeNumber}화
                </span>
                <span className="ml-2 text-[11px] text-fg-2">{decision.reasonKo}</span>
              </div>
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  decision.action === "upgrade-to-latest"
                    ? "bg-good-soft text-good"
                    : "bg-warning-soft text-warn"
                }`}
              >
                {decision.action === "upgrade-to-latest"
                  ? `최신 반영 (${decision.toVersion})`
                  : `버전 고정 (${decision.fromVersion})`}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-xl border border-line bg-card p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold">에셋 계보 &amp; 2차 사업화 정산 원장</span>
          <span className="rounded-md border border-good bg-good-soft px-2 py-0.5 text-[11px] font-semibold text-good">
            {lineageReport.chainVerification.valid ? "SHA-256 해시 체인 무결" : "원장 위변조 차단"}
          </span>
        </div>
        <div className="mb-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-canvas p-2 tabular-nums">
            회차 {lineageReport.channelTotals.episode}회
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2 tabular-nums">
            단행본 {lineageReport.channelTotals["print-volume"]}회
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2 tabular-nums">
            굿즈 {lineageReport.channelTotals.merchandise}회
          </div>
          <div className="rounded-lg border border-line bg-canvas p-2 tabular-nums">
            영상화 {lineageReport.channelTotals["video-adaptation"]}회
          </div>
        </div>
        <ul className="space-y-1.5 text-xs">
          {lineageReport.settlementRows.map((row) => (
            <li
              key={row.creatorAccountId}
              className="flex items-center justify-between rounded-lg border border-line bg-canvas px-3 py-2 tabular-nums"
            >
              <span className="font-semibold">{row.creatorName}</span>
              <span>
                비중 {(row.shareRatio * 100).toFixed(1)}% · <strong>{formatKrw(row.allocatedKrw)}</strong>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
