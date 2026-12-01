/**
 * 회사(Org) 단위 세계관 원장 · 프라이빗 에셋 금고 · RBAC/외주 원클릭 회수 ·
 * 마스터 프리팹 라이브 링크 · 계보 정산 원장 관제 패널.
 *
 * Calm Atelier 원칙:
 * - 순수 oklch(...) 팔레트 및 시맨틱 토큰 전용(원시 색상 코드·바이올렛 대역·전역 트랜지션·Web Storage 0건).
 * - 모든 인터랙티브 버튼은 min-h-11(44px 이상), 한국어 [word-break:keep-all], 수치 tabular-nums 적용.
 */

import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import {
  detectCrossTitleCanonConflicts,
  evaluateAndMergeCanonBranch,
  issuePdCanonOverrideDecision,
} from "./org-canon-bible-branching";
import {
  evaluateOrgRbacAccess,
  evaluateOrgVaultExportGate,
  executeZeroResidueOffboarding,
  isRoleAllowedAction,
  verifyOffboardingReceiptSignature,
} from "./org-asset-vault-and-rbac";
import {
  buildOrgAssetLineageReport,
  resolvePrefabLiveLinkPlan,
} from "./org-prefab-and-lineage-ledger";
import {
  createDemoOrgAssetVaultWorkspace,
  createDemoOrgCanonWorkspace,
} from "./org-universe-demo-fixtures";
import {
  DEFAULT_ORG_SERVER_NOW_MS,
  GENESIS_LEDGER_HASH,
  ORG_ROLE_LABELS_KO,
  ORG_ROLES,
  type CanonMergeEvaluation,
  type CommercialUsageChannel,
  type OffboardingRevocationReceipt,
  type OrgPermissionAction,
  type OrgSeatLease,
} from "./org-universe-vault-types";
import {
  OrgGovernanceStatusSvg,
  OrgPrefabAndLineageTabSection,
} from "./OrgVaultPanelSections";

export interface StudioOrgUniverseVaultPanelProps {
  readonly serverNowMs?: number;
  readonly className?: string;
}

type PanelTabId = "canon" | "vault" | "rbac" | "lineage";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none motion-reduce:transform-none enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all] ${FOCUS_RING}`;
const BTN_PRIMARY = `${BTN_BASE} border border-accent bg-accent text-on-accent hover:bg-accent-2`;
const BTN_OUTLINE = `${BTN_BASE} border border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_DANGER = `${BTN_BASE} border border-bad bg-bad-soft text-bad hover:bg-raised`;

const MATRIX_ACTIONS: readonly { readonly action: OrgPermissionAction; readonly shortKo: string }[] = [
  { action: "edit-assigned-cuts", shortKo: "배정 컷 편집" },
  { action: "stream-proxy-asset", shortKo: "프록시 스트리밍" },
  { action: "download-master-source", shortKo: "마스터 3D 원본" },
  { action: "view-unreleased-canon", shortKo: "미공개 세계관" },
  { action: "execute-offboarding", shortKo: "외주 원클릭 회수" },
];

const CHANNEL_OPTIONS: readonly { readonly id: CommercialUsageChannel; readonly labelKo: string }[] = [
  { id: "webtoon-serialization", labelKo: "웹툰 연재 출고" },
  { id: "print-book", labelKo: "단행본 인쇄" },
  { id: "merchandise", labelKo: "굿즈·2차 상품" },
];

function shortHash(hash: string): string {
  return hash.length > 22 ? `${hash.slice(0, 18)}…${hash.slice(-6)}` : hash;
}

