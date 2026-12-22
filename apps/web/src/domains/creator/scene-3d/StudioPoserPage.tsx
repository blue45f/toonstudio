/**
 * `/studio/poser` — 포즈 스튜디오 풀뷰포트 진입점.
 *
 * 실제 포저(`StudioMannequinPoserPanel`, 매직 포저 탭 포함) 및 체형·의상 정밀 워크벤치
 * (`StudioAsset3dInspectorWorkbench`, 25축 웹툰 세계관 셰이퍼·리깅·모션 IK·비교기)를
 * 풀뷰포트(`w-full`)로 직접 마운트한다.
 *
 * - 닫기 → `/studio`로 복귀.
 * - 기본 캡처 액션(`2D 컷 레이어 삽입`) → 세션 삽입 대기열에 포즈 레이어를 기록하고 원고 컷으로 연계한다.
 * - 보조 캡처 모드(`PNG 저장`) → 다운로드 폴더로 PNG를 내려받는다.
 * - `?starter=` 쿼리(예: `action-pose-rig`)는 데생 인형·웹툰 포즈 프리셋에서 찾아
 *   패널이 열릴 때 자동으로 적용한다. 알 수 없는 id는 무시하고 빈 포저를 연다.
 */

import { ArrowLeft, Download, Layers, SlidersHorizontal } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { recordCharacterLabTelemetry } from "../character-platform/sculpt-workspace/character-lab-cross-labs-telemetry";
import { StudioPageIntro } from "../page-intro/StudioPageIntro";
import { Studio3dModeSwitcher } from "../studio-shell/StudioSpecialistSuiteBar";
import { LensFovConeSvg } from "../components/StudioShotAngleVisualGuide";

import {
  StudioMannequinPoserPanel,
  type Studio3dQuickPoseHandle,
  type StudioMannequinCaptureResult, type StudioMannequinApplyBody,
} from "./StudioMannequinPoserPanel";
import { STUDIO_MANNEQUIN_BODY_PRESETS, type StudioMannequinBodyPresetId } from "./studio-mannequin-model";
import {
  HAND_GRIP_QUICK_PRESETS,
  QUICK_CAMERA_LENS_PRESETS,
  type HandGripQuickPresetId,
  type QuickCameraLensPresetId,
  type QuickExpressionPresetId,
} from "./studio-3d-tactile-pose-controls";
import { Studio3dPoseQuickGizmoBar, type Studio3dPoseQuickGizmoBarProps } from "./Studio3dPoseQuickGizmoBar";
import { MultiActorPhysicsCompositorPanel } from "./MultiActorPhysicsCompositorPanel";
import type { LightingMoodId } from "./multi-actor-stage-types";
import type { MultiHandGripPresetId } from "../bg3d/studio-head-guide-and-hand-sync";
import { StudioPoserBootNotice } from "./StudioPoserBootNotice";
import { PoserLightingVisualStrip } from "./PoserLightingVisualStrip";
import { StudioPoserStoryboardStagingBar } from "./StudioPoserStoryboardStagingBar";
import type { StudioAsset3dMannequinPosePresetId } from "./studio-asset3d-character-lab-diorama-catalog";

import { StudioAsset3dInspectorWorkbench } from "./StudioAsset3dInspectorWorkbench";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { LEGACY_POSER_CUT_KEY, readLegacyPoserCut, stagePoserCut } from "../studio-cuttoon-editor/studio-poser-cut-handoff";
import { readActiveProjectContext, writeActiveProjectContext } from "../studio-shell/active-project-context";
import { useStudioPoserCutDestination } from "./useStudioPoserCutDestination";
import { useI18n } from "@/shared/lib/i18n";
import { toast } from "@/shared/lib/toast-store";
import { parseReturnContext } from "@/shared/navigation/return-context";
import {
  STAGE_CAMERA_LENS_SPECS,
  STAGE_CAMERA_SHOT_SPECS,
} from "../bg3d/studio-bg3d-camera-matrix";

