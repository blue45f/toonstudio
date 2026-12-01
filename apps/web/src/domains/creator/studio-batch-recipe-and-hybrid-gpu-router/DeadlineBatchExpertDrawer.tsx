import { ChevronDown, Layers, SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

import {
  HYBRID_GPU_WORKLOAD_KINDS,
  HYBRID_WORKLOAD_CATALOG,
  routeHybridGpuComputeJob,
  type DeviceComputeProfile,
  type DeviceThermalState,
  type HybridComputeRouteTarget,
  type HybridGpuWorkloadKind,
  type ServerGpuBudgetPolicy,
} from "./hybrid-gpu-compute-router";
import {
  WGSL_BRUSH_TYPES,
  createOpfsPipelineCacheStore,
  specializeWgslMicroShader,
  type OpfsPipelineCacheStats,
  type WgslBrushType,
} from "./wgsl-shader-specialization";

export interface DeadlineBatchExpertDrawerProps {
  readonly shaderVersion: string;
  readonly adapterFingerprint: string;
  readonly deviceProfile: DeviceComputeProfile;
  readonly budgetPolicy: ServerGpuBudgetPolicy;
}

const BUTTON_CLASS =
  "min-h-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:border-line-strong enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function formatKrw(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

function routeLabelKo(route: HybridComputeRouteTarget): string {
  switch (route) {
    case "on-device-webgpu":
      return "온디바이스 WebGPU";
    case "on-device-wasm-cpu":
      return "온디바이스 WASM64/CPU";
    case "server-gpu-capped":
      return "예산 상한 서버 GPU";
    case "queued-offpeak-or-local-downgrade":
      return "로컬 분할 / 상한 보호 대기";
  }
}

function routeToneClass(route: HybridComputeRouteTarget): string {
  switch (route) {
    case "on-device-webgpu":
      return "border-good/30 bg-good/10 text-good";
    case "on-device-wasm-cpu":
      return "border-cool/30 bg-cool/10 text-cool";
    case "server-gpu-capped":
      return "border-accent/40 bg-accent-soft text-accent";
    case "queued-offpeak-or-local-downgrade":
      return "border-warn/30 bg-warn/10 text-warn";
  }
}

export function DeadlineBatchExpertDrawer({
  shaderVersion,
  adapterFingerprint,
  deviceProfile,
  budgetPolicy,
}: DeadlineBatchExpertDrawerProps) {
  const brushSelectId = useId();
  const workloadSelectId = useId();
  const thermalSelectId = useId();

  const [selectedBrush, setSelectedBrush] = useState<WgslBrushType>("ink-pen");
  const [simWorkload, setSimWorkload] = useState<HybridGpuWorkloadKind>("heavy-4k-upscale-batch");
  const [simThermal, setSimThermal] = useState<DeviceThermalState>(deviceProfile.thermalState);
  const [simServerApproved, setSimServerApproved] = useState<boolean>(false);

  const cacheStore = useMemo(
    () => createOpfsPipelineCacheStore({ shaderVersion, adapterFingerprint }),
    [adapterFingerprint, shaderVersion],
  );

  const [cacheStats, setCacheStats] = useState<OpfsPipelineCacheStats>(() => cacheStore.getStats());

  const activeShaderSpec = useMemo(
    () => ({
      shaderVersion,
      adapterFingerprint,
      brushType: selectedBrush,
      hasNormalChannel: selectedBrush === "npr-contour",
      hasDepthChannel: selectedBrush === "npr-contour",
      colorSpace: "srgb" as const,
      tileSize: 32 as const,
      supportsSubgroups: true,
      supportsShaderF16: false,
    }),
    [adapterFingerprint, selectedBrush, shaderVersion],
  );

  useEffect(() => {
    let mounted = true;
    void cacheStore.compileOrFetch(activeShaderSpec).then(() => {
      if (mounted) {
        setCacheStats(cacheStore.getStats());
      }
    });
    return () => {
      mounted = false;
    };
  }, [activeShaderSpec, cacheStore]);

  const specializedShaderPreview = useMemo(
    () => specializeWgslMicroShader(activeShaderSpec),
    [activeShaderSpec],
  );

  const simulatedDecision = useMemo(
    () =>
      routeHybridGpuComputeJob(
        {
          jobId: `sim-${simWorkload}`,
          workload: simWorkload,
          complexityUnits:
            simWorkload === "heavy-4k-upscale-batch" || simWorkload === "video-animatic-transcode"
              ? 6
              : 2,
          userExplicitlyApprovedServerGpu: simServerApproved,
        },
        { ...deviceProfile, thermalState: simThermal },
        budgetPolicy,
      ),
    [budgetPolicy, deviceProfile, simServerApproved, simThermal, simWorkload],
  );

  async function handleProbeCacheHit() {
    await cacheStore.compileOrFetch(activeShaderSpec);
    setCacheStats(cacheStore.getStats());
  }

  return (
    <details
      data-testid="expert-wgsl-router-details"
      className="group rounded-xl border border-line bg-card p-3"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-fg [word-break:keep-all]">
        <span className="inline-flex items-center gap-1.5">
          <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
          <span>전문가 진단 · WGSL 특화 캐시 & 라우팅 시뮬레이터</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span
            data-testid="expert-cache-summary-badge"
            className="rounded-md border border-line bg-raised px-2 py-0.5 text-[0.68rem] font-semibold tabular-nums text-fg-2"
          >
            적중률 {cacheStats.hitRatePct}% · {cacheStats.entryCount}/{cacheStats.maxEntries}
          </span>
          <ChevronDown
            className="size-4 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </span>
      </summary>

      <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
        <div className="flex flex-col gap-2 rounded-lg border border-line bg-raised p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
              <Layers className="size-3.5 text-accent" aria-hidden="true" />
              <span>WGSL 마이크로 셰이더 특화 · OPFS LRU 캐시</span>
            </span>
            <span className="text-[0.7rem] tabular-nums text-fg-3">
              정적 제거 분기 {specializedShaderPreview.eliminatedBranchCount}개 ·{" "}
              {(cacheStats.totalBytes / 1024).toFixed(1)} KB
            </span>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label htmlFor={brushSelectId} className="flex flex-1 flex-col gap-1 text-[0.72rem] text-fg-2">
              <span>특화 대상 브러시 커널</span>
              <select
                id={brushSelectId}
                value={selectedBrush}
                onChange={(event) => {
                  setSelectedBrush(event.target.value as WgslBrushType);
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              >
                {WGSL_BRUSH_TYPES.map((brush) => (
                  <option key={brush} value={brush}>
                    {brush}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              data-testid="probe-wgsl-cache-btn"
              onClick={() => {
                void handleProbeCacheHit();
              }}
              className={BUTTON_CLASS}
            >
              캐시 적중 검증
            </button>
          </div>

          <p
            data-testid="wgsl-pipeline-key"
            className="truncate font-mono text-[0.68rem] text-fg-3"
            title={specializedShaderPreview.pipelineCacheKey}
          >
            Key: {specializedShaderPreview.pipelineCacheKey}
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-line bg-raised p-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label htmlFor={workloadSelectId} className="flex flex-col gap-1 text-[0.72rem] text-fg-2">
              <span>시뮬레이션 작업 종류</span>
              <select
                id={workloadSelectId}
                data-testid="sim-workload-select"
                value={simWorkload}
                onChange={(event) => {
                  setSimWorkload(event.target.value as HybridGpuWorkloadKind);
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              >
                {HYBRID_GPU_WORKLOAD_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {HYBRID_WORKLOAD_CATALOG[kind].labelKo}
                  </option>
                ))}
              </select>
            </label>
            <label htmlFor={thermalSelectId} className="flex flex-col gap-1 text-[0.72rem] text-fg-2">
              <span>기기 발열 상태</span>
              <select
                id={thermalSelectId}
                data-testid="sim-thermal-select"
                value={simThermal}
                onChange={(event) => {
                  setSimThermal(event.target.value as DeviceThermalState);
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              >
                <option value="nominal">정상 (nominal)</option>
                <option value="fair">보통 (fair)</option>
                <option value="serious">발열 높음 (serious)</option>
                <option value="critical">과열 보호 (critical)</option>
              </select>
            </label>
          </div>

          <label className="inline-flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 text-xs text-fg [word-break:keep-all]">
            <span>고부하 배치 서버 GPU 보조 명시 승인</span>
            <input
              type="checkbox"
              data-testid="sim-server-approve-toggle"
              checked={simServerApproved}
              onChange={(event) => {
                setSimServerApproved(event.target.checked);
              }}
              className="size-4 accent-accent"
            />
          </label>

          <div
            data-testid="sim-route-verdict"
            className={`flex flex-col gap-1 rounded-lg border p-2.5 text-xs [word-break:keep-all] ${routeToneClass(simulatedDecision.route)}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>결정 경로: {routeLabelKo(simulatedDecision.route)}</span>
              <span className="tabular-nums">
                예상 서버 비용 {formatKrw(simulatedDecision.estimatedServerCostKrw)}
              </span>
            </div>
            <p className="text-[0.72rem] text-fg-2">{simulatedDecision.explanationKo}</p>
          </div>
        </div>
      </div>
    </details>
  );
}