export function StudioOrgUniverseVaultPanel({
  serverNowMs = DEFAULT_ORG_SERVER_NOW_MS,
  className = "",
}: StudioOrgUniverseVaultPanelProps): ReactElement {
  const overrideInputId = useId();
  const [activeTab, setActiveTab] = useState<PanelTabId>("canon");
  const [selectedBranchKey, setSelectedBranchKey] = useState<"spinoff" | "prequel">("spinoff");
  const [overrideReason, setOverrideReason] = useState<string>(
    "평행 세계관 특별 외전 편성으로 총괄 PD가 부활 설정을 예외 승인함",
  );
  const [lastMergeEval, setLastMergeEval] = useState<CanonMergeEvaluation | null>(null);
  const [selectedChannel, setSelectedChannel] =
    useState<CommercialUsageChannel>("webtoon-serialization");

  const canonDemo = useMemo(() => createDemoOrgCanonWorkspace(serverNowMs), [serverNowMs]);
  const vaultDemo = useMemo(() => createDemoOrgAssetVaultWorkspace(serverNowMs), [serverNowMs]);

  const [leases, setLeases] = useState<readonly OrgSeatLease[]>(() => vaultDemo.leases);
  const [receipts, setReceipts] = useState<readonly OffboardingRevocationReceipt[]>([]);

  const selectedBranch =
    selectedBranchKey === "spinoff" ? canonDemo.spinoffBranch : canonDemo.prequelBranch;

  const branchConflicts = useMemo(
    () => detectCrossTitleCanonConflicts(canonDemo.mainBranch, selectedBranch),
    [canonDemo.mainBranch, selectedBranch],
  );
  const criticalConflicts = useMemo(
    () => branchConflicts.filter((item) => item.severity === "critical"),
    [branchConflicts],
  );

  const vaultReport = useMemo(
    () =>
      evaluateOrgVaultExportGate({
        orgId: vaultDemo.orgId,
        referencedAssetIds: vaultDemo.vaultEntries
          .filter((entry) => entry.visibility !== "unreleased-vault")
          .map((entry) => entry.assetId),
        channel: selectedChannel,
        vaultEntries: vaultDemo.vaultEntries,
        leases,
        serverNowMs,
      }),
    [vaultDemo.orgId, vaultDemo.vaultEntries, selectedChannel, leases, serverNowMs],
  );

  const prefabPlan = useMemo(
    () =>
      resolvePrefabLiveLinkPlan({
        prefabVersion: vaultDemo.prefabVersion,
        references: vaultDemo.prefabReferences,
        serverNowMs,
      }),
    [vaultDemo.prefabVersion, vaultDemo.prefabReferences, serverNowMs],
  );

  const lineageReport = useMemo(
    () =>
      buildOrgAssetLineageReport(vaultDemo.lineageRecords, serverNowMs, {
        signingSecret: vaultDemo.signingSecret,
        trustedHeadHash: vaultDemo.lineageHeadHash,
        trustedCount: vaultDemo.lineageCount,
      }),
    [
      vaultDemo.lineageRecords,
      vaultDemo.signingSecret,
      vaultDemo.lineageHeadHash,
      vaultDemo.lineageCount,
      serverNowMs,
    ],
  );

  const contractorActiveLeases = useMemo(
    () => leases.filter((lease) => lease.accountId === "contractor-kim" && lease.status === "active"),
    [leases],
  );

  const contractorCutAccess = useMemo(
    () =>
      evaluateOrgRbacAccess({
        orgId: vaultDemo.orgId,
        accountId: "contractor-kim",
        role: "external-contractor",
        action: "edit-assigned-cuts",
        targetCutId: "ep42-cut-08",
        sessionTokenId: "sess-ext-kim-a1",
        offlineCacheKey: "opfs://seohwa/proxy/spire-cut08",
        leases,
        revocationReceipts: receipts,
        signingSecret: vaultDemo.signingSecret,
        serverNowMs,
      }),
    [vaultDemo.orgId, vaultDemo.signingSecret, leases, receipts, serverNowMs],
  );

  const contractorMasterDownload = useMemo(
    () =>
      evaluateOrgRbacAccess({
        orgId: vaultDemo.orgId,
        accountId: "contractor-kim",
        role: "external-contractor",
        action: "download-master-source",
        targetAsset: vaultDemo.vaultEntries[0],
        leases,
        revocationReceipts: receipts,
        signingSecret: vaultDemo.signingSecret,
        serverNowMs,
      }),
    [vaultDemo.orgId, vaultDemo.signingSecret, vaultDemo.vaultEntries, leases, receipts, serverNowMs],
  );

  const latestReceipt = receipts.length > 0 ? receipts[receipts.length - 1] : null;
  const latestReceiptVerified = latestReceipt
    ? verifyOffboardingReceiptSignature(latestReceipt, vaultDemo.signingSecret)
    : false;

  const handleStrictMergeCheck = (): void => {
    setLastMergeEval(
      evaluateAndMergeCanonBranch({
        mainBranch: canonDemo.mainBranch,
        sourceBranch: selectedBranch,
        actorAccountId: "pd-han",
        actorRole: "studio-pd",
        serverNowMs,
        signingSecret: vaultDemo.signingSecret,
        previousAuditHash: GENESIS_LEDGER_HASH,
      }),
    );
  };

  const handlePdOverrideMerge = (): void => {
    const signedOverride =
      criticalConflicts.length > 0 && overrideReason.trim().length >= 12
        ? issuePdCanonOverrideDecision({
            mainBranch: canonDemo.mainBranch,
            sourceBranch: selectedBranch,
            approvedByAccountId: "pd-han",
            approvedByRole: "studio-pd",
            reason: overrideReason,
            approvedConflictIds: criticalConflicts.map((item) => item.conflictId),
            serverNowMs,
            signingSecret: vaultDemo.signingSecret,
          })
        : undefined;
    setLastMergeEval(
      evaluateAndMergeCanonBranch({
        mainBranch: canonDemo.mainBranch,
        sourceBranch: selectedBranch,
        actorAccountId: "pd-han",
        actorRole: "studio-pd",
        serverNowMs,
        signingSecret: vaultDemo.signingSecret,
        previousAuditHash: GENESIS_LEDGER_HASH,
        overrideDecision: signedOverride,
      }),
    );
  };

  const handleOneClickOffboarding = (): void => {
    const expectedPrev = latestReceipt?.signatureHash ?? GENESIS_LEDGER_HASH;
    const result = executeZeroResidueOffboarding({
      orgId: vaultDemo.orgId,
      targetAccountId: "contractor-kim",
      targetRole: "external-contractor",
      executedByAccountId: "pd-han",
      executedByRole: "studio-pd",
      reasonKo: "스핀오프 42화 외주 납품 완료 및 계약 기간 종료",
      leases,
      serverNowMs,
      signingSecret: vaultDemo.signingSecret,
      previousReceiptHash: expectedPrev,
      expectedPreviousReceiptHash: expectedPrev,
    });
    const receipt = result.receipt;
    if (result.ok && receipt) {
      setLeases(result.updatedLeases);
      setReceipts((prev) => [...prev, receipt]);
    }
  };

  const handleResetOffboarding = (): void => {
    setLeases(vaultDemo.leases);
    setReceipts([]);
  };

  const tabs: readonly { readonly id: PanelTabId; readonly labelKo: string; readonly badge: string }[] = [
    { id: "canon", labelKo: "세계관 브랜치", badge: `${criticalConflicts.length}건` },
    {
      id: "vault",
      labelKo: "에셋 금고·시트",
      badge: `${vaultReport.blockedCount}차단 · ${vaultReport.warningCount}경고`,
    },
    { id: "rbac", labelKo: "권한·외주 회수", badge: `활성 ${contractorActiveLeases.length}` },
    { id: "lineage", labelKo: "프리팹·계보 원장", badge: `${prefabPlan.upgradeCount}자동` },
  ];

  return (
    <section
      aria-label="회사 세계관 원장 및 프라이빗 에셋 금고 관제 패널"
      className={`rounded-2xl border border-line bg-panel p-4 text-fg shadow-sm [word-break:keep-all] ${className}`}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card px-2.5 py-0.5 text-[11px] font-semibold text-fg-2">
            <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>{canonDemo.orgName} · Org Canon &amp; Vault</span>
          </div>
          <h2 className="text-base font-bold tracking-tight text-fg [text-wrap:balance]">
            회사 세계관 원장 · 프라이빗 에셋 금고 관제
          </h2>
          <p className="text-xs text-fg-2">
            마스터 세계관 충돌 차단, 법인 시트 Rights BOM, 외주 원클릭 회수, 프리팹 라이브 링크와 정산 원장을 한 화면에서 검증합니다.
          </p>
        </div>
        <OrgGovernanceStatusSvg
          criticalConflictCount={criticalConflicts.length}
          contractorActiveLeaseCount={contractorActiveLeases.length}
        />
      </header>

      <div role="tablist" aria-label="회사 세계관 및 금고 관제 탭" className="mt-3 flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`${BTN_BASE} ${
                isSelected
                  ? "border border-accent bg-accent text-on-accent"
                  : "border border-line bg-card text-fg hover:bg-raised"
              }`}
            >
              <span>{tab.labelKo}</span>
              <span className="rounded-md bg-canvas/20 px-1.5 py-0.5 text-[10px] tabular-nums">
                {tab.badge}
              </span>
            </button>
          );
        })}
      </div>

      {activeTab === "canon" && (
        <div role="tabpanel" aria-label="세계관 브랜치" className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <GitBranch className="h-4 w-4 text-accent" aria-hidden="true" />
              <span className="text-xs font-semibold">
                기준 마스터: {canonDemo.mainBranch.titleName} (r{canonDemo.mainBranch.baseRevision})
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedBranchKey("spinoff");
                  setLastMergeEval(null);
                }}
                className={selectedBranchKey === "spinoff" ? BTN_PRIMARY : BTN_OUTLINE}
              >
                스핀오프: 야경꾼 외전
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedBranchKey("prequel");
                  setLastMergeEval(null);
                }}
                className={selectedBranchKey === "prequel" ? BTN_PRIMARY : BTN_OUTLINE}
              >
                프리퀄: 여명기
              </button>
            </div>
          </div>

          {branchConflicts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-good bg-good-soft p-3 text-xs text-good">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>크로스-타이틀 설정 충돌 0건입니다. 마스터 세계관으로 안전하게 병합할 수 있습니다.</span>
            </div>
          ) : (
            <ul className="space-y-2" aria-label="감지된 세계관 충돌 목록">
              {branchConflicts.map((conflict) => (
                <li
                  key={conflict.conflictId}
                  className={`rounded-xl border p-3 text-xs ${
                    conflict.severity === "critical"
                      ? "border-bad bg-bad-soft text-fg"
                      : "border-warn bg-warning-soft text-fg"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold">
                      <ShieldAlert className="h-3.5 w-3.5 text-bad" aria-hidden="true" />
                      {conflict.entityName} · {conflict.kind}
                    </span>
                    <span className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] font-semibold">
                      {conflict.severity === "critical" ? "치명 충돌(병합 차단)" : "검토 주의"}
                    </span>
                  </div>
                  <p className="mt-1.5 text-fg">{conflict.messageKo}</p>
                  <p className="mt-1 text-[11px] text-fg-2">
                    기준: {conflict.mainSummary} / 제안: {conflict.branchSummary}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <div className="space-y-2.5 rounded-xl border border-line bg-card p-3">
            <label htmlFor={overrideInputId} className="block text-xs font-semibold text-fg">
              총괄 PD 충돌 예외 승인 사유(12자 이상 기록 시에만 예외 병합 허용)
            </label>
            <input
              id={overrideInputId}
              type="text"
              value={overrideReason}
              onChange={(event) => setOverrideReason(event.target.value)}
              className={`min-h-11 w-full rounded-lg border border-line bg-canvas px-3 text-xs text-fg ${FOCUS_RING}`}
            />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleStrictMergeCheck} className={BTN_OUTLINE}>
                기본 병합 검사 실행
              </button>
              <button type="button" onClick={handlePdOverrideMerge} className={BTN_PRIMARY}>
                총괄 PD 예외 승인 병합
              </button>
            </div>
            {lastMergeEval && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-lg border p-2.5 text-xs ${
                  lastMergeEval.allowed ? "border-good bg-good-soft text-fg" : "border-bad bg-bad-soft text-fg"
                }`}
              >
                <p className="font-bold">
                  {lastMergeEval.allowed
                    ? `병합 승인 완료 (${lastMergeEval.gate} · r${lastMergeEval.mergedBranch?.baseRevision ?? 0})`
                    : `병합 차단 (${lastMergeEval.gate})`}
                </p>
                {lastMergeEval.blockReasons.length > 0 && (
                  <p className="mt-1 text-[11px]">{lastMergeEval.blockReasons[0]}</p>
                )}
                {lastMergeEval.auditEntryHash && (
                  <p className="mt-1 font-mono text-[11px] tabular-nums text-fg-2">
                    감사 해시: {shortHash(lastMergeEval.auditEntryHash)}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "vault" && (
        <div role="tabpanel" aria-label="에셋 금고 및 시트 경보" className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap gap-2">
              {CHANNEL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedChannel(opt.id)}
                  className={selectedChannel === opt.id ? BTN_PRIMARY : BTN_OUTLINE}
                >
                  {opt.labelKo}
                </button>
              ))}
            </div>
            <span className="font-mono text-[11px] tabular-nums text-fg-2">
              Rights BOM {shortHash(vaultReport.reportHash)}
            </span>
          </div>

          <ul className="space-y-2" aria-label="법인 에셋 시트 및 만료 경보 목록">
            {vaultReport.items.map((item) => (
              <li
                key={item.assetId}
                className={`rounded-xl border p-3 text-xs ${
                  item.gate === "block"
                    ? "border-bad bg-bad-soft"
                    : item.gate === "warn"
                      ? "border-warn bg-warning-soft"
                      : "border-line bg-card"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-fg">{item.assetName}</span>
                  <div className="flex items-center gap-2 text-[11px] tabular-nums">
                    <span>시트 {item.activeSeats}/{item.totalSeats}</span>
                    {item.daysUntilExpiry !== null && <span>만료 D-{Math.max(0, item.daysUntilExpiry)}</span>}
                    <span className="rounded-md border border-line bg-canvas px-2 py-0.5 font-semibold">
                      {item.gate === "block" ? "출고 차단" : item.gate === "warn" ? "D-14 경고" : "정상"}
                    </span>
                  </div>
                </div>
                <p className="mt-1 text-fg-2">{item.messageKo}</p>
                {item.replacements.length > 0 && (
                  <p className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-good bg-good-soft px-2 py-1 text-[11px] font-semibold text-good">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    사내 대체 추천: {item.replacements[0].name} ({item.replacements[0].reasonKo})
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {activeTab === "rbac" && (
        <div role="tabpanel" aria-label="역할별 권한 및 외주 원클릭 회수" className="mt-4 space-y-3">
          <div className="overflow-x-auto rounded-xl border border-line bg-card p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold">
              <KeyRound className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>역할별 최소 권한 Allowlist 매트릭스</span>
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line text-fg-2">
                  <th className="py-1.5 pr-2 font-semibold">역할</th>
                  {MATRIX_ACTIONS.map((col) => (
                    <th key={col.action} className="px-2 py-1.5 font-semibold">{col.shortKo}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ORG_ROLES.map((role) => (
                  <tr key={role} className="border-b border-line/60 last:border-0">
                    <td className="py-1.5 pr-2 font-semibold text-fg">{ORG_ROLE_LABELS_KO[role]}</td>
                    {MATRIX_ACTIONS.map((col) => {
                      const ok = isRoleAllowedAction(role, col.action);
                      return (
                        <td key={col.action} className="px-2 py-1.5">
                          <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad"}`}>
                            {ok ? "허용" : "차단"}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2.5 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold">
                <UserX className="h-4 w-4 text-bad" aria-hidden="true" />
                <span>외주 원클릭 회수 시뮬레이터 (대상: contractor-kim)</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleOneClickOffboarding}
                  disabled={contractorActiveLeases.length === 0}
                  className={BTN_DANGER}
                >
                  외주 권한 즉시 회수
                </button>
                <button type="button" onClick={handleResetOffboarding} className={BTN_OUTLINE}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  시뮬레이션 초기화
                </button>
              </div>
            </div>

            <div className="grid gap-2 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-line bg-canvas p-2.5">
                <div className="text-[11px] text-fg-2">활성 외주 리스</div>
                <div className="mt-0.5 text-sm font-bold tabular-nums">{contractorActiveLeases.length}건</div>
              </div>
              <div className="rounded-lg border border-line bg-canvas p-2.5">
                <div className="text-[11px] text-fg-2">배정 컷(ep42-cut-08) 편집</div>
                <div className={`mt-0.5 text-xs font-bold ${contractorCutAccess.allowed ? "text-good" : "text-bad"}`}>
                  {contractorCutAccess.allowed ? "허용(계약 활성)" : `차단(${contractorCutAccess.reasonCode})`}
                </div>
              </div>
              <div className="rounded-lg border border-line bg-canvas p-2.5">
                <div className="text-[11px] text-fg-2">마스터 3D 원본 내려받기</div>
                <div className="mt-0.5 text-xs font-bold text-bad">
                  {contractorMasterDownload.allowed ? "허용" : `상시 차단(${contractorMasterDownload.reasonCode})`}
                </div>
              </div>
            </div>

            {latestReceipt && (
              <div role="status" aria-live="polite" className="rounded-lg border border-good bg-good-soft p-3 text-xs text-fg">
                <p className="inline-flex items-center gap-1.5 font-bold text-good">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  원클릭 회수 영수증 발급 완료 · 잔류 활성 리스 {latestReceipt.residualActiveLeases}건 · 서명{" "}
                  {latestReceiptVerified ? "검증 통과" : "오류"}
                </p>
                <p className="mt-1 text-[11px] tabular-nums text-fg-2">
                  회수 리스 {latestReceipt.revokedLeaseIds.length}건 · 폐기 세션 토큰{" "}
                  {latestReceipt.invalidatedSessionTokenIds.length}건 · OPFS 캐시 만료{" "}
                  {latestReceipt.purgedOfflineOpfsCacheKeys.length}건
                </p>
                <p className="mt-1 font-mono text-[11px] text-fg-2">
                  SHA-256: {shortHash(latestReceipt.signatureHash)}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "lineage" && (
        <OrgPrefabAndLineageTabSection prefabPlan={prefabPlan} lineageReport={lineageReport} />
      )}
    </section>
  );
}
