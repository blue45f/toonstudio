import { AlertTriangle, CheckCircle2, Cpu, Play, ShieldAlert, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";

import { DeadlineBatchExpertDrawer } from "./DeadlineBatchExpertDrawer";
import { generateEphemeralSessionKeyHex } from "./crypto-digest-utils";
import {
  DEADLINE_RECIPE_PRESETS,
  PLATFORM_DELIVERY_PROFILES,
  auditEpisodeRightsBom,
  computeSafeVerticalSlices,
  executeDeadlineBatchRecipe,
  type DeadlineBatchExecutionResult,
  type DeadlineRecipePreset,
  type EpisodeLocaleTextTrack,
  type EpisodeUsedAsset,
  type ProtectedVerticalBand,
  type RightsBomAuditResult,
} from "./deadline-batch-recipe-engine";
import {
  HYBRID_GPU_WORKLOAD_KINDS,
  routeHybridGpuComputeJob,
  type DeviceComputeProfile,
  type ServerGpuBudgetPolicy,
} from "./hybrid-gpu-compute-router";

export interface DeadlineBatchAndGpuRouterPanelProps {
  readonly episodeId?: string;
  readonly episodeTitle?: string;
  readonly totalHeightPx?: number;
  readonly sourceWidthPx?: number;
  readonly usedAssets?: readonly EpisodeUsedAsset[];
  readonly protectedBands?: readonly ProtectedVerticalBand[];
  readonly localeTracks?: readonly EpisodeLocaleTextTrack[];
  readonly deviceProfile?: DeviceComputeProfile;
  readonly budgetPolicy?: ServerGpuBudgetPolicy;
  readonly reviewerId?: string;
  /** 외부 서버 주입 교정본 서명 키(미지정 시 메모리 CSPRNG 32바이트 세션 키를 1회 생성). */
  readonly proofSigningKey?: string;
  readonly evaluatedAtIso?: string;
  readonly shaderVersion?: string;
  readonly adapterFingerprint?: string;
  readonly onBatchExecuted?: (result: DeadlineBatchExecutionResult) => void;
}

const DEFAULT_ASSETS: readonly EpisodeUsedAsset[] = Object.freeze([
  Object.freeze({
    assetId: "brush-gpen-pro",
    name: "스튜디오 G펜 마스터",
    category: "brush",
    licenseStatus: "commercial-allowed",
    allowedRegions: Object.freeze(["GLOBAL"]),
  }),
  Object.freeze({
    assetId: "bg3d-seoul-street-v2",
    name: "서울 골목길 3D 배경 세트",
    category: "bg3d",
    licenseStatus: "attribution-required",
    allowedRegions: Object.freeze(["GLOBAL"]),
    attributionText: "ToonStudio 3D 배경 카탈로그 (CC-BY)",
  }),
  Object.freeze({
    assetId: "font-ko-dialog-sans",
    name: "웹툰 대사 고딕 본문",
    category: "font",
    licenseStatus: "commercial-allowed",
    allowedRegions: Object.freeze(["GLOBAL"]),
  }),
]);

const DEFAULT_PROTECTED_BANDS: readonly ProtectedVerticalBand[] = Object.freeze([
  Object.freeze({ id: "face-hero-01", kind: "character-face", topPx: 1180, bottomPx: 1380 }),
  Object.freeze({ id: "bubble-intro-02", kind: "speech-bubble", topPx: 2440, bottomPx: 2640 }),
  Object.freeze({ id: "face-rival-03", kind: "character-face", topPx: 3720, bottomPx: 3940 }),
]);

const DEFAULT_LOCALE_TRACKS: readonly EpisodeLocaleTextTrack[] = Object.freeze([
  Object.freeze({ localeCode: "ko-KR", bubbleCount: 42, verifiedSafeMarginPx: 28, rtlMirroredApplied: false }),
  Object.freeze({ localeCode: "en-US", bubbleCount: 42, verifiedSafeMarginPx: 28, rtlMirroredApplied: false }),
  Object.freeze({ localeCode: "ja-JP", bubbleCount: 42, verifiedSafeMarginPx: 36, rtlMirroredApplied: false }),
  Object.freeze({ localeCode: "ar-SA", bubbleCount: 42, verifiedSafeMarginPx: 32, rtlMirroredApplied: true }),
]);

const DEFAULT_DEVICE_PROFILE: DeviceComputeProfile = Object.freeze({
  webgpuAvailable: true,
  webgpuDeviceLost: false,
  vramTierGb: 6,
  thermalState: "nominal",
  batteryPct: 82,
  isOnAcPower: true,
  prefersLowPower: false,
});

const DEFAULT_BUDGET_POLICY: ServerGpuBudgetPolicy = Object.freeze({
  monthlyBudgetKrw: 30_000,
  spentKrw: 6_450,
  reservedKrw: 0,
  hardCapEnforced: true,
  perJobMaxKrw: 4_500,
});

const BUTTON_INTERACTION_CLASS =
  "min-h-11 rounded-lg border transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatKrw(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

function resolveRightsBadgeDisplay(audit: RightsBomAuditResult): {
  readonly labelKo: string;
  readonly toneClass: string;
  readonly severity: "good" | "bad" | "warn" | "cool";
} {
  switch (audit.summaryStatus) {
    case "commercial-cleared":
      return {
        labelKo: "Rights BOM 상업 납품 통과",
        toneClass: "border-good/30 bg-good/10 text-good",
        severity: "good",
      };
    case "commercial-blocked":
      return {
        labelKo: `Rights BOM 차단 ${audit.allFindings.length}건`,
        toneClass: "border-bad/30 bg-bad/10 text-bad",
        severity: "bad",
      };
    case "internal-proof-with-warnings":
      return {
        labelKo: `내부 교정 전용 · 경고 ${audit.unresolvedAssetCount}건`,
        toneClass: "border-warn/30 bg-warn/10 text-warn",
        severity: "warn",
      };
    case "internal-proof-only":
      return {
        labelKo: "내부 교정 전용",
        toneClass: "border-cool/30 bg-cool/10 text-cool",
        severity: "cool",
      };
  }
}

function batchStatusLabelKo(status: DeadlineBatchExecutionResult["status"]): string {
  switch (status) {
    case "completed":
      return "배치 완료";
    case "partial-failure":
      return "부분 실패 (타깃 격리)";
    case "blocked":
      return "권리 게이트 차단";
    case "cancelled":
      return "실행 취소됨";
  }
}

export function DeadlineBatchAndGpuRouterPanel({
  episodeId = "EP-024",
  episodeTitle = "제24화 밤의 경계",
  totalHeightPx = 5600,
  sourceWidthPx = 1600,
  usedAssets = DEFAULT_ASSETS,
  protectedBands = DEFAULT_PROTECTED_BANDS,
  localeTracks = DEFAULT_LOCALE_TRACKS,
  deviceProfile = DEFAULT_DEVICE_PROFILE,
  budgetPolicy = DEFAULT_BUDGET_POLICY,
  reviewerId = "pd-review-01",
  proofSigningKey,
  evaluatedAtIso,
  shaderVersion = "2026.12.1",
  adapterFingerprint = "studio-webgpu-adapter-v1",
  onBatchExecuted,
}: DeadlineBatchAndGpuRouterPanelProps) {
  const [selectedPresetId, setSelectedPresetId] =
    useState<DeadlineRecipePreset["id"]>("kr-dual-deadline");
  const [hardCapEnforced, setHardCapEnforced] = useState<boolean>(budgetPolicy.hardCapEnforced);
  const [ephemeralSessionKey] = useState<string>(() => generateEphemeralSessionKeyHex(32));
  const [sessionTimestampIso] = useState<string>(() => new Date().toISOString());
  const [runCounter, setRunCounter] = useState<number>(0);
  const [batchResult, setBatchResult] = useState<DeadlineBatchExecutionResult | null>(null);
  const [batchErrorKo, setBatchErrorKo] = useState<string | null>(null);

  const effectiveTimestampIso = evaluatedAtIso ?? sessionTimestampIso;
  const effectiveSigningKey = proofSigningKey?.trim() || ephemeralSessionKey;
  const usingLocalPreviewKey = !proofSigningKey?.trim();

  const activePreset = useMemo(
    () =>
      DEADLINE_RECIPE_PRESETS.find((preset) => preset.id === selectedPresetId) ??
      DEADLINE_RECIPE_PRESETS[0],
    [selectedPresetId],
  );

  const rightsAuditState = useMemo<{
    readonly audit: RightsBomAuditResult | null;
    readonly errorKo: string | null;
  }>(() => {
    try {
      return {
        audit: auditEpisodeRightsBom(usedAssets, activePreset.targetIds, {
          evaluatedAtIso: effectiveTimestampIso,
        }),
        errorKo: null,
      };
    } catch (error) {
      return {
        audit: null,
        errorKo: error instanceof Error ? error.message : "Rights BOM 감사에 실패했습니다.",
      };
    }
  }, [activePreset.targetIds, effectiveTimestampIso, usedAssets]);

  const slicePreview = useMemo(() => {
    try {
      let totalSlices = 0;
      let totalAvoided = 0;
      let totalBytes = 0;
      for (const targetId of activePreset.targetIds) {
        const profile = PLATFORM_DELIVERY_PROFILES[targetId];
        const scale = sourceWidthPx > 0 ? profile.widthPx / sourceWidthPx : 1;
        const scaledHeight = Math.max(1, Math.round(totalHeightPx * scale));
        const plan = computeSafeVerticalSlices({
          totalHeightPx: scaledHeight,
          maxSliceHeightPx: profile.maxSliceHeightPx,
          protectedBands: protectedBands.map((band) => ({
            ...band,
            topPx: Math.round(band.topPx * scale),
            bottomPx: Math.round(band.bottomPx * scale),
          })),
        });
        totalSlices += plan.slices.length;
        totalAvoided += plan.avoidedCutCount;
        totalBytes += Math.round(profile.widthPx * scaledHeight * 0.28);
      }
      return { totalSlices, totalAvoided, totalBytes, errorKo: null as string | null };
    } catch (error) {
      return {
        totalSlices: 0,
        totalAvoided: 0,
        totalBytes: 0,
        errorKo: error instanceof Error ? error.message : "슬라이스 미리보기 계산에 실패했습니다.",
      };
    }
  }, [activePreset.targetIds, protectedBands, sourceWidthPx, totalHeightPx]);

  const effectiveBudgetPolicy: ServerGpuBudgetPolicy = useMemo(
    () => ({ ...budgetPolicy, hardCapEnforced }),
    [budgetPolicy, hardCapEnforced],
  );

  const onDeviceRatioPct = useMemo(() => {
    try {
      const sampleDecisions = HYBRID_GPU_WORKLOAD_KINDS.map((kind) =>
        routeHybridGpuComputeJob(
          {
            jobId: `ratio-${kind}`,
            workload: kind,
            complexityUnits: kind === "heavy-4k-upscale-batch" ? 6 : 2,
            userExplicitlyApprovedServerGpu: false,
          },
          deviceProfile,
          effectiveBudgetPolicy,
        ),
      );
      const localCount = sampleDecisions.filter(
        (item) => item.route === "on-device-webgpu" || item.route === "on-device-wasm-cpu",
      ).length;
      return Math.round((localCount / sampleDecisions.length) * 100);
    } catch {
      return 0;
    }
  }, [deviceProfile, effectiveBudgetPolicy]);

  const budgetCommittedKrw = budgetPolicy.spentKrw + (budgetPolicy.reservedKrw ?? 0);
  const budgetUtilizationPct =
    budgetPolicy.monthlyBudgetKrw > 0
      ? Math.min(100, Math.round((budgetCommittedKrw / budgetPolicy.monthlyBudgetKrw) * 100))
      : 100;

  function handleRunBatch() {
    setRunCounter((prev) => prev + 1);
    try {
      const result = executeDeadlineBatchRecipe({
        episodeId,
        episodeTitle,
        totalHeightPx,
        sourceWidthPx,
        targetIds: activePreset.targetIds,
        useHighResMaster: activePreset.useHighResMaster,
        usedAssets,
        protectedBands,
        localeTracks,
        reviewerId,
        proofSigningKey: effectiveSigningKey,
        checkpointSigningKey: effectiveSigningKey,
        executedAtIso: effectiveTimestampIso,
        allowInternalProofWithRightsWarning: true,
      });
      setBatchErrorKo(null);
      setBatchResult(result);
      onBatchExecuted?.(result);
    } catch (error) {
      setBatchResult(null);
      setBatchErrorKo(error instanceof Error ? error.message : "마감 배치 실행 중 오류가 발생했습니다.");
    }
  }

  const rightsBadge = rightsAuditState.audit ? resolveRightsBadgeDisplay(rightsAuditState.audit) : null;
  const meterValueText = `${formatKrw(budgetCommittedKrw)} / ${formatKrw(budgetPolicy.monthlyBudgetKrw)} (${budgetUtilizationPct}%)`;

  return (
    <section
      data-testid="deadline-batch-gpu-router-panel"
      aria-label="원클릭 마감 배치와 하이브리드 GPU 라우터"
      className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4 text-fg"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-fg [text-wrap:balance] [word-break:keep-all]">
            원클릭 마감 배치 · 하이브리드 GPU 가드
          </h2>
          <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">
            {episodeTitle} ({episodeId}) · 온디바이스 우선 + 서버 GPU 상한 가드
          </p>
        </div>
        {rightsBadge ? (
          <span
            role="status"
            data-testid="rights-bom-status-badge"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold [word-break:keep-all] ${rightsBadge.toneClass}`}
          >
            {rightsBadge.severity === "good" || rightsBadge.severity === "cool" ? (
              <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{rightsBadge.labelKo}</span>
          </span>
        ) : (
          <span
            role="alert"
            data-testid="rights-bom-status-badge"
            className="inline-flex items-center gap-1.5 rounded-lg border border-bad/30 bg-bad/10 px-2.5 py-1 text-xs font-semibold text-bad"
          >
            <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Rights BOM 오류</span>
          </span>
        )}
      </header>

      <div
        role="group"
        aria-label="마감 배치 프리셋 선택"
        className="grid grid-cols-1 gap-2 rounded-xl border border-line bg-card p-2 sm:grid-cols-3"
      >
        {DEADLINE_RECIPE_PRESETS.map((preset) => {
          const active = preset.id === activePreset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`preset-btn-${preset.id}`}
              aria-pressed={active}
              onClick={() => {
                setSelectedPresetId(preset.id);
                setBatchResult(null);
                setBatchErrorKo(null);
              }}
              className={`${BUTTON_INTERACTION_CLASS} flex flex-col items-start justify-center px-3 py-2 text-left [word-break:keep-all] ${
                active
                  ? "border-accent bg-accent text-on-accent forced-colors:border-[Highlight]"
                  : "border-line bg-raised text-fg hover:border-line-strong hover:bg-card"
              }`}
            >
              <span className="text-xs font-bold">
                {active ? "✓ " : ""}
                {preset.labelKo}
              </span>
              <span className={`mt-0.5 text-[0.7rem] ${active ? "text-on-accent/90" : "text-fg-3"}`}>
                타깃 {preset.targetIds.length}종{active ? " · 선택됨" : ""}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-line bg-raised px-2 py-2">
            <div className="text-[0.68rem] text-fg-3 [word-break:keep-all]">예상 슬라이스</div>
            <div data-testid="slice-preview-count" className="mt-0.5 text-sm font-bold tabular-nums text-fg">
              {slicePreview.totalSlices}장
            </div>
          </div>
          <div className="rounded-lg border border-line bg-raised px-2 py-2">
            <div className="text-[0.68rem] text-fg-3 [word-break:keep-all]">예상 출력 용량</div>
            <div data-testid="slice-preview-bytes" className="mt-0.5 text-sm font-bold tabular-nums text-fg">
              {formatMegabytes(slicePreview.totalBytes)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-raised px-2 py-2">
            <div className="text-[0.68rem] text-fg-3 [word-break:keep-all]">말풍선·얼굴 회피</div>
            <div data-testid="slice-preview-avoided" className="mt-0.5 text-sm font-bold tabular-nums text-good">
              {slicePreview.totalAvoided}건
            </div>
          </div>
        </div>

        {rightsAuditState.audit && rightsAuditState.audit.allFindings.length > 0 ? (
          <div
            data-testid="rights-bom-block-callout"
            className="rounded-lg border border-bad/30 bg-bad/10 p-2.5 text-xs text-bad [word-break:keep-all]"
          >
            <p className="font-semibold">
              상업 납품이 안전 차단되었습니다. PD 내부 검수 교정본에는 권리 경고가 자동 각인됩니다.
            </p>
            <p className="mt-1 text-[0.72rem] text-fg-2">
              {rightsAuditState.audit.allFindings[0]?.recommendedActionKo}
            </p>
          </div>
        ) : null}

        {rightsAuditState.audit?.emptyAssetInventory ? (
          <p data-testid="empty-bom-warning" className="rounded-lg border border-warn/30 bg-warn/10 p-2 text-xs text-warn [word-break:keep-all]">
            {rightsAuditState.audit.inventoryWarningsKo[0]}
          </p>
        ) : null}

        {usingLocalPreviewKey ? (
          <p data-testid="ephemeral-key-notice" className="text-[0.7rem] text-fg-3 [word-break:keep-all]">
            로컬 미리보기 세션 키(CSPRNG 32B) 활성 · 실배포 환경에서는 서버 서명 키를 주입하세요.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-fg-2 [word-break:keep-all]">{activePreset.summaryKo}</p>
          <button
            type="button"
            data-testid="run-deadline-batch-btn"
            onClick={handleRunBatch}
            className={`${BUTTON_INTERACTION_CLASS} inline-flex items-center gap-1.5 border-accent bg-accent px-4 text-xs font-bold text-on-accent hover:opacity-95`}
          >
            <Play className="size-3.5 shrink-0" aria-hidden="true" />
            <span>원클릭 마감 배치 실행</span>
          </button>
        </div>

        <div aria-live="polite" data-testid="batch-execution-live-region" className="text-xs">
          {batchErrorKo ? (
            <p role="alert" className="rounded-lg border border-bad/30 bg-bad/10 p-2.5 text-bad [word-break:keep-all]">
              실행 #{runCounter} 오류: {batchErrorKo}
            </p>
          ) : null}
          {batchResult ? (
            <div className="mt-1 flex flex-col gap-1.5 rounded-lg border border-line bg-raised p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-semibold text-fg [word-break:keep-all]">
                  {batchResult.status === "completed" ? (
                    <CheckCircle2 data-testid="batch-status-icon-completed" className="size-3.5 text-good" aria-hidden="true" />
                  ) : batchResult.status === "blocked" ? (
                    <ShieldAlert data-testid="batch-status-icon-blocked" className="size-3.5 text-bad" aria-hidden="true" />
                  ) : (
                    <AlertTriangle data-testid="batch-status-icon-warning" className="size-3.5 text-warn" aria-hidden="true" />
                  )}
                  <span>
                    실행 #{runCounter} · {batchStatusLabelKo(batchResult.status)} ({batchResult.status}) · 총{" "}
                    {batchResult.totalSlices}장 · 서버 비용{" "}
                    <span className="tabular-nums">{formatKrw(batchResult.estimatedServerCostKrw)}</span>
                  </span>
                </span>
                <span className="font-mono text-[0.68rem] text-fg-3">
                  SHA-256 {batchResult.recipeDigestHex.slice(0, 12)}
                </span>
              </div>
              <ul className="flex flex-col gap-1">
                {batchResult.targets.map((target) => (
                  <li
                    key={target.targetId}
                    className="flex flex-wrap items-center justify-between gap-1 text-[0.72rem] text-fg-2"
                  >
                    <span className="font-medium text-fg">
                      {PLATFORM_DELIVERY_PROFILES[target.targetId].labelKo}
                    </span>
                    <span className="font-mono text-[0.68rem] text-fg-3">
                      {target.status} · {target.outputDirectory}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
            <Cpu className="size-4 text-accent" aria-hidden="true" />
            <span>하이브리드 GPU 예산 가드</span>
          </div>
          <span
            role="status"
            data-testid="on-device-ratio-pill"
            className="rounded-lg border border-good/30 bg-good/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-good"
          >
            온디바이스 기본 비중 {onDeviceRatioPct}%
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-fg-2">
            <span className="[word-break:keep-all]">월간 서버 GPU 사용 / 상한</span>
            <span data-testid="budget-gauge-text" className="font-semibold tabular-nums text-fg">
              {meterValueText}
            </span>
          </div>
          <div
            role="meter"
            aria-label="월간 서버 GPU 예산 사용률"
            aria-valuenow={budgetUtilizationPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={meterValueText}
            className="h-2 w-full overflow-hidden rounded-full border border-line bg-raised"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none forced-colors:bg-[Highlight] ${
                budgetUtilizationPct >= 90 ? "bg-bad" : budgetUtilizationPct >= 70 ? "bg-warn" : "bg-accent"
              }`}
              style={{ width: `${budgetUtilizationPct}%` }}
            />
          </div>
        </div>

        <label className="inline-flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line bg-raised px-3 text-xs font-medium text-fg [word-break:keep-all]">
          <span>
            {hardCapEnforced
              ? "월간 서버 GPU 하드캡 잠금 (초과 과금 원천 차단)"
              : "소프트캡 모드 활성 (초과 시 건별 명시 승인 필요)"}
          </span>
          <input
            type="checkbox"
            data-testid="hard-cap-toggle"
            checked={hardCapEnforced}
            onChange={(event) => {
              setHardCapEnforced(event.target.checked);
            }}
            className="size-4 accent-accent"
          />
        </label>
      </div>

      <DeadlineBatchExpertDrawer
        shaderVersion={shaderVersion}
        adapterFingerprint={adapterFingerprint}
        deviceProfile={deviceProfile}
        budgetPolicy={effectiveBudgetPolicy}
      />
    </section>
  );
}
