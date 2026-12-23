import { CheckCircle2, ChevronDown, Cpu, Layers, Paintbrush, Compass, UserCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { dispatchCharacterCommand } from "../character-platform/application/character-command-dispatcher";
import { CharacterOperationCoordinator } from "../character-platform/application/character-operation-coordinator";
import {
  planCharacterPurposeApply,
  type CharacterApplyPurpose,
} from "../character-platform/apply/character-purpose-apply-plan";
import {
  CHARACTER_CAPABILITY_EVIDENCE_LEVELS,
  CHARACTER_CAPABILITY_EVIDENCE_VERSION,
} from "../character-platform/compatibility/character-capability-evidence";
import { migrateCharacterPoseV2ToV3 } from "../character-platform/pose-document/character-pose-migrate";
import { STUDIO_DCC_CATALOG_FEATURE_DISPATCH_REVISION } from "../hybrid-dcc/studio-dcc-catalog-feature-dispatch";
import {
  STUDIO_DCC_KERNEL_COVERAGE_REVISION,
  studioCatalogKernelReadyIds,
} from "../hybrid-dcc/studio-dcc-catalog-registry";
import { STUDIO_DCC_SECTION6_LITE_OPS_REVISION } from "../hybrid-dcc/studio-dcc-section6-lite-ops";
import { STUDIO_HYBRID_EDIT_PRODUCT_SURFACES } from "../hybrid-dcc/studio-hybrid-edit-product-admission";
import {
  STUDIO_HYBRID_AUTHORITY_ROLES,
  STUDIO_HYBRID_ENGINE_CONTRACT_REVISION,
} from "../hybrid-dcc/studio-hybrid-engine-contract";
import {
  STUDIO_HYBRID_PRESSURE_RENDER_DYNAMICS_VERSION,
  resolveStudioHybridPressureRenderDynamics,
} from "../hybrid-dcc/studio-hybrid-pressure-render-dynamics";
import {
  STUDIO_HYBRID_TEXTURED_VECTOR_INK_BUDGETS,
  STUDIO_HYBRID_TEXTURED_VECTOR_INK_PROVIDER_REVISION,
} from "../hybrid-dcc/studio-hybrid-textured-vector-ink-provider";
import {
  STUDIO_HYBRID_VECTOR_CONTRACT_ID,
  STUDIO_HYBRID_VECTOR_CONTRACT_VERSION,
} from "../hybrid-dcc/studio-hybrid-vector-geometry";
import {
  STUDIO_EXTERNAL_3D_PROVIDER,
  STUDIO_EXTERNAL_3D_TRIANGLE_BUDGET,
  STUDIO_EXTERNAL_3D_TRIPO_DEFAULT_MODEL,
  planStudioExternal3dIntake,
} from "../scene-3d/studio-external-3d-intake";
import { GEN3D_MCP_GENERATED_MODELS } from "../scene-3d/studio-gen3d-ecosystem-engine";
import { getStudioBg3dTripoGlbCalibration } from "./studio-bg3d-rea-webtoon-background-engine";
import { BG3D_HYBRID_DCC_CHARACTER_PASSES } from "./studio-bg3d-hybrid-dcc-character-passes";
import {
  StudioScene3dDocumentCommandError,
  createStudioScene3dTransformOperation,
} from "../scene-3d/core-runtime/studio-scene3d-document-command";
import { resolveStudioScene3dLinkedLayerRoundTrip } from "../scene-3d/core-runtime/studio-scene3d-linked-layer-bridge";
import { disposeStudioWebGpuComputeDevicePool } from "../scene-3d/core-runtime/studio-webgpu-compute-device-pool";
import { applyStudioScene3dTemplateAtomically } from "../scene-3d/core-runtime/studio-scene3d-template-transaction";
import { scheduleStudioScene3dIdlePrewarm } from "../scene-3d/studio-scene3d-idle-prewarm";
import {
  STUDIO_ATTACHMENT_GRIP_PRESETS,
  STUDIO_ATTACHMENT_SOCKET_CATALOG,
} from "../vrm/studio-vrm-attachment-graph";
import { DEFAULT_AVATAR_FORGE_STATE } from "../vrm/studio-vrm-avatar-forge";
import { buildAvatarForgeBodyAdjustmentPlan } from "../vrm/studio-vrm-avatar-forge-body-plan";
import {
  STUDIO_VRM_AVATAR_REFERENCE_HARNESS_LIMITS,
  STUDIO_VRM_AVATAR_REFERENCE_HARNESS_VERSION,
} from "../vrm/studio-vrm-avatar-reference-recommendation-harness";
import { runStudioVrmComponentPsdExport } from "../vrm/studio-vrm-component-psd-export-job";
import {
  createStudioTextureArchiveRecord,
  planStudioTextureMemoryEviction,
} from "../vrm/studio-vrm-texture-dilation";
import { createStudioVrmTexturePaintCursor } from "../vrm/studio-vrm-texture-paint-cursor";
import {
  STUDIO_VRM_TEXTURE_PAINT_GPU_BYTES_PER_PIXEL,
  STUDIO_VRM_TEXTURE_PAINT_GPU_UPLOAD_LIMITS,
} from "../vrm/studio-vrm-texture-paint-gpu-upload";
import {
  STUDIO_VRM_XPBD_GARMENT_BAKE_BUDGETS,
  STUDIO_VRM_XPBD_GARMENT_BAKE_VERSION,
  createStudioVrmXpbdGarmentTopology,
  garmentSlotForKind,
  type StudioVrmXpbdGarmentAnchorFrame,
  type StudioVrmXpbdGarmentBodyProxies,
} from "../vrm/studio-vrm-xpbd-garment-bake";
import {
  bakeStudioVrmXpbdGarmentPoseGpu,
  type StudioVrmXpbdGarmentGpuBakeResult,
} from "../vrm/studio-vrm-xpbd-garment-gpu-bake";
import type { StudioVrmXpbdGarmentGpuDeviceLike } from "../vrm/studio-vrm-webgpu-xpbd-garment-compute";

const CHARACTER_APPLY_PURPOSES: readonly {
  readonly id: CharacterApplyPurpose;
  readonly labelKo: string;
}[] = [
  { id: "manuscript", labelKo: "원고 합치기" },
  { id: "line-and-color", labelKo: "선화·밑색 분리" },
  { id: "ai-control", labelKo: "AI 제어 패스" },
  { id: "review", labelKo: "검수 프리뷰" },
  { id: "file-export", labelKo: "다중 패스 내보내기" },
];

export interface StudioBg3dVrmHybridDccPanelProps {
  readonly disabled?: boolean;
  readonly gpuDevice?: StudioVrmXpbdGarmentGpuDeviceLike | null;
  readonly onGpuBakeResult?: (result: StudioVrmXpbdGarmentGpuBakeResult) => void;
  readonly onSelectApplyPurpose?: (purpose: CharacterApplyPurpose, passCount: number) => void;
  readonly onSelectAttachmentPreset?: (presetId: string) => void;
  readonly onPlanExternalIntake?: (prompt: string, maxTriangles: number) => void;
}

const INSPECT_ANCHOR_REST: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0, 1.42, 0], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1],
};
const INSPECT_ANCHOR_CURRENT: StudioVrmXpbdGarmentAnchorFrame = {
  center: [0.02, 1.44, 0.01], right: [0.99, 0, -0.14], up: [0, 1, 0], forward: [0.14, 0, 0.99],
};
const INSPECT_BODY: StudioVrmXpbdGarmentBodyProxies = {
  torso: { restHead: [0, 1.02, 0], restTail: [0, 1.46, 0], currentHead: [0.02, 1.04, 0.01], currentTail: [0.02, 1.48, 0.01], radius: 0.11, friction: 0.35 },
  hips: { restHead: [-0.09, 0.92, 0], restTail: [0.09, 0.92, 0], currentHead: [-0.07, 0.94, 0.01], currentTail: [0.11, 0.94, 0.01], radius: 0.1, friction: 0.35 },
  leftThigh: { restHead: [-0.08, 0.88, 0], restTail: [-0.08, 0.5, 0], currentHead: [-0.06, 0.9, 0.01], currentTail: [-0.14, 0.54, 0.05], radius: 0.07, friction: 0.35 },
  rightThigh: { restHead: [0.08, 0.88, 0], restTail: [0.08, 0.5, 0], currentHead: [0.1, 0.9, 0.01], currentTail: [0.16, 0.54, -0.04], radius: 0.07, friction: 0.35 },
  leftUpperArm: { restHead: [-0.19, 1.42, 0], restTail: [-0.21, 1.16, 0], currentHead: [-0.17, 1.44, 0.01], currentTail: [-0.23, 1.18, 0.04], radius: 0.045, friction: 0.35 },
  rightUpperArm: { restHead: [0.19, 1.42, 0], restTail: [0.21, 1.16, 0], currentHead: [0.21, 1.44, 0.01], currentTail: [0.26, 1.18, -0.03], radius: 0.045, friction: 0.35 },
};