const LazyEmotionStagingBridge = lazy(async () => {
  const [panelMod, posesMod] = await Promise.all([
    import("./StudioEmotionStagingSuggestionPanel"),
    import("./studio-3d-advanced-poses-library"),
  ]);
  const normalizeCategory = (category: string): "action" | "daily" | "dramatic" | "emotion" =>
    category === "action" || category === "daily" || category === "dramatic" || category === "emotion"
      ? category
      : "dramatic";
  const catalog = posesMod.ADVANCED_WEBTOON_POSES.map((preset) => ({
    id: preset.id,
    name: preset.name,
    category: normalizeCategory(preset.category),
    gender: preset.gender,
    figures: preset.figures,
    tags: preset.tags,
    description: preset.description,
  }));
  return {
    default: function EmotionStagingBridge(props: {
      readonly onApplyExpression: (expressionId: string) => void;
      readonly onApplyPose: (poseId: string) => void;
    }) {
      return (
        <panelMod.StudioEmotionStagingSuggestionPanel
          catalog={catalog}
          onApplyExpression={props.onApplyExpression}
          onApplyPose={props.onApplyPose}
        />
      );
    },
  };
});

const CAMERA_LENSES = [
  { id: "manga-18mm-foreshorten", lensMm: 18, shortKo: "18mm", shortEn: "18mm", ko: "만화 18mm 과장 투시", en: "Manga 18mm foreshortening", fovDeg: 64 },
  { id: "standard-35mm-dialogue", lensMm: 35, shortKo: "35mm", shortEn: "35mm", ko: "표준 35mm 대화 샷", en: "Standard 35mm dialogue shot", fovDeg: 42 },
  { id: "tele-85mm-portrait", lensMm: 85, shortKo: "85mm", shortEn: "85mm", ko: "망원 85mm 인물 압축", en: "Telephoto 85mm portrait", fovDeg: 22 },
] as const;

const JOINT_SOLVERS = [
  { id: "com-gravity-balance", shortKo: "무게중심", shortEn: "Balance", ko: "무게중심 자동 균형", en: "Center-of-mass gravity balance" },
  { id: "clavicle-auto-twist", shortKo: "쇄골 연동", shortEn: "Clavicle", ko: "쇄골·어깨 자동 연동 회전", en: "Clavicle auto-twist balance" },
  { id: "hand-grip-preset", shortKo: "손 파지", shortEn: "Hand grip", ko: "손가락 파지 프리셋", en: "Hand grip preset" },
] as const;

const SHOT_FRAMING_CROPS: Readonly<Record<string, { readonly y: number; readonly h: number }>> = {
  "extreme-closeup": { y: 3, h: 9 },
  closeup: { y: 2, h: 13 },
  bust: { y: 2, h: 19 },
  waist: { y: 2, h: 25 },
  knee: { y: 2, h: 32 },
  full: { y: 2, h: 39 },
  long: { y: 1, h: 42 },
};

function ShotFramingMiniSilhouette({ shotId }: { readonly shotId: string }) {
  const crop = SHOT_FRAMING_CROPS[shotId] ?? SHOT_FRAMING_CROPS.bust!;
  return (
    <svg
      viewBox="0 0 32 44"
      width="24"
      height="32"
      aria-hidden="true"
      data-testid="poser-shot-framing-silhouette"
      data-shot-id={shotId}
      className="h-8 w-6 shrink-0 rounded-md border border-line bg-canvas p-0.5"
    >
      <circle cx="16" cy="8.5" r="3.4" fill="var(--color-fg-3)" />
      <path d="M11.5 14.5 C11.5 13, 20.5 13, 20.5 14.5 L21.5 26 L19.2 26 L18.6 39.5 L16.6 39.5 L16 29.5 L15.4 39.5 L13.4 39.5 L12.8 26 L10.5 26 Z" fill="var(--color-fg-3)" fillOpacity="0.65" />
      <rect x="3" y={crop.y} width="26" height={crop.h} rx="2" fill="var(--spectrum-pigment-3d-soft)" stroke="var(--spectrum-pigment-3d)" strokeWidth="1.6" />
    </svg>
  );
}

