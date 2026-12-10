import { StudioBg3dPostProcessVfxPanel } from "./StudioBg3dPostProcessVfxPanel";
import { Layers, Compass } from "lucide-react";
import { useMemo, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  evaluateFormatCompatibility,
  type CutAspectRatio,
  type StoryboardCut,
} from "../scene-3d/studio-3d-dcc-suite";
import { StudioVirtualSpaceCollaborationHub } from "../virtual-space/StudioVirtualSpaceCollaborationHub";
import { StudioBg3dAtmospherePanel } from "./StudioBg3dAtmospherePanel";
import { StudioBg3dBlenderFantasyWebtoonPanel } from "./StudioBg3dBlenderFantasyWebtoonPanel";
import { StudioBg3dCharacterAnimatorPanel } from "./StudioBg3dCharacterAnimatorPanel";
import { StudioBg3dClonerPanel } from "./StudioBg3dClonerPanel";
import { StudioBg3dCutStripPanel } from "./StudioBg3dCutStripPanel";
import { StudioBg3dDccScenePipelinePanel } from "./StudioBg3dDccScenePipelinePanel";
import { StudioBg3dDeformersPanel } from "./StudioBg3dDeformersPanel";
import { StudioBg3dDynamicComponentsPanel } from "./StudioBg3dDynamicComponentsPanel";
import { StudioBg3dHalftoneScreentonePanel } from "./StudioBg3dHalftoneScreentonePanel";
import { StudioBg3dOutputStylePanel } from "./StudioBg3dOutputStylePanel";
import { StudioBg3dMatCapStudioPanel } from "./StudioBg3dMatCapStudioPanel";
import { StudioBg3dParticleVfxPanel } from "./StudioBg3dParticleVfxPanel";
import {
  StudioBg3dPlaceSetImpactBadge,
  StudioBg3dPlaceSetPackagePanel,
} from "./StudioBg3dPlaceSetPackagePanel";
import { StudioBg3dRenderEffectsPanel } from "./StudioBg3dRenderEffectsPanel";
import { StudioBg3dShaperCharacterStudioPanel } from "./StudioBg3dShaperCharacterStudioPanel";
import { StudioBg3dSpatialModelerPanel } from "./StudioBg3dSpatialModelerPanel";
import { StudioBg3dSpatialFxPanel } from "./StudioBg3dSpatialFxPanel";
import type { BgPrimitive } from "../studio-background-3d-metadata";
import type { StudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";
import type { StudioBg3dExecuteSelectionArray } from "./studio-bg3d-selection-array";
import { StudioBg3dSpatialWebtoonPanel } from "./StudioBg3dSpatialWebtoonPanel";
import { StudioBg3dVrmHybridDccPanel } from "./StudioBg3dVrmHybridDccPanel";
import {
  acknowledgeAllStudioBg3dPlaceSetImpacts,
  acknowledgeStudioBg3dPlaceSetImpact,
  buildStudioBg3dPlaceSetImpactNotices,
  createStudioBg3dPlaceSetPackage,
  publishStudioBg3dPlaceSetVersion,
  type StudioBg3dPlaceSetPackage,
  type StudioBg3dPlaceSetState,
  type StudioBg3dPlaceSetUsageRef,
} from "./studio-bg3d-place-set-package";
import { useStudioBg3dProSuiteRuntime } from "./studio-bg3d-pro-suite-runtime-context";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";
import "./studio-bg3d-panels-i18n";

export type StudioBg3dWorkbenchTabId =
  | "atmosphere"
  | "blender-fantasy-webtoon"
  | "character-animator"
  | "cloner"
  | "cut-strip"
  | "dcc-pipeline"
  | "deformers"
  | "dynamic-components"
  | "halftone-screentone"
  | "matcap-studio"
  | "particle-vfx"
  | "place-set-package"
  | "postprocess-vfx"
  | "shaper-tooning"
  | "spatial-modeler"
  | "spatial-fx"
  | "spatial-webtoon"
  | "virtual-space-collab"
  | "vrm-hybrid-dcc";

interface WorkbenchTabMeta {
  readonly id: StudioBg3dWorkbenchTabId;
  readonly labelKo: string;
  readonly groupKo: string;
}
const STUDIO_BG3D_WORKBENCH_TABS: readonly WorkbenchTabMeta[] = Object.freeze([
  { id: "atmosphere", labelKo: "기상·하늘 미리보기", groupKo: "환경·VFX" },
  { id: "particle-vfx", labelKo: "파티클 VFX", groupKo: "환경·VFX" },
  { id: "postprocess-vfx", labelKo: "심도·블룸·색 보정", groupKo: "환경·VFX" },
  { id: "halftone-screentone", labelKo: "스크린톤·망점", groupKo: "셰이더·재질" },
  { id: "matcap-studio", labelKo: "MatCap·MToon", groupKo: "셰이더·재질" },
  { id: "blender-fantasy-webtoon", labelKo: "판타지·툰 렌더링·군중 도구", groupKo: "셰이더·재질" },
  { id: "spatial-fx", labelKo: "입체 효과음·말풍선", groupKo: "웹툰 연출" },
  { id: "cut-strip", labelKo: "컷 스트립·연속성", groupKo: "웹툰 연출" },
  { id: "shaper-tooning", labelKo: "장면 캐릭터 편집", groupKo: "웹툰 연출" },
  { id: "character-animator", labelKo: "등신대, 표정, 모션", groupKo: "캐릭터·DCC" },
  { id: "cloner", labelKo: "절차적 클로너", groupKo: "캐릭터·DCC" },
  { id: "deformers", labelKo: "디포머·CSG 불리언", groupKo: "캐릭터·DCC" },
  { id: "dynamic-components", labelKo: "다이나믹 컴포넌트", groupKo: "캐릭터·DCC" },
  { id: "spatial-modeler", labelKo: "공간 모델러", groupKo: "캐릭터·DCC" },
  { id: "dcc-pipeline", labelKo: "DCC, 도시, 렌즈, 품질", groupKo: "캐릭터·DCC" },
  { id: "vrm-hybrid-dcc", labelKo: "VRM, 아바타, 하이브리드 DCC", groupKo: "캐릭터·DCC" },
  { id: "place-set-package", labelKo: "장소 세트 예시", groupKo: "세트·XR" },
  { id: "spatial-webtoon", labelKo: "AR·VR 공간 웹툰", groupKo: "세트·XR" },
  { id: "virtual-space-collab", labelKo: "가상 공간 협업, 소셜, 미니앱", groupKo: "세트·XR" },
]);
const INITIAL_CUTS: readonly StoryboardCut[] = Object.freeze([
  {
    id: "cut-hub-1",
    cutNumber: 1,
    title: "1컷: 학원 복도 롱샷",
    aspectRatio: "16:9-cinematic",
    cameraPosition: [0, 1.6, 6],
    cameraTarget: [0, 1.4, 0],
    cameraFovDeg: 45,
    cameraRollDeg: 0,
    characterIds: ["hero-a"],
  },
  {
    id: "cut-hub-2",
    cutNumber: 2,
    title: "2컷: 주인공 감정 클로즈업",
    aspectRatio: "9:16-vertical-climax",
    cameraPosition: [0, 1.55, 2.4],
    cameraTarget: [0, 1.5, 0],
    cameraFovDeg: 35,
    cameraRollDeg: 0,
    characterIds: ["hero-a"],
  },
]);
const INITIAL_PLACE_SET_STATE: StudioBg3dPlaceSetState = {
  camera: {
    position: [0, 1.65, 5.2],
    target: [0, 1.2, 0],
    fovDegrees: 42,
  },
  lighting: {
    ambientIntensity: 0.65,
    ambientColor: "#fff8eb",
    key: {
      intensity: 1.15,
      color: "#fff1d6",
      direction: [0.45, 0.78, 0.42],
      castsShadow: true,
    },
    fill: {
      intensity: 0.4,
      color: "#cfe2ff",
      direction: [-0.5, 0.4, -0.3],
      castsShadow: false,
    },
  },
  environmentAssetId: "school-corridor-01",
  props: [
    {
      nodeId: "prop-desk-01",
      name: "교실 책상 세트",
      kind: "model",
      attachmentId: "att-desk-01",
      transform: {
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
      },
      visible: true,
    },
  ],
};
const SAMPLE_PLACE_SET_USAGES: readonly StudioBg3dPlaceSetUsageRef[] = Object.freeze([
  {
    episodeId: "ep-01",
    episodeLabel: "1화 등교길",
    shotId: "cut-03",
    shotLabel: "3컷 교실 창가",
    appliedVersion: 1,
  },
]);

export interface StudioBg3dAdvancedWorkbenchHubProps extends StudioBg3dWorkbenchHostPorts {
  readonly defaultTab?: StudioBg3dWorkbenchTabId;
  readonly disabled?: boolean;
  readonly onApplySceneCamera?: (camera: StudioBg3dCameraSettings, labelKo: string) => boolean | void;
  readonly onSyncSceneLineArt?: (enabled: boolean, summaryKo: string) => void;
}

/**
 * 3D 배경·웹툰 연출·DCC 전문 도구 통합 워크벤치 허브.
 * 14종의 전문 3D 패널과 하이브리드 DCC 호환성 진단을 단일 탭 스위처로 연결합니다.
 */
export function StudioBg3dAdvancedWorkbenchHub({
  defaultTab = "atmosphere",
  disabled = false,
  organization,
  roomDimensions,
  onInsertScenePrimitives,
  arraySelection,
  onExecuteSelectionArray,
  skpSourceSelection,
  onReadSkpSceneSource,
  onApplySkpSourceCamera,
  selectedMaterialId,
  applyReady,
  onApplySurfaceMaterial,
  primitiveEditSelection,
  onBeginPrimitiveEdit,
  onApplyPrimitiveEdit,
  sceneGlbExportUnavailableReason,
  onExportCurrentSceneGlb,
  onApplySceneCamera,
  onSyncSceneLineArt,
}: StudioBg3dAdvancedWorkbenchHubProps) {
  const t = useT();
  const bt = useBilingual("StudioBg3dAdvancedWorkbenchHub");
  const proSuiteRuntime = useStudioBg3dProSuiteRuntime();
  const liveSceneBound = Boolean(
    proSuiteRuntime
    || onInsertScenePrimitives
    || onApplySceneCamera
    || onApplySurfaceMaterial
    || onExecuteSelectionArray
    || onBeginPrimitiveEdit
    || onApplyPrimitiveEdit
    || onExportCurrentSceneGlb,
  );
  const [activeTab, setActiveTab] = useState<StudioBg3dWorkbenchTabId>(defaultTab);
  const [groupFilter, setGroupFilter] = useState<string>("전체");
  const [tabQuery, setTabQuery] = useState("");
  const [lastActionSummary, setLastActionSummary] = useState<string>(() => bt("도구를 선택하세요", "Choose a tool"));
  const [diagReport, setDiagReport] = useState<string | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);

  const runHybridDccVrmDiagnostics = async () => {
    setDiagRunning(true);
    try {
      const { runStudioBg3dDccVrmDiagnosticsSummary } = await import("./studio-bg3d-dcc-vrm-diagnostics");
      const summary = runStudioBg3dDccVrmDiagnosticsSummary();
      setDiagReport(summary);
      setLastActionSummary(summary);
    } catch (caught) {
      setDiagReport(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setDiagRunning(false);
    }
  };
  const [insertedPrimitiveCount, setInsertedPrimitiveCount] = useState(0);
  const [cuts, setCuts] = useState<readonly StoryboardCut[]>(INITIAL_CUTS);
  // 현재 문서와 연결되지 않은 버전·영향 예시다. 실제 정본의 저장·발행 상태로 사용하지 않는다.
  const [placeSet] = useState<StudioBg3dPlaceSetPackage>(() => {
    const v1 = createStudioBg3dPlaceSetPackage({
      placeId: "place-school-classroom",
      placeName: "예시 · 2학년 3반 교실",
      state: INITIAL_PLACE_SET_STATE,
      createdAt: "2026-10-25T09:00:00Z",
      note: "초기 교실 정본 등록",
    });
    const v2 = publishStudioBg3dPlaceSetVersion(
      v1,
      {
        ...INITIAL_PLACE_SET_STATE,
        camera: {
          ...INITIAL_PLACE_SET_STATE.camera,
          fovDegrees: 38,
        },
      },
      {
        createdAt: "2026-10-25T10:30:00Z",
        note: "창가 역광 카메라 화각 38° 조정",
      },
    );
    return v2.placeSet;
  });
  const [acknowledgedNoticeIds, setAcknowledgedNoticeIds] = useState<readonly string[]>([]);

  const placeSetNotices = useMemo(
    () => buildStudioBg3dPlaceSetImpactNotices(placeSet, SAMPLE_PLACE_SET_USAGES),
    [placeSet],
  );

  const dccFormatReport = useMemo(
    () => evaluateFormatCompatibility("GLB"),
    [],
  );

  const handleInsertScenePrimitives = (primitives: readonly BgPrimitive[], labelKo: string) => {
    if (disabled || proSuiteRuntime?.disabled || !onInsertScenePrimitives || primitives.length === 0) {
      setLastActionSummary(t("studio.bg3d.workbench.insertion.openScene", "배치하지 못했어요. 편집 가능한 3D 배경 장면을 열어 주세요."));
      return false;
    }
    try {
      if (!onInsertScenePrimitives(primitives, labelKo)) {
        setLastActionSummary(t("studio.bg3d.workbench.insertion.rejected", "배치하지 못했어요. 장면의 편집 잠금과 도형 한도를 확인해 주세요."));
        return false;
      }
      setInsertedPrimitiveCount((count) => count + primitives.length);
      setLastActionSummary(`${labelKo} · 장면 배치 완료`);
      return true;
    } catch {
      setLastActionSummary(t("studio.bg3d.workbench.insertion.failed", "장면에 배치하지 못했어요. 장면 상태를 확인해 주세요."));
      return false;
    }
  };

  const handleExecuteSelectionArray: StudioBg3dExecuteSelectionArray = (request) => {
    if (disabled || !onExecuteSelectionArray) {
      return { ok: false, code: "selection-unavailable", messageKo: t("studio.bg3d.array.openScene", "편집 가능한 3D 배경 장면을 열어 주세요.") };
    }
    const result = onExecuteSelectionArray(request);
    if (result.ok) {
      setInsertedPrimitiveCount((count) => count + result.addedNodeCount);
      setLastActionSummary(t("studio.bg3d.array.inserted", "선택 도형 반복 배치 완료"));
    } else setLastActionSummary(result.messageKo);
    return result;
  };

  const handleApplySceneCamera = (camera: StudioBg3dCameraSettings, labelKo: string) => {
    if (disabled || proSuiteRuntime?.disabled || (!proSuiteRuntime && !onApplySceneCamera)) return false;
    try {
      const accepted = proSuiteRuntime
        ? proSuiteRuntime.onApplyCameraView(camera) !== false
        : onApplySceneCamera?.(camera, labelKo) !== false;
      if (!accepted) {
        setLastActionSummary(t("studio.bg3d.camera.applyFailed", "카메라 구도를 적용하지 못했습니다."));
        return false;
      }
      setLastActionSummary(labelKo);
      return true;
    } catch {
      setLastActionSummary(t("studio.bg3d.camera.applyFailed", "카메라 구도를 적용하지 못했습니다."));
      return false;
    }
  };

  const handleSyncSceneLineArt = (enabled: boolean, summaryKo: string) => {
    proSuiteRuntime?.onSetLineArtPreview?.(enabled);
    setLastActionSummary(summaryKo);
    onSyncSceneLineArt?.(enabled, summaryKo);
  };

  const handleAddCut = (cut: StoryboardCut) => {
    setCuts((prev) => [...prev, cut]);
    setLastActionSummary(`컷 추가: ${cut.title}`);
  };

  const handleRemoveCut = (cutId: string) => {
    setCuts((prev) =>
      prev
        .filter((c) => c.id !== cutId)
        .map((c, idx) => ({ ...c, cutNumber: idx + 1 })),
    );
    setLastActionSummary(`컷 삭제: ${cutId}`);
  };

  const handleMoveCut = (cutId: string, direction: "up" | "down") => {
    setCuts((prev) => {
      const idx = prev.findIndex((c) => c.id === cutId);
      if (idx < 0) return prev;
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item!);
      return copy.map((c, i) => ({ ...c, cutNumber: i + 1 }));
    });
    setLastActionSummary(`컷 순서 이동: ${cutId} (${direction})`);
  };

  const handleUpdateCutAspect = (cutId: string, aspectRatio: CutAspectRatio) => {
    setCuts((prev) =>
      prev.map((c) => (c.id === cutId ? { ...c, aspectRatio } : c)),
    );
    setLastActionSummary(`컷 화면비 변경: ${aspectRatio}`);
  };

  return (
    <section
      data-testid="bg3d-advanced-workbench-hub"
      aria-label="3D 웹툰·DCC 통합 워크벤치 허브"
      className="mt-3 flex flex-col gap-3 rounded-xl border border-line bg-panel/60 p-3 text-xs text-fg"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex items-center gap-1.5 font-bold text-fg">
          <Layers className="size-4 text-accent" aria-hidden />
          <span>3D 웹툰·DCC 스페셜리스트 워크벤치 (14종 도구)</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="bg3d-workbench-live-scene-badge"
            data-live-scene-bound={liveSceneBound ? "true" : "false"}
            className={
              liveSceneBound
                ? "rounded-full border border-good/40 bg-good/12 px-2.5 py-0.5 text-xs font-semibold text-fg"
                : "rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs font-medium text-fg-2"
            }
          >
            {liveSceneBound
              ? bt("실시간 3D 장면 연동됨", "Live 3D scene bound")
              : bt("샘플 미리보기 모드", "Sample preview mode")}
          </span>
          <span
            data-testid="bg3d-workbench-dcc-compat-badge"
            className="rounded bg-raised px-2 py-0.5 font-mono text-xs text-fg-2"
          >
            DCC 호환성 ({dccFormatReport.format}): {dccFormatReport.grade} · 누적 3D 배치 {insertedPrimitiveCount}개
          </span>
          <span
            data-testid="bg3d-workbench-last-action"
            className="inline-flex items-center gap-1 rounded bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent"
          >
            <Compass className="size-3" aria-hidden />
            {lastActionSummary}
          </span>
        </div>
      </header>

      {/* Quick Modeler Bar + Category Filter & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/70 bg-card/60 p-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="스페셜리스트 도구 분류 필터">
          {(["전체", "캐릭터·DCC", "웹툰 연출", "셰이더·재질", "환경·VFX", "세트·XR"] as const).map((group) => (
            <button
              key={group}
              type="button"
              disabled={disabled}
              aria-pressed={groupFilter === group}
              onClick={() => setGroupFilter(group)}
              className={`min-h-11 rounded-full border px-2.5 text-xs font-semibold transition-colors ${
                groupFilter === group
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-3 hover:bg-raised hover:text-fg"
              }`}
            >
              {group}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="search"
            value={tabQuery}
            disabled={disabled}
            aria-label="스페셜리스트 도구 검색"
            placeholder="공간 모델러, 클로너, 스크린톤..."
            onChange={(event) => setTabQuery(event.target.value)}
            className="min-h-11 w-44 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setGroupFilter("전체");
              setTabQuery("");
              setActiveTab("spatial-modeler");
            }}
            className="min-h-11 rounded-lg border border-accent/55 bg-accent-soft px-2.5 text-xs font-bold text-accent hover:bg-accent/20"
          >
            공간 모델러 바로가기
          </button>
          <a
            href="/studio/3d/dcc/model"
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
          >
            정밀 3D 모델러
          </a>
        </div>
      </div>

      {/* Specialist Tool Tabs */}
      <div
        role="tablist"
        aria-label="3D 스페셜리스트 도구 탭"
        className="grid grid-cols-2 gap-1 sm:grid-cols-4"
      >
        {STUDIO_BG3D_WORKBENCH_TABS.filter((tab) => {
          const groupMatched = groupFilter === "전체" || tab.groupKo === groupFilter;
          const normalized = tabQuery.trim().toLocaleLowerCase("ko-KR");
          const queryMatched =
            !normalized
            || tab.labelKo.toLocaleLowerCase("ko-KR").includes(normalized)
            || tab.groupKo.toLocaleLowerCase("ko-KR").includes(normalized)
            || tab.id.includes(normalized);
          return groupMatched && queryMatched;
        }).map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              disabled={disabled}
              data-testid={`bg3d-workbench-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                selected
                  ? "border-accent bg-accent/15 font-bold text-accent shadow-xs"
                  : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              <span className="text-xs text-fg-3">{tab.groupKo}</span>
              <span className="truncate text-xs">{tab.labelKo}</span>
            </button>
          );
        })}
      </div>

      {/* Active Tool Surface */}
      <div
        role="tabpanel"
        data-testid={`bg3d-workbench-surface-${activeTab}`}
        className="rounded-xl border border-line bg-card"
      >
        {activeTab === "atmosphere" ? (
          <StudioBg3dAtmospherePanel
            disabled={disabled}
            onPresetChange={(preset) => setLastActionSummary(bt(`기상 미리보기: ${preset.name}`, `Weather preview: ${preset.name}`))}
            onSunAngleChange={(az, el) => setLastActionSummary(bt(`태양 미리보기: 방위 ${az}° / 고도 ${el}°`, `Sun preview: azimuth ${az}° / elevation ${el}°`))}
          />
        ) : null}

        {activeTab === "particle-vfx" ? (
          <StudioBg3dParticleVfxPanel
            disabled={disabled}
            onSelectPreset={(preset) => setLastActionSummary(`파티클 프리셋: ${preset}`)}
          />
        ) : null}

        {activeTab === "postprocess-vfx" ? (
          proSuiteRuntime ? <StudioBg3dRenderEffectsPanel ports={proSuiteRuntime.renderEffects} disabled={disabled || proSuiteRuntime.disabled} />
            : <StudioBg3dPostProcessVfxPanel />
        ) : null}

        {activeTab === "halftone-screentone" ? (
          proSuiteRuntime?.outputStyle ? (
            <StudioBg3dOutputStylePanel ports={proSuiteRuntime.outputStyle} disabled={disabled || proSuiteRuntime.disabled} />
          ) : <StudioBg3dHalftoneScreentonePanel
            onApplyScreentoneConfig={(cfg) =>
              setLastActionSummary(`스크린톤: ${cfg.frequencyLpi}LPI / ${cfg.colorTemperatureKelvin}K`)
            }
          />
        ) : null}

        {activeTab === "matcap-studio" ? (
          <StudioBg3dMatCapStudioPanel
            disabled={disabled}
            onApplyShader={(preset) => setLastActionSummary(`셰이더: ${preset.name}`)}
            onApplyMtoonPreset={(preset) => setLastActionSummary(`MToon LT: ${preset.label}`)}
            selectedMaterialId={selectedMaterialId ?? null}
            applyReady={applyReady}
            onApplyCc0SurfaceMaterial={(entry) => {
              if (!disabled && onApplySurfaceMaterial?.(entry.id) === true) {
                setLastActionSummary(`${entry.provider} · ${entry.labelKo}`);
              }
            }}
          />
        ) : null}

        {activeTab === "blender-fantasy-webtoon" ? (
          <StudioBg3dBlenderFantasyWebtoonPanel
            disabled={disabled}
            onApplyLightingRig={(rig, grade) =>
              setLastActionSummary(`조명 설정: ${rig.nameKo} (${grade})`)
            }
            onApplyNprShader={(preset, hex) =>
              setLastActionSummary(`툰 채색 설정: ${preset.nameKo} (${hex})`)
            }
            onApplyFreestyleInk={(preset, count) => {
              proSuiteRuntime?.onSetLineArtPreview?.(true);
              setLastActionSummary(`Freestyle 선화: ${preset.nameKo} (${count}선분)`);
            }}
            onApplyWeaponRig={(preset, blades) =>
              setLastActionSummary(`판타지 무기: ${preset.nameKo} (${blades}자루)`)
            }
            onApplyMonsterIk={(preset, pose) =>
              setLastActionSummary(`몬스터 iTaSC IK: ${preset.nameKo} (${pose})`)
            }
            onSimulateCrowd={(preset, agents) =>
              setLastActionSummary(`군단 Boid: ${preset.nameKo} (${agents}기)`)
            }
            onStatusChange={setLastActionSummary}
            onInsertScenePrimitives={handleInsertScenePrimitives}
            onApplySceneCamera={proSuiteRuntime || onApplySceneCamera ? handleApplySceneCamera : undefined}
            onSyncSceneLineArt={handleSyncSceneLineArt}
            proSuiteRuntime={proSuiteRuntime}
          />
        ) : null}

        {activeTab === "spatial-fx" ? (
          <StudioBg3dSpatialFxPanel
            disabled={disabled}
            onInsertSfxTypography={(cfg) => setLastActionSummary(`입체 효과음 추가: ${cfg.text}`)}
            onInsertSpeedLines={(cfg) => setLastActionSummary(`집중선 배치: ${cfg.rayCount}가닥`)}
            onGenerateSpeedLineSet={(set) =>
              setLastActionSummary(`3D 집중선 세트: ${set.kind} (${set.totalLines}선분)`)
            }
            onInsertSpeechBubble={(bubble) => setLastActionSummary(`3D 말풍선: ${bubble.text}`)}
            onInsertEmoteSticker={(emote) => setLastActionSummary(`이모트 스티커: ${emote.kind}`)}
          />
        ) : null}

        {activeTab === "cut-strip" ? (
          <StudioBg3dCutStripPanel
            cuts={cuts}
            disabled={disabled}
            onAddCut={handleAddCut}
            onRemoveCut={handleRemoveCut}
            onMoveCut={handleMoveCut}
            onUpdateCutAspect={handleUpdateCutAspect}
            onExportPsdManifest={(manifest) =>
              setLastActionSummary(`PSD 내보내기: ${manifest.cuts.length}컷`)
            }
          />
        ) : null}

        {activeTab === "shaper-tooning" ? (
          <StudioBg3dShaperCharacterStudioPanel
            disabled={disabled || Boolean(proSuiteRuntime?.disabled)}
            onStatusChange={setLastActionSummary}
            onInsertScenePrimitives={onInsertScenePrimitives ? handleInsertScenePrimitives : undefined}
            baseCamera={proSuiteRuntime?.baseCamera}
            onApplySceneCamera={proSuiteRuntime || onApplySceneCamera ? handleApplySceneCamera : undefined}
          />
        ) : null}

        {activeTab === "character-animator" ? (
          <StudioBg3dCharacterAnimatorPanel
            onApplyProportions={(spec) =>
              setLastActionSummary(`등신대 비율: 머리 ${spec.headScale}x`)
            }
            onApplyFacialExpression={() => setLastActionSummary("애니 표정 프리셋 적용")}
            onPlayAnimationClip={(clipId) => setLastActionSummary(`모션 클립 재생: ${clipId}`)}
            onApplyHeadStyle={(style) => setLastActionSummary(`두상 스타일: ${style}`)}
            onApplyVrmMood={(mood) =>
              setLastActionSummary(`VRM 무드: ${mood.activePresetMood ?? "기본"}`)
            }
          />
        ) : null}

        {activeTab === "cloner" ? (
          <StudioBg3dClonerPanel
            disabled={disabled}
            onApplyCloner={(res) =>
              setLastActionSummary(`클로너 생성: ${res.clonerType} (${res.totalInstances}개)`)
            }
          />
        ) : null}

        {activeTab === "deformers" ? (
          <StudioBg3dDeformersPanel
            onApplyDeformer={(cfg) =>
              setLastActionSummary(`디포머 적용: ${cfg.kind} (${cfg.strength})`)
            }
            onApplyCsgBooleanPlan={(plan) =>
              setLastActionSummary(`CSG 연산: ${plan.operation} (${plan.estimatedTriangles}삼각형)`)
            }
          />
        ) : null}

        {activeTab === "dynamic-components" ? (
          <StudioBg3dDynamicComponentsPanel
            onApplyComponentTransform={(state) =>
              setLastActionSummary(`다이나믹 컴포넌트: ${state.kind} (${Math.round(state.value * 100)}%)`)
            }
            onApplyBatchComponentTransforms={(states, context) =>
              setLastActionSummary(
                context.preset
                  ? `컷 연출 프리셋 적용: ${context.preset.label} (${states.length}개 요소)`
                  : `아키타입 동적 구성 요소 동기화: ${context.archetypeId} (${states.length}개 요소)`,
              )
            }
          />
        ) : null}

        {activeTab === "spatial-modeler" ? (
          <StudioBg3dSpatialModelerPanel
            organization={organization}
            roomDimensions={roomDimensions}
            disabled={disabled}
            onApplyStyle={(style) => {
              if (style.faceStyle === "hidden-line") {
                proSuiteRuntime?.onSetLineArtPreview?.(true);
              }
              setLastActionSummary(`공간 모델러 스타일: ${style.labelKo}`);
            }}
            onApplyShadowSolar={(az, alt, k) =>
              setLastActionSummary(`태양광 예제 계산: 방위 ${az.toFixed(1)}° / 고도 ${alt.toFixed(1)}° (${k}K)`)
            }
            onExecuteArray={(token, list) =>
              setLastActionSummary(`VCB 예제 계산 (${token}): ${list.length}개 위치`)
            }
            onRestoreSkpScenes={(shotCount, tagCount) =>
              setLastActionSummary(`SKP 예제 분석: 장면 ${shotCount}개 · 태그 ${tagCount}개`)
            }
            onExportCadFormat={(fmt, bytes) =>
              setLastActionSummary(`CAD 예제 생성 (${fmt.toUpperCase()}): ${bytes}B`)
            }
            onInsertScenePrimitives={onInsertScenePrimitives ? handleInsertScenePrimitives : undefined}
            arraySelection={arraySelection}
            skpSourceSelection={skpSourceSelection}
            onReadSkpSceneSource={onReadSkpSceneSource}
            onApplySkpSourceCamera={onApplySkpSourceCamera}
            primitiveEditSelection={primitiveEditSelection}
            onBeginPrimitiveEdit={onBeginPrimitiveEdit}
            onApplyPrimitiveEdit={onApplyPrimitiveEdit}
              sceneGlbExportUnavailableReason={sceneGlbExportUnavailableReason}
              onExportCurrentSceneGlb={onExportCurrentSceneGlb}
            onExecuteSelectionArray={onExecuteSelectionArray ? handleExecuteSelectionArray : undefined}
            onApplySceneCamera={proSuiteRuntime || onApplySceneCamera ? handleApplySceneCamera : undefined}
          />
        ) : null}

        {activeTab === "place-set-package" ? (
          <div className="p-3">
            <p role="note" className="mb-3 rounded-lg border border-line bg-panel p-3 text-sm leading-relaxed text-fg-2">
              {bt("장소 세트 예시 미리보기예요. 아래 버전과 사용처는 샘플이며 현재 원고의 장면·저장 상태가 아니에요. 정본 발행과 회차 이동은 연결되어 있지 않아요.", "This is a sample place-set preview. The versions and usages below are examples, not the current manuscript's scene or save status. Publishing and episode navigation are not connected.")}
            </p>
            <StudioBg3dPlaceSetImpactBadge notices={placeSetNotices} acknowledgedIds={acknowledgedNoticeIds} />
            <StudioBg3dPlaceSetPackagePanel
              placeSet={placeSet}
              notices={placeSetNotices}
              acknowledgedIds={acknowledgedNoticeIds}
              onAcknowledge={(noticeId) => {
                setAcknowledgedNoticeIds((prev) =>
                  acknowledgeStudioBg3dPlaceSetImpact(prev, noticeId),
                );
                setLastActionSummary(bt("예시 세트의 변경 영향을 확인했어요", "Reviewed the sample set's change impact"));
              }}
              onAcknowledgeAll={() => {
                setAcknowledgedNoticeIds(acknowledgeAllStudioBg3dPlaceSetImpacts(placeSetNotices));
                setLastActionSummary(bt("예시 세트의 변경 영향을 모두 확인했어요", "Reviewed all sample set change impacts"));
              }}
            />
          </div>
        ) : null}

        {activeTab === "spatial-webtoon" ? (
          <StudioBg3dSpatialWebtoonPanel
            disabled={disabled}
            onModeChange={(mode) => setLastActionSummary(`공간 웹툰 모드: ${mode.toUpperCase()}`)}
          />
        ) : null}

        {activeTab === "dcc-pipeline" ? (
          <StudioBg3dDccScenePipelinePanel
            disabled={disabled}
            onApplyRealisticPreset={(presetId) =>
              setLastActionSummary(`실사 프리셋: ${presetId}`)
            }
            onGenerateCityscape={(theme, buildingCount) =>
              setLastActionSummary(`절차적 도시: ${theme} (${buildingCount}동)`)
            }
            onApplyLensPreset={(preset, focalLengthMm) =>
              setLastActionSummary(`원근 렌즈: ${preset} (${focalLengthMm}mm)`)
            }
            onApplyGripPose={(grip, indexAngleDeg) =>
              setLastActionSummary(`소품 그립: ${grip} (${indexAngleDeg}°)`)
            }
          />
        ) : null}

        {activeTab === "vrm-hybrid-dcc" ? (
          <StudioBg3dVrmHybridDccPanel
            disabled={disabled}
            onSelectApplyPurpose={(purpose, passCount) =>
              setLastActionSummary(`캐릭터 적용: ${purpose} (${passCount}패스)`)
            }
            onSelectAttachmentPreset={(presetId) =>
              setLastActionSummary(`VRM 소켓 그립: ${presetId}`)
            }
            onPlanExternalIntake={(prompt, maxTriangles) =>
              setLastActionSummary(`외부 인테이크: ${prompt} (${maxTriangles}삼각형)`)
            }
          />
        ) : null}

        {activeTab === "virtual-space-collab" ? (
          <StudioVirtualSpaceCollaborationHub />
        ) : null}
      </div>

      <details className="mt-3 rounded-xl border border-line bg-card">
        <summary className="min-h-11 cursor-pointer px-3.5 py-2.5 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
          {bt("하이브리드 DCC · VRM 스프링본·스킨·의상 커널 진단", "Hybrid DCC & VRM spring-bone/skin/wardrobe diagnostics")}
        </summary>
        <div className="space-y-2 border-t border-line p-3">
          <button
            type="button"
            disabled={diagRunning}
            onClick={() => void runHybridDccVrmDiagnostics()}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent hover:text-accent disabled:opacity-50"
          >
            {diagRunning ? bt("커널 진단 실행 중…", "Running diagnostics…") : bt("DCC · VRM 커널 상태 점검", "Run DCC & VRM kernel check")}
          </button>
          {diagReport ? (
            <p role="status" className="rounded-lg border border-line bg-panel px-3 py-2 text-xs tabular-nums text-fg-2">
              {diagReport}
            </p>
          ) : null}
        </div>
      </details>
    </section>
  );
}

export default StudioBg3dAdvancedWorkbenchHub;
