/**
 * 브러시 물리·WASM·렌더 허브 지연 로드 통합 패널·진단 팩.
 * - 기본 탭(`StudioBrushPhysicsProPanel`)을 제외한 모든 서브 패널 및 오라클 진단을 단일 지연 청크로 묶는다.
 */
import "../brush/surface-3d-preview";
import "../brush/custom-tip-builder";
import "../federated-style-lora";
import "../nocode-shader-grid";
import "../vector-ink-projection";
import "../visual-integrity-oracle";
import "../vrm-auto-shader-transfer";
import "../vrm-hair-transplant";
import "../vrm-lookdev-golden";
import "../wasm64/runtime-bridge";
import "../webgpu-crowd-director";
import "../render/adaptive-lod-ringbuffer";
import "../webgpu-xpbd-lighting";
import "../webnn-pigment-director";

import { StudioAtelierInkOpticalPanel } from "../ink-optical-grain";
import { StudioAtelierIsaBrushUltraPanel } from "../brush/isa-simd-kernel";
import { StudioBrush3dExtremePanel } from "../brush/surface-3d-preview/StudioBrush3dPanel";
import * as deltaMod from "../brush/baked-tile-cache/incremental-delta-stroke-buffer";
import * as bakerMod from "../brush/baked-tile-cache/layer-stroke-bitmap-baker";
import * as atlasMod from "../brush/baked-tile-cache/real-media-tip-atlas";
import { StudioBrushCustomLabPanel } from "../brush/custom-tip-builder/StudioBrushCustomLabPanel";
import * as auditMod from "../brush/catalog-uniqueness-audit/brush-catalog-visual-dedupe-audit";
import { StudioDependencyWasm64AuditPanel } from "../wasm64/dependency-auditor";
import { StudioNaturalMediaShowcase } from "../drawing/StudioNaturalMediaShowcase";
import { StudioQuickShapeGuide } from "../drawing/StudioQuickShapeGuide";
import { StudioFederatedLoraStreamPanel } from "../federated-style-lora/StudioFederatedLoraStreamPanel";
import { StudioGigaCanvasSwapPanel } from "../giga-canvas-virtual-swap";
import { StudioInfiniteZoomSpatialPanel } from "../infinite-zoom-spatial-gpu";
import { StudioNativeWasmMigrationPanel } from "../native-wasm-migration-studio";
import { StudioNextgenDrawingFrontierPanel } from "../drawing/wetness-hdr-camera-lint/StudioModernDrawingPanel";
import { StudioNoCodeShaderGridPanel } from "../nocode-shader-grid/StudioNoCodeShaderGridPanel";
import { StudioPrismSpatialRenderPanel } from "../prism-spatial-render";
import { Studio3dWasm64LookdevPanel } from "../scene-3d/npr-wasm-pipeline/Studio3dWasm64LookdevPanel";
import * as fiberMod from "../studio-fiber-bristle-brush-worker-client";
import { StudioGpuLayoutScenePanel } from "../gpu-scene-layout";
import * as particleMod from "../studio-physics-particle-brush-worker-client";
import * as spectralMod from "../workspace/spectral-pigment-mixing-provider";
import { StudioTactileBrushTexturePanel } from "../brush/tactile-surface-texture";
import { StudioVectorInkProjectionPanel } from "../vector-ink-projection/StudioVectorInkProjectionPanel";
import { StudioVisualIntegrityOraclePanel } from "../visual-integrity-oracle/StudioVisualIntegrityOraclePanel";
import { StudioVrmAutoShaderTransferPanel } from "../vrm-auto-shader-transfer/StudioVrmAutoShaderTransferPanel";
import { StudioVrmHairTransplantPanel } from "../vrm-hair-transplant/StudioVrmHairTransplantPanel";
import { StudioVrmLookdevGoldenPanel } from "../vrm-lookdev-golden/StudioVrmLookdevGoldenPanel";
import { StudioWasm64EngineHubPanel } from "../wasm64/drawing-runtime/StudioWasm64EngineHubPanel";
import { StudioWasm64HotpathPanel } from "../wasm64/runtime-bridge/StudioWasm64HotpathPanel";
import { StudioWebgpuCrowdDirectorPanel } from "../webgpu-crowd-director/StudioWebgpuCrowdDirectorPanel";
import { StudioWebGpuNextgenRuntimePanel } from "../render/adaptive-lod-ringbuffer/StudioWebGpuModernRuntimePanel";
import { StudioWebGpuRadiancePanel } from "../webgpu-radiance-cascades";
import { StudioWebgpuXpbdLightingPanel } from "../webgpu-xpbd-lighting/StudioWebgpuXpbdLightingPanel";
import * as gpuMod from "../webgpu-zero-copy-studio/drawing-tools-perf-soak-harness";
import { StudioWebnnPigmentDirectorPanel } from "../webnn-pigment-director/StudioWebnnPigmentDirectorPanel";