/**
 * VRM 아바타·텍스처 페인트·XPBD 의상·캐릭터 플랫폼·하이브리드 DCC·Scene3D 트랜잭션 통합 패널.
 */
export function StudioBg3dVrmHybridDccPanel({
  disabled = false,
  gpuDevice,
  onGpuBakeResult,
  onSelectApplyPurpose,
  onSelectAttachmentPreset,
  onPlanExternalIntake,
}: StudioBg3dVrmHybridDccPanelProps) {
  const [applyPurpose, setApplyPurpose] = useState<CharacterApplyPurpose>("line-and-color");
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    STUDIO_ATTACHMENT_GRIP_PRESETS[0]?.id ?? "sword-one-hand",
  );
  const [externalKind, setExternalKind] = useState<"character" | "garment" | "prop">("prop");
  const [gpuBakeRunning, setGpuBakeRunning] = useState(false);
  const [gpuBakeResult, setGpuBakeResult] = useState<StudioVrmXpbdGarmentGpuBakeResult | null>(null);
  const ownedGpuDeviceRef = useRef<(StudioVrmXpbdGarmentGpuDeviceLike & { destroy?: () => void; lost?: Promise<unknown> }) | null>(null);
  const ownedGpuLostRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const owned = ownedGpuDeviceRef.current;
      ownedGpuDeviceRef.current = null;
      ownedGpuLostRef.current = false;
      if (owned) {
        disposeStudioWebGpuComputeDevicePool(owned);
        try { owned.destroy?.(); } catch { /* noop */ }
      }
    };
  }, []);

  useEffect(() => (
    gpuDevice
      ? scheduleStudioScene3dIdlePrewarm({ gpuDevice, prewarmGpuPipelines: true })
      : scheduleStudioScene3dIdlePrewarm()
  ), [gpuDevice]);

  const handleRunXpbdGpuBake = async () => {
    if (disabled || gpuBakeRunning) return;
    setGpuBakeRunning(true);
    try {
      const built = createStudioVrmXpbdGarmentTopology({
        kind: "top",
        metrics: { totalHeight: 1.6, headUnits: 8, hipsHeight: 0.95, legLength: 0.86, shoulderSpan: 0.18 },
        restAnchor: INSPECT_ANCHOR_REST,
        restBody: INSPECT_BODY,
        segmentCount: 16,
        ringCount: 4,
      });
      if (!built.ok) return;
      if (gpuDevice === undefined && ownedGpuLostRef.current && ownedGpuDeviceRef.current) {
        const lostDevice = ownedGpuDeviceRef.current;
        ownedGpuDeviceRef.current = null;
        ownedGpuLostRef.current = false;
        disposeStudioWebGpuComputeDevicePool(lostDevice);
        try { lostDevice.destroy?.(); } catch { /* noop */ }
      }
      let targetDevice: StudioVrmXpbdGarmentGpuDeviceLike | null = gpuDevice !== undefined ? gpuDevice : ownedGpuDeviceRef.current;
      if (gpuDevice === undefined && !targetDevice) {
        const nav = typeof navigator !== "undefined" ? (navigator as { gpu?: GPU }) : null;
        try {
          const adapter = await nav?.gpu?.requestAdapter();
          const device = adapter ? await adapter.requestDevice() : null;
          if (device) {
            const castDevice = device as unknown as StudioVrmXpbdGarmentGpuDeviceLike & { destroy?: () => void; lost?: Promise<unknown> };
            if (!mountedRef.current) {
              disposeStudioWebGpuComputeDevicePool(castDevice);
              try { castDevice.destroy?.(); } catch { /* noop */ }
              return;
            }
            ownedGpuDeviceRef.current = castDevice;
            ownedGpuLostRef.current = false;
            void castDevice.lost?.then(() => {
              if (ownedGpuDeviceRef.current === castDevice) {
                ownedGpuLostRef.current = true;
              }
            });
            targetDevice = castDevice;
          }
        } catch {
          targetDevice = null;
        }
      }
      if (!mountedRef.current) return;
      const next = await bakeStudioVrmXpbdGarmentPoseGpu(
        built.topology,
        {
          expectedPoseGeneration: 1,
          poseGeneration: 1,
          expectedTopologySha256: built.topology.topologySha256,
          currentAnchor: INSPECT_ANCHOR_CURRENT,
          body: INSPECT_BODY,
          restToPoseSteps: 4,
          solverIterations: 4,
        },
        { device: targetDevice, useDevicePool: true, label: "panel-vrm-xpbd-bake" },
      );
      if (!mountedRef.current) return;
      setGpuBakeResult(next);
      onGpuBakeResult?.(next);
    } finally {
      if (mountedRef.current) setGpuBakeRunning(false);
    }
  };
  const bg3dTripoModels = useMemo(
    () => GEN3D_MCP_GENERATED_MODELS.filter((m) => m.domain === "bg3d"),
    [],
  );
  const [selectedBg3dModelId, setSelectedBg3dModelId] = useState<string>(
    bg3dTripoModels[0]?.id ?? "tripo3d-p2-bg-street-cafe-kit",
  );
  const activeBg3dModel = useMemo(
    () => bg3dTripoModels.find((m) => m.id === selectedBg3dModelId) ?? bg3dTripoModels[0]!,
    [bg3dTripoModels, selectedBg3dModelId],
  );
  const activeBg3dCalibration = useMemo(
    () => getStudioBg3dTripoGlbCalibration(activeBg3dModel.id),
    [activeBg3dModel.id],
  );

  const vrmAndTextureDiag = useMemo(() => {
    const bodyPlan = buildAvatarForgeBodyAdjustmentPlan(DEFAULT_AVATAR_FORGE_STATE.body);
    const cursorSvg = createStudioVrmTexturePaintCursor({
      blend: "normal",
      color: "#1e293b",
      sizeTexels: 24,
      tuning: { hardness: 0.8 },
    });
    const evictionPlan = planStudioTextureMemoryEviction(
      [
        {
          id: "tex-vrm-face",
          bytes: 4 * 1024 * 1024,
          active: true,
          dirty: false,
          lastUsedAtMs: 1000,
        },
      ],
      16 * 1024 * 1024,
    );
    const archiveRec = createStudioTextureArchiveRecord({
      modelHash: "vrm-canonical-01",
      channel: "color",
      width: 2,
      height: 2,
      pixels: new Uint8ClampedArray(16),
      colorSpace: "srgb",
      channelPacking: "rgba",
    });
    const topSlot = garmentSlotForKind(" pleated-skirt " as never) ?? "bottom";
    const psdExportAvailable = typeof runStudioVrmComponentPsdExport === "function";

    return {
      socketCount: STUDIO_ATTACHMENT_SOCKET_CATALOG.length,
      gripPresetCount: STUDIO_ATTACHMENT_GRIP_PRESETS.length,
      bodyAdjustedBones: bodyPlan.length,
      cursorReady: cursorSvg.startsWith("url("),
      residentTextures: evictionPlan.residentIds.length,
      archiveChannel: archiveRec.channel,
      gpuBytesPerPx: STUDIO_VRM_TEXTURE_PAINT_GPU_BYTES_PER_PIXEL,
      maxGpuTextureDim: STUDIO_VRM_TEXTURE_PAINT_GPU_UPLOAD_LIMITS.maxDimension,
      xpbdVersion: STUDIO_VRM_XPBD_GARMENT_BAKE_VERSION,
      xpbdMaxVerts: STUDIO_VRM_XPBD_GARMENT_BAKE_BUDGETS.maxParticles,
      topSlot,
      refHarnessVer: STUDIO_VRM_AVATAR_REFERENCE_HARNESS_VERSION,
      refHarnessMaxTopN: STUDIO_VRM_AVATAR_REFERENCE_HARNESS_LIMITS.maxQueries,
      psdExportAvailable,
    };
  }, []);

  const characterPlatformDiag = useMemo(() => {
    const applyPlan = planCharacterPurposeApply({
      purpose: applyPurpose,
      availablePasses: BG3D_HYBRID_DCC_CHARACTER_PASSES,
      replaceLinkedGroup: true,
    });

    const coordinator = new CharacterOperationCoordinator();
    const acquire = coordinator.tryAcquire({
      operationId: "op-pose-sync",
      owner: "studio-workbench",
      claims: [{ resource: "pose-preview", mode: "shared" }],
    });
    if (acquire.ok) {
      acquire.lease.release();
    }

    const bridgesReady =
      typeof dispatchCharacterCommand === "function" &&
      typeof migrateCharacterPoseV2ToV3 === "function";

    return {
      plannedPasses: applyPlan.passes.filter((p) => p.status === "planned").length,
      ready: applyPlan.ready,
      evidenceVersion: CHARACTER_CAPABILITY_EVIDENCE_VERSION,
      evidenceLevels: CHARACTER_CAPABILITY_EVIDENCE_LEVELS.length,
      leaseOk: acquire.ok,
      bridgesReady,
    };
  }, [applyPurpose]);

  const hybridDccAndScene3dDiag = useMemo(() => {
    const readyKernelIds = studioCatalogKernelReadyIds();
    const pressureDyn = resolveStudioHybridPressureRenderDynamics("ink-brush-soft", {
      rawPressure: 0.72,
      baseWidth: 12,
      baseOpacity: 0.9,
      baseFlow: 0.85,
    });

    const intakePlan = planStudioExternal3dIntake(
      {
        kind: externalKind,
        prompt: "웹툰 학원 소품 가방",
      },
      {
        cliTokenPresent: true,
        apiKeyPresent: false,
      },
      { ownerConfirmed: true },
    );

    const transformOp = createStudioScene3dTransformOperation({
      entityId: "node-prop-01",
      patch: { position: [0, 1, 0] },
    });
    const cmdErrCode = new StudioScene3dDocumentCommandError("EMPTY_TRANSACTION", "probe").code;
    const scene3dBridgesReady =
      typeof resolveStudioScene3dLinkedLayerRoundTrip === "function" &&
      typeof applyStudioScene3dTemplateAtomically === "function";

    return {
      kernelRev: STUDIO_DCC_KERNEL_COVERAGE_REVISION,
      dispatchRev: STUDIO_DCC_CATALOG_FEATURE_DISPATCH_REVISION,
      liteOpsRev: STUDIO_DCC_SECTION6_LITE_OPS_REVISION,
      readyKernelCount: readyKernelIds.length,
      productSurfaces: Object.keys(STUDIO_HYBRID_EDIT_PRODUCT_SURFACES).length,
      engineContractRev: STUDIO_HYBRID_ENGINE_CONTRACT_REVISION,
      authorityRoles: STUDIO_HYBRID_AUTHORITY_ROLES.length,
      pressureVer: STUDIO_HYBRID_PRESSURE_RENDER_DYNAMICS_VERSION,
      resolvedWidthPx: Math.round((pressureDyn?.resolvedWidth ?? 12) * 10) / 10,
      vectorInkRev: STUDIO_HYBRID_TEXTURED_VECTOR_INK_PROVIDER_REVISION,
      maxStampCount: STUDIO_HYBRID_TEXTURED_VECTOR_INK_BUDGETS.maxStations,
      vectorContractId: STUDIO_HYBRID_VECTOR_CONTRACT_ID,
      vectorContractVer: STUDIO_HYBRID_VECTOR_CONTRACT_VERSION,
      externalProvider: STUDIO_EXTERNAL_3D_PROVIDER,
      tripoModel: STUDIO_EXTERNAL_3D_TRIPO_DEFAULT_MODEL,
      triangleBudget: STUDIO_EXTERNAL_3D_TRIANGLE_BUDGET[externalKind],
      intakeStatus: intakePlan.status,
      transformEntityId: transformOp.id,
      cmdErrCode,
      scene3dBridgesReady,
    };
  }, [externalKind]);

  return (
    <div
      data-testid="bg3d-vrm-hybrid-dcc-panel"
      className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3 text-xs text-fg"
    >
      {/* 1. 캐릭터 플랫폼 적용 목적별 멀티패스 플래너 */}
      <div className="rounded-lg border border-line bg-panel/60 p-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-fg">
            <UserCheck className="size-3.5 text-accent" />
            캐릭터 플랫폼 적용 목적별 멀티패스 플래너
          </span>
          <span
            data-testid="bg3d-character-apply-readout"
            className="text-xs text-fg-2"
          >
            계획 패스 {characterPlatformDiag.plannedPasses}종 ·{" "}
            {characterPlatformDiag.ready ? "즉시 적용 가능" : "대기"} · 리스{" "}
            {characterPlatformDiag.leaseOk ? "정상" : "충돌"}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CHARACTER_APPLY_PURPOSES.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              data-testid={`bg3d-char-purpose-${item.id}`}
              onClick={() => {
                setApplyPurpose(item.id);
                onSelectApplyPurpose?.(item.id, characterPlatformDiag.plannedPasses);
              }}
              className={`rounded-md border px-2.5 py-1 text-xs ${
                applyPurpose === item.id
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {item.labelKo}
            </button>
          ))}
        </div>
      </div>

      {/* 2. VRM 어태치먼트 소켓·그립 & 텍스처 페인트·XPBD 의상 */}
      <div className="rounded-lg border border-line bg-panel/60 p-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-fg">
            <Paintbrush className="size-3.5 text-accent" />
            VRM 소켓·그립 그래프 ({vrmAndTextureDiag.socketCount}소켓) · GPU 페인트 · XPBD 의상 베이크
          </span>
          <span data-testid="bg3d-vrm-xpbd-readout" className="text-xs text-fg-2">
            체형 본 {vrmAndTextureDiag.bodyAdjustedBones}개 · XPBD v{vrmAndTextureDiag.xpbdVersion} (최대{" "}
            {vrmAndTextureDiag.xpbdMaxVerts}정점) · GPU 상한 {vrmAndTextureDiag.maxGpuTextureDim}px
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STUDIO_ATTACHMENT_GRIP_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              data-testid={`bg3d-vrm-grip-preset-${preset.id}`}
              onClick={() => {
                setSelectedPresetId(preset.id);
                onSelectAttachmentPreset?.(preset.id);
              }}
              className={`rounded-md border px-2.5 py-1 text-xs ${
                selectedPresetId === preset.id
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {preset.label} ({preset.contact})
            </button>
          ))}
        </div>
        <details
          data-testid="bg3d-vrm-xpbd-gpu-bake-details"
          className="group mt-2 overflow-hidden rounded-lg border border-line bg-card/60 open:bg-card"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span className="[word-break:keep-all]">의상 포즈 WebGPU 베이크 검수</span>
            <ChevronDown
              size={14}
              className="shrink-0 text-fg-3 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </summary>
          <div className="space-y-2 border-t border-line/70 px-2.5 pb-2.5 pt-2 text-xs [word-break:keep-all]">
            <button
              type="button"
              disabled={disabled || gpuBakeRunning}
              data-testid="bg3d-vrm-xpbd-gpu-bake-run"
              onClick={() => { void handleRunXpbdGpuBake(); }}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-accent/60 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              {gpuBakeRunning ? "WebGPU 베이크 실행 중…" : "의상 포즈 WebGPU 베이크 실행"}
            </button>
            {gpuBakeResult ? (
              <div
                data-testid="bg3d-vrm-xpbd-gpu-bake-result"
                className="space-y-1 rounded border border-line bg-panel/60 px-2 py-1.5 tabular-nums text-fg-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-fg">상태: {gpuBakeResult.status}</span>
                  <span>
                    {gpuBakeResult.elapsedMs.toFixed(1)}ms · 웜 할당 {gpuBakeResult.warmBufferAllocations}건
                  </span>
                </div>
                <div>
                  관통 정점 {gpuBakeResult.penetrationCount}개 · 최대 {(gpuBakeResult.maxCapsulePenetration * 1000).toFixed(2)}mm · 자동 전환 없음
                </div>
                {!gpuBakeResult.ok ? (
                  <p data-testid="bg3d-vrm-xpbd-gpu-bake-error" className="text-bad">
                    오류: {gpuBakeResult.detail}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </details>
      </div>

      {/* 3. 외부 3D 에셋 인테이크 (Tripo CLI) & Scene3D 트랜잭션 + 다운로드된 8종 3D 배경 GLB 직결 */}
      <div className="rounded-lg border border-line bg-panel/60 p-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-semibold text-fg">
            <Layers className="size-3.5 text-accent" />
            외부 3D 소재 인테이크 ({hybridDccAndScene3dDiag.externalProvider}) · 다운로드 3D 배경 GLB ({bg3dTripoModels.length}종)
          </span>
          <span data-testid="bg3d-external-intake-readout" className="text-xs text-fg-2">
            모델 {hybridDccAndScene3dDiag.tripoModel} · 삼각형 예산{" "}
            {hybridDccAndScene3dDiag.triangleBudget.toLocaleString()}개 ({hybridDccAndScene3dDiag.intakeStatus})
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "prop", labelKo: "소품 (25K)" },
              { id: "garment", labelKo: "의상 (25K)" },
              { id: "character", labelKo: "캐릭터 (90K)" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              data-testid={`bg3d-external-intake-${item.id}`}
              onClick={() => {
                setExternalKind(item.id);
                onPlanExternalIntake?.(
                  item.labelKo,
                  STUDIO_EXTERNAL_3D_TRIANGLE_BUDGET[item.id],
                );
              }}
              className={`rounded-md border px-2.5 py-1 text-xs ${
                externalKind === item.id
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {item.labelKo}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {bg3dTripoModels.map((model) => (
            <button
              key={model.id}
              type="button"
              disabled={disabled}
              data-testid={`bg3d-tripo-glb-${model.id}`}
              onClick={() => {
                setSelectedBg3dModelId(model.id);
                onPlanExternalIntake?.(`${model.nameKo} (${model.url})`, model.triangles);
              }}
              className={`rounded border px-2 py-0.5 text-xs ${
                activeBg3dModel.id === model.id
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-card text-fg-2 hover:text-fg"
              }`}
            >
              {model.nameKo} ({Math.round(model.byteSize / 1024)}KB)
            </button>
          ))}
        </div>
        <div
          data-testid="bg3d-tripo-active-glb-readout"
          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded border border-line/70 bg-card px-2 py-1 text-xs text-fg-2"
        >
          <span>
            활성 GLB: <strong>{activeBg3dModel.nameKo}</strong> (<code>{activeBg3dModel.url}</code> ·{" "}
            {activeBg3dModel.triangles.toLocaleString()} Tri · 파츠 {activeBg3dModel.customizableParts.length}개
            {activeBg3dCalibration
              ? ` · GLBForge 실측 보정 ${activeBg3dCalibration.calibratedScale}x · Y+${activeBg3dCalibration.groundYOffset}m`
              : ""}
            )
          </span>
          <a
            href={activeBg3dModel.url}
            download={activeBg3dModel.fileName}
            data-testid="bg3d-tripo-active-glb-download"
            className="rounded border border-accent/60 bg-accent-soft/40 px-2 py-0.5 font-semibold text-accent hover:bg-accent-soft"
          >
            .glb 다운로드 ({activeBg3dModel.fileName})
          </a>
        </div>
      </div>

      {/* 4. 하이브리드 DCC 커널·필압 다이나믹스·벡터 잉크 계약 요약 */}
      <div
        data-testid="bg3d-hybrid-dcc-summary"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card/80 px-2.5 py-2 text-xs text-fg-2"
      >
        <span className="flex items-center gap-1.5 font-medium text-fg">
          <Cpu className="size-3.5 text-good" />
          DCC 커널 Ready {hybridDccAndScene3dDiag.readyKernelCount}종 · 편집 표면{" "}
          {hybridDccAndScene3dDiag.productSurfaces}종 · 권한 역할{" "}
          {hybridDccAndScene3dDiag.authorityRoles}종
        </span>
        <span className="flex items-center gap-1.5">
          <Compass className="size-3.5 text-accent" />
          필압 폭 {hybridDccAndScene3dDiag.resolvedWidthPx}px · 벡터 계약{" "}
          {hybridDccAndScene3dDiag.vectorContractId} v{hybridDccAndScene3dDiag.vectorContractVer}
        </span>
        <span className="flex items-center gap-1.5">
          <CheckCircle2 className="size-3.5 text-good" />
          Scene3D 브리지 {hybridDccAndScene3dDiag.scene3dBridgesReady ? "정상" : "점검"} · 증거 레벨{" "}
          {characterPlatformDiag.evidenceLevels}단계
        </span>
      </div>
    </div>
  );
}