export function StudioPoserPage(): ReactElement {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { data: session, ready: authReady } = useSession();
  const owner = session?.user.id ?? null;
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = useCallback((ko: string, en: string) => (isKo ? ko : en), [isKo]);
  const [cameraLens, setCameraLens] = useState<(typeof CAMERA_LENSES)[number]["id"]>("manga-18mm-foreshorten");
  const [selectedShotId, setSelectedShotId] = useState<string>("bust");
  const [jointSolver, setJointSolver] = useState<(typeof JOINT_SOLVERS)[number]["id"]>("com-gravity-balance");
  const [captureMode, setCaptureMode] = useState<"canvas" | "download">("canvas");
  const [cameraRequest, setCameraRequest] = useState<{ readonly fovDeg: number; readonly nonce: number }>({
    fovDeg: CAMERA_LENSES[0].fovDeg,
    nonce: 0,
  });
  const [solverRequest, setSolverRequest] = useState<{
    readonly solverId: (typeof JOINT_SOLVERS)[number]["id"];
    readonly nonce: number;
  }>({
    solverId: JOINT_SOLVERS[0].id,
    nonce: 0,
  });
  const activeLens = CAMERA_LENSES.find((item) => item.id === cameraLens) ?? CAMERA_LENSES[0];
  const activeSolver = JOINT_SOLVERS.find((item) => item.id === jointSolver) ?? JOINT_SOLVERS[0];
  const starterPresetId = searchParams.get("starter")?.trim() || undefined;
  const [activePosePresetId, setActivePosePresetId] = useState<string | null>(
    starterPresetId ?? null,
  );
  const [workbenchOpen, setWorkbenchOpen] = useState<boolean>(false);
  const [perspectiveBarOpen, setPerspectiveBarOpen] = useState<boolean>(false);
  const [emotionStagingOpen, setEmotionStagingOpen] = useState<boolean>(false);
  const [activeExpression, setActiveExpression] = useState<QuickExpressionPresetId>("calm");
  const [activeBodyPreset, setActiveBodyPreset] = useState<StudioMannequinBodyPresetId>("neutral");
  const [lightingMoodRequest, setLightingMoodRequest] = useState<{ readonly moodId: LightingMoodId; readonly nonce: number }>({ moodId: "morning-sun", nonce: 0 });
  const [handGripRequest, setHandGripRequest] = useState<{ readonly gripId: MultiHandGripPresetId; readonly syncAllActors: boolean; readonly nonce: number }>({ gripId: "open-hand", syncAllActors: false, nonce: 0 });
  const applyBodyRef = useRef<StudioMannequinApplyBody>(null);
  const quickActionRef = useRef<Studio3dQuickPoseHandle | null>(null);
  const panelWrapRef = useRef<HTMLDivElement | null>(null);
  const [panelNonce, setPanelNonce] = useState(0);

  useEffect(() => {
    recordCharacterLabTelemetry({
      source: "poser-studio",
      cameraLensMm: activeLens.lensMm,
      posePresetId: activePosePresetId,
    });
  }, [activeLens.lensMm, activePosePresetId]);
  // 부팅이 10초 넘게 멈추면 패널을 다시 마운트해 엔진 초기화를 처음부터 돌린다.
  const handleRetryBoot = useCallback(() => {
    setPanelNonce((prev) => prev + 1);
  }, []);

  const urlProjectId = searchParams.get("project")?.trim() || searchParams.get("projectId")?.trim() || null;
  const activeProjectId = urlProjectId
    ?? (typeof window === "undefined" ? null : readActiveProjectContext(window.sessionStorage));
  const returnContext = parseReturnContext(searchParams);
  useEffect(() => {
    if (urlProjectId && typeof window !== "undefined") {
      writeActiveProjectContext(window.sessionStorage, urlProjectId);
    }
  }, [urlProjectId]);

  const destination = useStudioPoserCutDestination(searchParams, isKo);
  const preparedHref = useRef<string | null>(null);
  const [legacy, setLegacy] = useState(() => {
    try { return readLegacyPoserCut(window.sessionStorage); } catch { return null; }
  });
  const prepareCut = useCallback((raster: StudioMannequinCaptureResult) => {
    if (!destination.href) throw new Error(isKo ? "삽입할 원고를 선택해 주세요." : "Select a destination manuscript.");
    if (!authReady || getAuthUserId() !== owner) {
      throw new Error(isKo ? "계정을 확인한 뒤 포즈를 다시 캡처해 주세요." : "Check your account, then retake the pose.");
    }
    try {
      return stagePoserCut(destination.href, owner, raster);
    } catch (cause) {
      throw new Error(isKo ? "포즈 컷을 보관하지 못했어요. 저장 공간을 확보한 뒤 다시 시도하거나 PNG로 저장해 주세요."
        : "Could not store the pose. Free up storage and retry, or save it as a PNG.", { cause });
    }
  }, [authReady, destination.href, isKo, owner]);
  const handleClose = useCallback(() => {
    navigate(preparedHref.current ?? returnContext?.returnTo ?? "/studio", { replace: true });
  }, [navigate, returnContext?.returnTo]);

  const handleInsert = useCallback(
    (result: StudioMannequinCaptureResult): boolean => {
      if (captureMode === "download") {
        const anchor = document.createElement("a");
        anchor.href = result.pngDataUrl;
        anchor.download = `toonstudio-pose-${Date.now()}.png`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        toast(pickLang("포즈 PNG를 저장했어요 · 다운로드 폴더", "Saved pose PNG · Downloads folder"), { tone: "success", durationMs: 4_000 });
        return true;
      }
      preparedHref.current = prepareCut(result);
      return true;
    },
    [captureMode, pickLang, prepareCut],
  );

  function renderPageQuickGizmoBar(controls: Studio3dPoseQuickGizmoBarProps) {
    function applyHandGrip(id: HandGripQuickPresetId) {
      controls.onApplyHandGrip(id);
      const gripId = HAND_GRIP_QUICK_PRESETS.find(grip => grip.id === id)?.multiHandPresetId ?? "open-hand";
      setHandGripRequest(prev => ({ gripId, syncAllActors: controls.multiHandSync, nonce: prev.nonce + 1 }));
    }

    function applyLens(id: QuickCameraLensPresetId) {
      controls.onApplyCameraLens(id);
      const lens = QUICK_CAMERA_LENS_PRESETS.find(item => item.id === id);
      if (!lens) return;
      setCameraLens(lens.sceneLensId);
      setCameraRequest(prev => ({ fovDeg: lens.fovDeg, nonce: prev.nonce + 1 }));
    }

    return (
      <Studio3dPoseQuickGizmoBar
        {...controls}
        onApplyHandGrip={applyHandGrip}
        onApplyCameraLens={applyLens}
        activeExpression={activeExpression}
        onApplyExpression={setActiveExpression}
        activeBodyPreset={activeBodyPreset}
        onApplyBodyPreset={presetId => {
          setActiveBodyPreset(presetId);
          void applyBodyRef.current?.(STUDIO_MANNEQUIN_BODY_PRESETS[presetId].params);
        }}
        onApplyAiRecommendation={rec => {
          setActiveExpression(rec.expressionId);
          applyLens(rec.cameraLensId);
          setLightingMoodRequest(prev => ({ moodId: rec.lightingMoodId, nonce: prev.nonce + 1 }));
          void applyBodyRef.current?.({}, rec.posePresetId);
          applyHandGrip(rec.handGripId);
          quickActionRef.current?.applyLightingTimeOfDay(rec.mannequinTimeOfDay);
        }}
      />
    );
  }

  return (
    <div className="flex min-h-dvh w-full flex-col bg-canvas text-fg">
      {/* 독립 페이지라 문서 제목(h1)이 필요하다 — 패널 제목은 섹션용 h2라 별도로 둔다. */}
      <h1 className="sr-only">{pickLang("포즈 스튜디오", "Pose Studio")}</h1>
      <Studio3dModeSwitcher activeMode="poser-studio" projectId={activeProjectId} />
      <div className="flex w-full flex-1 flex-col gap-1.5 px-2.5 py-2 sm:px-3">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="studio-poser-page-return-studio"
              aria-label={pickLang("2D 원고 스튜디오로 복귀", "Return to 2D Studio")}
              title={pickLang("2D 원고 스튜디오로 복귀", "Return to 2D Studio")}
              onClick={handleClose}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent [word-break:keep-all]"
            >
              <ArrowLeft size={14} aria-hidden />
              <span>{pickLang("원고로", "2D")}</span>
            </button>
            <button
              type="button"
              data-testid="studio-poser-open-unified-stage"
              aria-label={pickLang("배경과 함께 통합 3D 스테이지 열기", "Open in Unified 3D Stage")}
              title={pickLang("배경과 함께 통합 3D 스테이지 열기", "Open in Unified 3D Stage")}
              onClick={() => navigate(
                activeProjectId
                  ? `/studio/3d/stage?stage=pose&project=${encodeURIComponent(activeProjectId)}`
                  : "/studio/3d/stage?stage=pose",
              )}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft px-2.5 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-on-accent [word-break:keep-all]"
            >
              <span>{pickLang("통합 3D", "3D Stage")}</span>
            </button>
            <StudioPageIntro motif="pose" />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {captureMode === "canvas" && destination.selector}
            {captureMode === "canvas" && legacy && <button type="button" title={pickLang("이전 포즈 컷 복구", "Recover previous pose")} aria-label={pickLang("이전 포즈 컷 복구", "Recover previous pose")} className="min-h-11 rounded-md border border-line px-2.5 text-xs [word-break:keep-all]" onClick={() => {
              try {
                const href = prepareCut(legacy);
                window.sessionStorage.removeItem(LEGACY_POSER_CUT_KEY);
                setLegacy(null);
                void navigate(href, { replace: true });
              } catch (cause) { toast(cause instanceof Error ? cause.message : pickLang("포즈 복구 실패", "Pose recovery failed"), { tone: "error" }); }
            }}>{pickLang("포즈 복구", "Recover")}</button>}
            <div
              role="group"
              aria-label={pickLang("포즈 캡처 출력 방식", "Pose capture output mode")}
              className="inline-flex items-center rounded-lg border border-line bg-panel p-0.5"
            >
              <button
                type="button"
                data-testid="studio-poser-capture-mode-canvas"
                aria-label={pickLang("2D 컷 레이어 삽입", "Insert as 2D cut layer")}
                title={pickLang("2D 컷 레이어 삽입", "Insert as 2D cut layer")}
                aria-pressed={captureMode === "canvas"}
                onClick={() => setCaptureMode("canvas")}
                className={
                  captureMode === "canvas"
                    ? "inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-semibold text-on-accent transition-colors [word-break:keep-all]"
                    : "inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-fg-2 transition-colors hover:text-fg [word-break:keep-all]"
                }
              >
                <Layers size={14} aria-hidden />
                <span>{pickLang("컷 삽입", "Cut")}</span>
              </button>
              <button
                type="button"
                data-testid="studio-poser-capture-mode-download"
                aria-label={pickLang("PNG 저장", "Save PNG")}
                title={pickLang("PNG 저장", "Save PNG")}
                aria-pressed={captureMode === "download"}
                onClick={() => setCaptureMode("download")}
                className={
                  captureMode === "download"
                    ? "inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-semibold text-on-accent transition-colors [word-break:keep-all]"
                    : "inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-fg-2 transition-colors hover:text-fg [word-break:keep-all]"
                }
              >
                <Download size={14} aria-hidden />
                <span>PNG</span>
              </button>
            </div>
            <button
              type="button"
              data-testid="studio-poser-varco3d-workbench-toggle"
              aria-expanded={workbenchOpen}
              title={workbenchOpen
                ? pickLang("체형·의상 정밀 워크벤치 닫기 (소재 140종 · 리깅 66종)", "Close body & outfit workbench (140 assets · 66 rigged)")
                : pickLang("체형·의상 정밀 워크벤치 열기 (소재 140종 · 리깅 66종)", "Open body & outfit workbench (140 assets · 66 rigged)")}
              onClick={() => setWorkbenchOpen((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent [word-break:keep-all]"
            >
              <span aria-hidden="true">{pickLang("체형·의상", "Body")}</span>
              <span className="sr-only">
                {workbenchOpen
                  ? pickLang("체형·의상 정밀 워크벤치 닫기 · 소재 140종 · 리깅 66종", "Close body & outfit workbench · 140 assets · 66 rigged")
                  : pickLang("체형·의상 정밀 워크벤치 · 소재 140종 · 리깅 66종", "Body & outfit workbench · 140 assets · 66 rigged")}
              </span>
              <span aria-hidden="true" className="hidden rounded-md bg-accent-soft px-1.5 py-0.5 text-xs font-medium leading-none tabular-nums text-accent lg:inline">
                140·66
              </span>
            </button>
            <button
              type="button"
              aria-expanded={perspectiveBarOpen}
              aria-controls="studio-poser-perspective-controls"
              aria-label={pickLang("투시·관절 설정", "Lens & balance")}
              title={pickLang("투시·관절 설정", "Lens & balance")}
              onClick={() => setPerspectiveBarOpen((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent hover:text-fg [word-break:keep-all] lg:hidden"
            >
              <SlidersHorizontal size={14} aria-hidden />
              <span>{pickLang("투시", "Lens")}</span>
            </button>
          </div>
        </header>

        {workbenchOpen ? (
          <aside
            aria-label={pickLang("체형·의상 정밀 워크벤치 및 웹툰 인물 외형 도구", "Body and outfit workbench with character appearance controls")}
            data-testid="studio-poser-varco3d-workbench-dock"
            className="w-full"
          >
            <StudioAsset3dInspectorWorkbench
              onApplyMannequinBodySliders={async (sliders, options) => {
                const saved = await applyBodyRef.current?.({
                  heightCm: sliders.heightCm,
                  headCount: sliders.headCount,
                  build: sliders.build,
                  shoulderWidth: sliders.shoulderWidth,
                  pelvisWidth: sliders.hipWidth,
                }, options?.posePresetId);
                if (!saved) {
                  toast(pickLang("체형을 저장하지 못했어요. 포저의 저장 상태를 확인해 주세요.", "Could not save the body. Check the poser’s storage status."), { tone: "error" });
                  return;
                }
                if (options?.posePresetId) setActivePosePresetId(options.posePresetId);
                const detailSuffix = options?.archetypeLabelKo
                  ? ` · ${options.archetypeLabelKo}${options.motionLabelKo ? ` (${options.motionLabelKo})` : ""}`
                  : "";
                toast(
                  `세계관 체형 비율 적용됨 (${sliders.headCount.toFixed(1)}등신 · ${Math.round(sliders.heightCm)}cm)${detailSuffix}`,
                  { tone: "success", durationMs: 3_000 },
                );
              }}
            />
          </aside>
        ) : null}

        <div className="relative flex min-h-0 flex-1 flex-col gap-2">
          <div ref={panelWrapRef} className="relative flex min-h-0 shrink-0 flex-col overflow-hidden">
            <StudioMannequinPoserPanel
              key={`panel-${panelNonce}`}
              open
              presentation="page"
              onClose={handleClose}
              onInsert={handleInsert}
              initialPosePresetId={starterPresetId}
              applyBodyRef={applyBodyRef}
              quickActionRef={quickActionRef}
              renderPageQuickGizmoBar={renderPageQuickGizmoBar}
              isKo={isKo}
              captureTarget={captureMode}
              externalCameraRequest={cameraRequest}
              externalSolverRequest={solverRequest}
            />
            <StudioPoserBootNotice
              key={`boot-${panelNonce}`}
              panelRef={panelWrapRef}
              onRetry={handleRetryBoot}
              onReturnToStudio={handleClose}
            />
          </div>

          <section
            id="studio-poser-perspective-controls"
            data-testid="studio-poser-rea-foreshortening-bar"
            aria-label={pickLang("3D 포저 만화 투시 및 관절 균형 설정", "3D Poser manga foreshortening and joint balance")}
            className={`${perspectiveBarOpen ? "flex" : "hidden lg:flex"} shrink-0 mx-auto w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-[var(--atelier-radius-outer,14px)] border border-line-strong bg-panel/95 px-3 py-1.5 shadow-[var(--atelier-elevation-dock)]`}
          >
            <div className="flex items-center gap-1" role="group" aria-label={pickLang("카메라 렌즈", "Camera lens")}>
              {CAMERA_LENSES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`poser-rea-lens-${item.id}`}
                  aria-label={pickLang(item.ko, item.en)}
                  aria-pressed={cameraLens === item.id}
                  title={pickLang(item.ko, item.en)}
                  onClick={() => {
                    setCameraLens(item.id);
                    setCameraRequest((prev) => ({ fovDeg: item.fovDeg, nonce: prev.nonce + 1 }));
                  }}
                  className={
                    cameraLens === item.id
                      ? "inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold tabular-nums text-accent transition-colors [word-break:keep-all]"
                      : "inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium tabular-nums text-fg-2 transition-colors hover:border-line-strong hover:text-fg [word-break:keep-all]"
                  }
                >
                  <LensFovConeSvg focalMm={item.lensMm} className="h-5 w-7 shrink-0" />
                  <span>{pickLang(item.shortKo, item.shortEn)}</span>
                </button>
              ))}
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card pl-1.5 pr-0.5">
                <ShotFramingMiniSilhouette shotId={selectedShotId} />
                <select
                  aria-label={pickLang("샷 프레이밍 빠른 선택", "Quick shot framing")}
                  data-testid="poser-shot-matrix-select"
                  value={selectedShotId}
                  onChange={(e) => {
                    const nextShotId = e.currentTarget.value;
                    setSelectedShotId(nextShotId);
                    const shot = STAGE_CAMERA_SHOT_SPECS.find((s) => s.id === nextShotId);
                    const lens = STAGE_CAMERA_LENS_SPECS.find((l) => l.fovDeg <= (shot?.distanceMultiplier ?? 1) * 45) ?? STAGE_CAMERA_LENS_SPECS[1];
                    if (shot) {
                      const nextFov = Math.round(Math.max(18, Math.min(72, 42 * Math.sqrt(shot.distanceMultiplier))));
                      setCameraRequest((prev) => ({ fovDeg: lens ? Math.round((nextFov + lens.fovDeg) * 0.5) : nextFov, nonce: prev.nonce + 1 }));
                    }
                  }}
                  className="min-h-11 rounded-md bg-transparent px-1.5 text-xs font-medium text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {STAGE_CAMERA_SHOT_SPECS.map((shot) => (
                    <option key={shot.id} value={shot.id}>
                      {pickLang(shot.labelKo, shot.labelEn)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <span className="hidden h-5 w-px bg-line sm:inline-block" aria-hidden />
            <div className="flex items-center gap-1" role="group" aria-label={pickLang("관절 보정", "Joint balance")}>
              {JOINT_SOLVERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`poser-rea-solver-${item.id}`}
                  aria-label={pickLang(item.ko, item.en)}
                  aria-pressed={jointSolver === item.id}
                  title={pickLang(
                    item.id === "com-gravity-balance"
                      ? "두 발이 땅에 닿고 넘어지지 않게 중심을 맞춰요"
                      : item.id === "clavicle-auto-twist"
                        ? "팔을 들 때 쇄골·어깨가 함께 자연스럽게 움직여요"
                        : "물건을 쥐거나 펼 때 손가락을 한 번에 구부려요",
                    item.en,
                  )}
                  onClick={() => {
                    setJointSolver(item.id);
                    setSolverRequest((prev) => ({ solverId: item.id, nonce: prev.nonce + 1 }));
                  }}
                  className={
                    jointSolver === item.id
                      ? "min-h-11 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors [word-break:keep-all]"
                      : "min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg [word-break:keep-all]"
                  }
                >
                  {pickLang(item.shortKo, item.shortEn)}
                </button>
              ))}
            </div>
            <p
              data-testid="studio-poser-rea-status"
              aria-live="polite"
              className="sr-only"
            >
              {pickLang(
                `카메라: ${activeLens.ko} · 관절 보정: ${activeSolver.ko}`,
                `Camera: ${activeLens.en} · Balance: ${activeSolver.en}`,
              )}
            </p>
          </section>

          <StudioPoserStoryboardStagingBar
            isKo={isKo}
            currentCameraLensId={cameraLens}
            currentCameraFovDeg={activeLens.fovDeg}
            currentSolverId={jointSolver}
            currentPosePresetId={
              activePosePresetId as StudioAsset3dMannequinPosePresetId | undefined
            }
            onApplyStaging={async (plan) => {
              setCameraLens(plan.cameraLensId);
              setCameraRequest((prev) => ({ fovDeg: plan.cameraFovDeg, nonce: prev.nonce + 1 }));
              setJointSolver(plan.solverId);
              setSolverRequest((prev) => ({ solverId: plan.solverId, nonce: prev.nonce + 1 }));
              const saved = (await applyBodyRef.current?.(plan.bodyPatch, plan.posePresetId)) ?? true;
              if (saved) {
                setActivePosePresetId(plan.posePresetId);
                recordCharacterLabTelemetry({
                  source: "poser-studio",
                  cameraLensMm: plan.cameraLensMm,
                  posePresetId: plan.posePresetId,
                });
              }
              return saved;
            }}
            onRestoreSnapshot={async (snapshot) => {
              setCameraLens(snapshot.cameraLensId);
              setCameraRequest((prev) => ({ fovDeg: snapshot.cameraFovDeg, nonce: prev.nonce + 1 }));
              setJointSolver(snapshot.solverId);
              setSolverRequest((prev) => ({ solverId: snapshot.solverId, nonce: prev.nonce + 1 }));
              const restored = (await applyBodyRef.current?.(snapshot.bodyPatch, snapshot.posePresetId)) ?? true;
              if (restored) {
                setActivePosePresetId(snapshot.posePresetId ?? null);
              }
              return restored;
            }}
          />

          <MultiActorPhysicsCompositorPanel
            isKo={isKo}
            externalLightingMoodRequest={lightingMoodRequest}
            externalHandGripRequest={handGripRequest}
            onApplyPrimaryProportion={(payload) => {
              void applyBodyRef.current?.({
                headCount: payload.headCount,
                heightCm: payload.heightCm,
                shoulderWidth: payload.shoulderWidth,
              });
            }}
          />

          <PoserLightingVisualStrip
            activeLensMm={activeLens.lensMm}
            activeSolverLabel={pickLang(activeSolver.shortKo, activeSolver.shortEn)}
            lightingMoodId={lightingMoodRequest.moodId}
            onSelectLightingMood={(moodId) =>
              setLightingMoodRequest((prev) => ({ moodId, nonce: prev.nonce + 1 }))}
          />

          <details
            onToggle={(event) => setEmotionStagingOpen(event.currentTarget.open)}
            className="rounded-xl border border-line bg-card"
          >
            <summary className="min-h-11 cursor-pointer px-3.5 py-2.5 text-xs font-semibold text-fg-2 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [word-break:keep-all]">
              {pickLang("대사 감정 기반 표정·포즈 추천", "Dialogue emotion expression & pose suggestions")}
            </summary>
            {emotionStagingOpen ? (
              <div className="border-t border-line p-3">
                <Suspense fallback={<p className="text-xs text-fg-3">{pickLang("표정·포즈 추천 도구를 준비하고 있어요.", "Preparing staging suggestions.")}</p>}>
                  <LazyEmotionStagingBridge
                    onApplyExpression={(expressionId) => {
                      const quickExpression: QuickExpressionPresetId =
                        /angry|grudge|scream|determined/iu.test(expressionId) ? "angry"
                        : /sad|tears|pout/iu.test(expressionId) ? "sad"
                        : /surpris|awe|confus/iu.test(expressionId) ? "surprise"
                        : /joy|grin|excite|love|shy|innocent/iu.test(expressionId) ? "smile"
                        : "calm";
                      setActiveExpression(quickExpression);
                      toast(
                        pickLang(
                          `표정 연출 적용됨(${expressionId} → ${quickExpression}) — 정밀 페이셜 블렌드셰이프는 캐릭터 작업실(/studio/character)에서 확장할 수 있어요.`,
                          `Expression staging applied (${expressionId} → ${quickExpression}) — refine facial blendshapes in Character Studio (/studio/character).`,
                        ),
                        { tone: "success", durationMs: 3_000 },
                      );
                    }}
                    onApplyPose={async (poseId) => {
                      const applied = await applyBodyRef.current?.({}, poseId);
                      if (!applied) {
                        toast(
                          pickLang(
                            "추천 포즈를 마네킹에 적용하지 못했어요. 포저 준비 상태를 확인해 주세요.",
                            "Could not apply the suggested pose to the mannequin. Check poser readiness.",
                          ),
                          { tone: "error", durationMs: 3_000 },
                        );
                        return;
                      }
                      setActivePosePresetId(poseId);
                      toast(pickLang(`추천 포즈를 적용했어요: ${poseId}`, `Applied suggested pose: ${poseId}`), {
                        tone: "success",
                        durationMs: 2_500,
                      });
                    }}
                  />
                </Suspense>
              </div>
            ) : null}
          </details>
        </div>
      </div>
    </div>
  );
}