export const BRUSH_WASM_FRONTIER_PANELS = {
  StudioAtelierInkOpticalPanel,
  StudioAtelierIsaBrushUltraPanel,
  StudioBrush3dExtremePanel,
  StudioBrushCustomLabPanel,
  StudioDependencyWasm64AuditPanel,
  StudioNaturalMediaShowcase,
  StudioQuickShapeGuide,
  StudioFederatedLoraStreamPanel,
  StudioGigaCanvasSwapPanel,
  StudioInfiniteZoomSpatialPanel,
  StudioNativeWasmMigrationPanel,
  StudioNextgenDrawingFrontierPanel,
  StudioNoCodeShaderGridPanel,
  StudioPrismSpatialRenderPanel,
  Studio3dWasm64LookdevPanel,
  StudioGpuLayoutScenePanel,
  StudioTactileBrushTexturePanel,
  StudioVectorInkProjectionPanel,
  StudioVisualIntegrityOraclePanel,
  StudioVrmAutoShaderTransferPanel,
  StudioVrmHairTransplantPanel,
  StudioVrmLookdevGoldenPanel,
  StudioWasm64EngineHubPanel,
  StudioWasm64HotpathPanel,
  StudioWebgpuCrowdDirectorPanel,
  StudioWebGpuNextgenRuntimePanel,
  StudioWebGpuRadiancePanel,
  StudioWebgpuXpbdLightingPanel,
  StudioWebnnPigmentDirectorPanel,
} as const;

export {
  StudioAtelierInkOpticalPanel,
  StudioAtelierIsaBrushUltraPanel,
  StudioBrush3dExtremePanel,
  StudioBrushCustomLabPanel,
  StudioDependencyWasm64AuditPanel,
  StudioNaturalMediaShowcase,
  StudioQuickShapeGuide,
  StudioFederatedLoraStreamPanel,
  StudioGigaCanvasSwapPanel,
  StudioInfiniteZoomSpatialPanel,
  StudioNativeWasmMigrationPanel,
  StudioNextgenDrawingFrontierPanel,
  StudioNoCodeShaderGridPanel,
  StudioPrismSpatialRenderPanel,
  Studio3dWasm64LookdevPanel,
  StudioGpuLayoutScenePanel,
  StudioTactileBrushTexturePanel,
  StudioVectorInkProjectionPanel,
  StudioVisualIntegrityOraclePanel,
  StudioVrmAutoShaderTransferPanel,
  StudioVrmHairTransplantPanel,
  StudioVrmLookdevGoldenPanel,
  StudioWasm64EngineHubPanel,
  StudioWasm64HotpathPanel,
  StudioWebgpuCrowdDirectorPanel,
  StudioWebGpuNextgenRuntimePanel,
  StudioWebGpuRadiancePanel,
  StudioWebgpuXpbdLightingPanel,
  StudioWebnnPigmentDirectorPanel,
};

export async function runBrushWorkerDiagnosticsSummary(): Promise<string> {
  const multiLightMod = await import("../studio-multi-light-surface-worker-client");
  const provider = spectralMod.createStudioSpectralPigmentProvider();
  return `강모(${fiberMod.StudioFiberBristleWorkerClient.name}) · 다중광(${multiLightMod.StudioMultiLightSurfaceWorkerClient.name}) · 입자(${particleMod.StudioPhysicsParticleWorkerClient.name}) · 스펙트럼 안료 ${spectralMod.STUDIO_SPECTRAL_PIGMENT_SAMPLE_COUNT}밴드(${spectralMod.STUDIO_SPECTRAL_PIGMENT_MODEL}, ${provider.status})`;
}

export interface FrontierOracleSnapshot {
  readonly catalogBrushes: number;
  readonly namingParityPct: number;
  readonly kmGreenRgb: string;
  readonly liveCommitDiffMax: number;
  readonly soakAllPassed: boolean;
  readonly soakMaxP95Ms: number;
}

export function runFrontierLiveEngineOracle(): FrontierOracleSnapshot {
  const km = atlasMod.mixPigmentsKubelkaMunk({ r: 20, g: 61, b: 199 }, { r: 250, g: 214, b: 23 }, 0.5);
  const baker = new bakerMod.LayerStrokeBitmapBaker({ maxMemoryBytes: 8 * 1024 * 1024 });
  const liveBuf = new deltaMod.IncrementalDeltaStrokeBuffer();
  liveBuf.beginStroke({ strokeId: "oracle-1", tipId: "graphite-pencil-6b", color: { r: 30, g: 34, b: 40 }, radiusPx: 10 });
  liveBuf.appendPoints([{ x: 16, y: 24, pressure: 0.45 }, { x: 48, y: 36, pressure: 0.82 }, { x: 80, y: 24, pressure: 0.35 }]);
  const livePreview = liveBuf.composePreviewRegion(baker, "L0", 0, 0, 96, 64);
  liveBuf.commitToBaker(baker, "L0");
  const committed = baker.readRegion("L0", 0, 0, 96, 64);
  const parityDiff = deltaMod.computeRgbaRegionDiff(livePreview, committed);
  baker.dispose();

  const audit = auditMod.runFullBrushCatalogAudit();
  const soak = gpuMod.runFullDrawingToolsSoakBenchmark({ soakTicks: 180 });
  const maxP95 = Math.max(
    soak.mixed12Brushes.timing.p95Ms,
    soak.composite10Filters.timing.p95Ms,
    soak.multiObject500Arap.timing.p95Ms,
    soak.multiUser8Crdt.timing.p95Ms,
    soak.simulated30MinSoak.timing.p95Ms,
  );
  return {
    catalogBrushes: audit.totalBrushes,
    namingParityPct: Number((audit.namingParityRate01 * 100).toFixed(1)),
    kmGreenRgb: `rgb(${km.r}, ${km.g}, ${km.b})`,
    liveCommitDiffMax: parityDiff.maxAbsDiff,
    soakAllPassed: soak.allPassed,
    soakMaxP95Ms: Number(maxP95.toFixed(2)),
  };
}
