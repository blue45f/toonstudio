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

import { Aperture, ArrowLeft, Bookmark, Box, Camera, Clapperboard, Download, Eye, EyeOff, Layers, MessageCircle, Shapes, Shirt, Sun, Trash2, Users, X, Zap } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { recordCharacterLabTelemetry } from "../character-platform/sculpt-workspace/character-lab-cross-labs-telemetry";
import { Studio3dModeSwitcher } from "../studio-shell/StudioSpecialistSuiteBar";
import { LensFovConeSvg } from "../components/StudioShotAngleVisualGuide";

import {
  StudioMannequinPoserPanel,
  type Studio3dQuickPoseHandle,
  type StudioMannequinCaptureResult, type StudioMannequinApplyBody,
} from "./StudioMannequinPoserPanel";
import { STUDIO_MANNEQUIN_BODY_PRESETS, type StudioMannequinBodyPresetId } from "./studio-mannequin-model";
import { applyRecommendedHandGrip } from "./studio-mannequin-quick-pose-edit";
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
import { WorkbenchSheet } from "../studio-shell/WorkbenchSheet";
import type { StudioPoserPageTool } from "./StudioPoserToolRow";
import { StudioPoserBootNotice } from "./StudioPoserBootNotice";
import { PoserLightingVisualStrip } from "./PoserLightingVisualStrip";
import { PoserPhotoPresetGallery } from "./PoserPhotoPresetGallery";
import {
  DEFAULT_POSER_FINE_TUNE_VALUES,
  resolveCameraLensFromFov,
  resolveLightingFromCoordinates,
  resolveQuickCameraLensFromAngle,
  resolveTimeOfDayFromLightingMood,
  type PoserFineTuneValues,
  type PoserPhotoPreset,
  type PoserPhotoPresetId,
} from "./poser-photo-presets";
import type { StudioMannequinCameraReading, StudioMannequinCameraRequest } from "./studio-mannequin-poser-panel-contract";
import { StudioPoserStoryboardStagingBar } from "./StudioPoserStoryboardStagingBar";

import { StudioAsset3dInspectorWorkbench } from "./StudioAsset3dInspectorWorkbench";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { LEGACY_POSER_CUT_KEY, readLegacyPoserCut, stagePoserCut } from "../studio-cuttoon-editor/studio-poser-cut-handoff";
import { readActiveProjectContext, writeActiveProjectContext } from "../studio-shell/active-project-context";
import { useStudioPoserCutDestination } from "./useStudioPoserCutDestination";
import { useMannequinStageTransfer } from "./useMannequinStageTransfer";
import { useI18n } from "@/shared/lib/i18n";
import { toast } from "@/shared/lib/toast-store";
import { parseReturnContext } from "@/shared/navigation/return-context";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ADVANCED_WEBTOON_POSES } from "./studio-3d-advanced-poses-library";
import {
  STAGE_CAMERA_LENS_SPECS,
  STAGE_CAMERA_SHOT_SPECS,
} from "../bg3d/studio-bg3d-camera-matrix";

import { REF_POSE_LIMITATION_NOTICE_KO, REF_POSE_QUERY, consumeRefPoseOverlay, deleteUserPosePreset, listUserPosePresets, saveUserPosePreset, type RefPoseOverlayPayload, type UserPosePresetRecord } from "../reverse-kit/user-pose-preset-store";

const LazySceneToolsPanel = lazyRetry(
  () => import("./decal-lens-pose/StudioScene3dExpansionPanel").then((module) => ({ default: module.StudioScene3dExpansionPanel })),
  "StudioScene3dExpansionPanel",
);

const LazyEmotionStagingBridge = lazyRetry(async () => {
  const panelMod = await import("./StudioEmotionStagingSuggestionPanel");
  const normalizeCategory = (category: string): "action" | "daily" | "dramatic" | "emotion" =>
    category === "action" || category === "daily" || category === "dramatic" || category === "emotion"
      ? category
      : "dramatic";
  const catalog = ADVANCED_WEBTOON_POSES.map((preset) => ({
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
}, "StudioEmotionStagingSuggestionPanel");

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
  const [cameraRequest, setCameraRequest] = useState<StudioMannequinCameraRequest>({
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
  const [activePhotoPresetId, setActivePhotoPresetId] = useState<PoserPhotoPresetId | null>(null);
  const [fineTune, setFineTune] = useState<PoserFineTuneValues>(DEFAULT_POSER_FINE_TUNE_VALUES);
  const [sheet, setSheet] = useState<"target" | "body" | "scene-tools" | "user-presets" | null>(null);
  const [refPoseOverlay, setRefPoseOverlay] = useState<RefPoseOverlayPayload | null>(null);
  const [refPoseVisible, setRefPoseVisible] = useState(true);
  const [refPoseOpacity, setRefPoseOpacity] = useState(0.35);
  const consumedRefPoseRef = useRef<string | null>(null);
  const [userPresets, setUserPresets] = useState<readonly UserPosePresetRecord[]>([]);
  const [presetNameInput, setPresetNameInput] = useState("");
  const refPoseParam = searchParams.get(REF_POSE_QUERY)?.trim() || null;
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
  useEffect(() => {
    if (!refPoseParam || consumedRefPoseRef.current === refPoseParam || typeof window === "undefined") return;
    consumedRefPoseRef.current = refPoseParam;
    const payload = consumeRefPoseOverlay(window.sessionStorage, refPoseParam);
    if (payload) { setRefPoseOverlay(payload); setRefPoseVisible(true); }
  }, [refPoseParam]);
  const loadUserPresets = async () => { try { setUserPresets(await listUserPosePresets()); } catch { setUserPresets([]); } };
  const handleSaveUserPreset = async () => {
    try {
      const saved = await saveUserPosePreset({ name: presetNameInput.trim() || pickLang(`내 포즈 ${userPresets.length + 1}`, `My pose ${userPresets.length + 1}`), cameraLensId: cameraLens, cameraFovDeg: activeLens.fovDeg, shotId: selectedShotId, jointSolverId: jointSolver, posePresetId: activePosePresetId, bodyPresetId: activeBodyPreset, expressionId: activeExpression, lightingMoodId: lightingMoodRequest.moodId, handGripId: handGripRequest.gripId, refOverlayHash: refPoseOverlay?.contentHash });
      setUserPresets((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]); setPresetNameInput("");
      toast(pickLang(`내 포즈 프리셋 "${saved.name}"을 저장했어요.`, `Saved pose preset "${saved.name}".`), { tone: "success", durationMs: 3_000 });
    } catch (cause) { toast(cause instanceof Error ? cause.message : pickLang("포즈 프리셋 저장 실패", "Failed to save pose preset"), { tone: "error" }); }
  };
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
  const transfer = useMannequinStageTransfer(quickActionRef, destination.href, owner, authReady, pickLang);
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

  function requestPhotoCamera({ fovDeg, cameraXDeg, cameraYDeg }: StudioMannequinCameraReading, quickLensId: QuickCameraLensPresetId) {
    setCameraRequest(prev => ({ fovDeg, orbit: { cameraXDeg, cameraYDeg }, quickLensId, nonce: prev.nonce + 1 }));
  }

  function readCamera({ fovDeg, cameraXDeg, cameraYDeg }: StudioMannequinCameraReading) {
    // -180°와 +180°는 같은 후면이다. 슬라이더를 왼쪽 끝에서 오른쪽 끝으로 튕기지 않는다.
    const yaw = Math.abs(cameraYDeg - fineTune.cameraYDeg) === 360 ? fineTune.cameraYDeg : cameraYDeg;
    if (fovDeg === fineTune.fovDeg && cameraXDeg === fineTune.cameraXDeg && yaw === fineTune.cameraYDeg) return;
    if (fovDeg !== fineTune.fovDeg) setCameraLens(resolveCameraLensFromFov(fovDeg));
    setActivePhotoPresetId(null);
    setFineTune(prev => ({ ...prev, fovDeg, cameraXDeg, cameraYDeg: yaw }));
  }

  async function handleApplyPhotoPreset(preset: PoserPhotoPreset): Promise<void> {
    setActivePhotoPresetId(preset.id);
    setCameraLens(preset.cameraLensId);
    setSelectedShotId(preset.shotId);
    setJointSolver(preset.solverId);
    setFineTune(preset.fineTune);
    requestPhotoCamera(preset.fineTune, preset.quickCameraLensId);
    setSolverRequest((prev) => ({ solverId: preset.solverId, nonce: prev.nonce + 1 }));
    setLightingMoodRequest((prev) => ({ moodId: preset.lightingMoodId, nonce: prev.nonce + 1 }));
    quickActionRef.current?.applyLightingTimeOfDay(preset.mannequinTimeOfDay);
    const applied = (await applyBodyRef.current?.({}, preset.posePresetId)) ?? true;
    if (applied) {
      setActivePosePresetId(preset.posePresetId);
      recordCharacterLabTelemetry({
        source: "poser-studio",
        cameraLensMm: preset.lensMm,
        posePresetId: preset.posePresetId,
      });
    }
  }

  function handleChangeFineTune(patch: Partial<PoserFineTuneValues>): void {
    const next: PoserFineTuneValues = { ...fineTune, ...patch };
    setFineTune(next);
    setActivePhotoPresetId(null);
    if (patch.fovDeg !== undefined) setCameraLens(resolveCameraLensFromFov(next.fovDeg));
    if (patch.cameraXDeg !== undefined || patch.cameraYDeg !== undefined) {
      requestPhotoCamera(next, resolveQuickCameraLensFromAngle(next.cameraXDeg, next.fovDeg));
    } else if (patch.fovDeg !== undefined) {
      setCameraRequest(prev => ({ fovDeg: next.fovDeg, nonce: prev.nonce + 1 }));
    }
    if (patch.lightAzimuthDeg !== undefined || patch.lightElevationDeg !== undefined) {
      const resolved = resolveLightingFromCoordinates(next.lightAzimuthDeg, next.lightElevationDeg);
      setLightingMoodRequest((prev) => ({ moodId: resolved.moodId, nonce: prev.nonce + 1 }));
      quickActionRef.current?.applyLightingTimeOfDay(resolved.timeOfDay);
    }
  }

  function handleResetFineTune(): void {
    setActivePhotoPresetId(null);
    setFineTune(DEFAULT_POSER_FINE_TUNE_VALUES);
    setCameraLens("manga-18mm-foreshorten");
    requestPhotoCamera(DEFAULT_POSER_FINE_TUNE_VALUES, "low-18mm");
    setLightingMoodRequest((prev) => ({ moodId: "morning-sun", nonce: prev.nonce + 1 }));
    quickActionRef.current?.applyLightingTimeOfDay("dawn");
  }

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
      setActivePhotoPresetId(null);
      setCameraLens(lens.sceneLensId);
      setFineTune(prev => ({ ...prev, fovDeg: lens.fovDeg }));
    }

    return (
      <Studio3dPoseQuickGizmoBar
        {...controls}
        onApplyExpression={id => {
          controls.onApplyExpression(id);
          setActiveExpression(id);
        }}
        onApplyHandGrip={applyHandGrip}
        onApplyCameraLens={applyLens}
        activeBodyPreset={activeBodyPreset}
        onApplyBodyPreset={presetId => {
          setActiveBodyPreset(presetId);
          void applyBodyRef.current?.(STUDIO_MANNEQUIN_BODY_PRESETS[presetId].params);
        }}
        onApplyAiRecommendation={rec => {
          controls.onApplyExpression(rec.expressionId);
          setActiveExpression(rec.expressionId);
          applyLens(rec.cameraLensId);
          setLightingMoodRequest(prev => ({ moodId: rec.lightingMoodId, nonce: prev.nonce + 1 }));
          void applyBodyRef.current?.({}, rec.posePresetId);
          applyRecommendedHandGrip(rec, applyHandGrip);
          quickActionRef.current?.applyLightingTimeOfDay(rec.mannequinTimeOfDay);
        }}
      />
    );
  }

  const tools: readonly StudioPoserPageTool[] = [
    { id: "presets", label: pickLang("구도 프리셋", "Photo presets"), icon: Camera, defaultOpen: true, content: (
      <PoserPhotoPresetGallery
        activePresetId={activePhotoPresetId}
        fineTune={fineTune}
        activeSolverId={jointSolver}
        onApplyPreset={(preset) => {
          void handleApplyPhotoPreset(preset);
        }}
        onChangeFineTune={handleChangeFineTune}
        onSelectSolver={(solverId) => {
          setJointSolver(solverId);
          setSolverRequest((prev) => ({ solverId, nonce: prev.nonce + 1 }));
        }}
        onResetFineTune={handleResetFineTune}
      />
    ) },
    { id: "quick", label: pickLang("빠른 조절", "Quick controls"), icon: Zap },
    { id: "lens", label: pickLang("투시·균형", "Lens & balance"), icon: Aperture, content: (
      <section
        id="studio-poser-perspective-controls"
        data-testid="studio-poser-rea-foreshortening-bar"
        aria-label={pickLang("3D 포저 만화 투시 및 관절 균형 설정", "3D Poser manga foreshortening and joint balance")}
        className="flex flex-wrap items-center justify-center gap-2"
      >
            <div className="flex flex-wrap items-center justify-center gap-1 whitespace-nowrap" role="group" aria-label={pickLang("카메라 렌즈", "Camera lens")}>
              {CAMERA_LENSES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`poser-rea-lens-${item.id}`}
                  aria-label={pickLang(item.ko, item.en)}
                  aria-pressed={cameraLens === item.id}
                  title={pickLang(item.ko, item.en)}
                  onClick={() => {
                    setActivePhotoPresetId(null);
                    setCameraLens(item.id);
                    setFineTune((prev) => ({ ...prev, fovDeg: item.fovDeg }));
                    setCameraRequest((prev) => ({ fovDeg: item.fovDeg, nonce: prev.nonce + 1 }));
                  }}
                  className={
                    cameraLens === item.id
                      ? "inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold tabular-nums text-accent transition-colors motion-reduce:transition-none [word-break:keep-all]"
                      : "inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-medium tabular-nums text-fg-2 transition-colors hover:border-line-strong hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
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
                      handleChangeFineTune({ fovDeg: lens ? Math.round((nextFov + lens.fovDeg) * 0.5) : nextFov });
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
                      ? "min-h-11 min-w-11 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none [word-break:keep-all]"
                      : "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg motion-reduce:transition-none [word-break:keep-all]"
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
    ) },
    { id: "light", label: pickLang("조명", "Lighting"), icon: Sun, content: (
          <PoserLightingVisualStrip
            activeLensMm={activeLens.lensMm}
            activeSolverLabel={pickLang(activeSolver.shortKo, activeSolver.shortEn)}
            lightingMoodId={lightingMoodRequest.moodId}
            onSelectLightingMood={(moodId) => {
              setActivePhotoPresetId(null);
              setLightingMoodRequest((prev) => ({ moodId, nonce: prev.nonce + 1 }));
              quickActionRef.current?.applyLightingTimeOfDay(resolveTimeOfDayFromLightingMood(moodId));
            }}
          />
    ) },
    { id: "emotion", label: pickLang("대사로 추천", "Suggest from lines"), icon: MessageCircle, lazy: true, content: (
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
                      quickActionRef.current?.applyExpression(quickExpression);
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
    ) },
    { id: "storyboard", label: pickLang("콘티 컷", "Storyboard cuts"), icon: Clapperboard, content: (
          <StudioPoserStoryboardStagingBar
            key={JSON.stringify([owner, activeProjectId, panelNonce])}
            isKo={isKo}
            onCaptureSnapshot={() => {
              const restore = quickActionRef.current?.captureStoryboardUndo?.();
              if (!restore || !applyBodyRef.current) return null;
              return { restore: async () => {
                if (!await restore()) return false;
                setActivePhotoPresetId(activePhotoPresetId);
                setActivePosePresetId(activePosePresetId);
                setCameraLens(cameraLens);
                setFineTune(prev => ({ ...prev, fovDeg: fineTune.fovDeg, cameraXDeg: fineTune.cameraXDeg, cameraYDeg: fineTune.cameraYDeg }));
                setJointSolver(jointSolver);
                // 씬이 실제 카메라와 관절을 복원했다. 명령 번호는 유지해 솔버나 자동 구도를 다시 실행하지 않는다.
                setCameraRequest(({ nonce }) => ({ fovDeg: fineTune.fovDeg, nonce }));
                setSolverRequest(({ nonce }) => ({ solverId: jointSolver, nonce }));
                return true;
              } };
            }}
            onApplyStaging={async (plan) => {
              const applyBody = applyBodyRef.current;
              if (!applyBody) return false;
              setActivePhotoPresetId(null);
              setCameraLens(plan.cameraLensId);
              setFineTune((prev) => ({ ...prev, fovDeg: plan.cameraFovDeg }));
              setCameraRequest((prev) => ({ fovDeg: plan.cameraFovDeg, nonce: prev.nonce + 1 }));
              setJointSolver(plan.solverId);
              setSolverRequest((prev) => ({ solverId: plan.solverId, nonce: prev.nonce + 1 }));
              const saved = await applyBody(plan.bodyPatch, plan.posePresetId);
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
          />
    ) },
    { id: "actors", label: pickLang("여러 인물", "Several actors"), icon: Users, content: (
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
    ) },
  ];
  const targetSheet = (
    <WorkbenchSheet title={pickLang("넣을 곳", "Where it goes")} open={sheet === "target"} onClose={() => setSheet(null)}>
      <div role="group" aria-label={pickLang("포즈 캡처 출력 방식", "Pose capture output mode")} className="grid grid-cols-2 gap-2">
        {([["canvas", pickLang("2D 컷 레이어 삽입", "Insert as 2D cut layer"), pickLang("만화 컷", "Comic cut"), Layers], ["download", pickLang("PNG 저장", "Save PNG"), pickLang("PNG 파일", "PNG file"), Download]] as const).map(([mode, label, short, Icon]) => (
          <button key={mode} type="button" data-testid={`studio-poser-capture-mode-${mode}`} aria-label={label} aria-pressed={captureMode === mode}
            onClick={() => setCaptureMode(mode)}
            className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-xl border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${captureMode === mode ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel text-fg-2"}`}>
            <Icon size={28} aria-hidden /><span>{short}</span>
          </button>
        ))}
      </div>
      {captureMode === "canvas" ? <div className="mt-4 [&_select]:min-h-11">{destination.selector}</div> : null}
    </WorkbenchSheet>
  );

  return (
    <div className="flex h-[calc(100dvh-6.75rem)] min-h-[26rem] w-full flex-col bg-canvas text-fg lg:h-[calc(100dvh-3.375rem)]">
      {/* 독립 페이지라 문서 제목(h1)이 필요하다 — 패널 제목은 섹션용 h2라 별도로 둔다. */}
      <h1 className="sr-only">{pickLang("포즈 스튜디오", "Pose Studio")}</h1>
      {captureMode === "canvas" && legacy ? (
        <div className="flex shrink-0 justify-center border-b border-line p-1"><button type="button" title={pickLang("이전 포즈 컷 복구", "Recover previous pose")} aria-label={pickLang("이전 포즈 컷 복구", "Recover previous pose")} className="min-h-11 min-w-11 rounded-md border border-line px-2.5 text-xs [word-break:keep-all]" onClick={() => {
              try {
                const href = prepareCut(legacy);
                window.sessionStorage.removeItem(LEGACY_POSER_CUT_KEY);
                setLegacy(null);
                void navigate(href, { replace: true });
              } catch (cause) { toast(cause instanceof Error ? cause.message : pickLang("포즈 복구 실패", "Pose recovery failed"), { tone: "error" }); }
            }}>{pickLang("포즈 복구", "Recover")}</button></div>
      ) : null}
      {targetSheet}
      <WorkbenchSheet wide title={pickLang("체형·의상", "Body & outfit")} open={sheet === "body"} onClose={() => setSheet(null)}>
        <div data-testid="studio-poser-varco3d-workbench-dock">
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
        </div>
      </WorkbenchSheet>
      <WorkbenchSheet wide title={pickLang("3D 연출 도구", "3D scene tools")} open={sheet === "scene-tools"} onClose={() => setSheet(null)}>
        <Suspense fallback={<div role="status" data-slot="skeleton" className="skeleton h-64 rounded-xl"><span className="sr-only">{pickLang("3D 연출 도구를 여는 중이에요.", "Opening the 3D scene tools.")}</span></div>}>
          <LazySceneToolsPanel />
        </Suspense>
      </WorkbenchSheet>
      <WorkbenchSheet title={pickLang("내 포즈 프리셋", "My pose presets")} open={sheet === "user-presets"} onClose={() => setSheet(null)}>
        <div className="space-y-3 text-xs text-fg [word-break:keep-all]" data-testid="studio-poser-user-presets-sheet">
          <p className="rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-2 leading-relaxed">{pickLang(REF_POSE_LIMITATION_NOTICE_KO, "Overlayed locally as a background guide. Automatic 3D joint extraction from photos is not supported.")}</p>
          <div className="flex gap-1.5">
            <input type="text" value={presetNameInput} onChange={(e) => setPresetNameInput(e.target.value)} aria-label={pickLang("프리셋 이름", "Preset name")} placeholder={pickLang("예: 옥상 전투 기본자세", "e.g. Rooftop stance")} className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
            <button type="button" data-testid="studio-poser-save-user-preset" onClick={() => void handleSaveUserPreset()} className="min-h-11 shrink-0 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2">{pickLang("현재 포즈를 내 프리셋에 저장", "Save current pose")}</button>
          </div>
          <ul className="divide-y divide-line border-t border-line">
            {userPresets.length === 0 ? <li className="py-4 text-center text-fg-3">{pickLang("저장한 포즈 프리셋이 아직 없어요.", "No saved pose presets yet.")}</li> : userPresets.map((preset) => (
              <li key={preset.id} className="flex items-center justify-between gap-2 py-2">
                <button type="button" className="min-h-11 min-w-0 flex-1 rounded-lg px-2 text-left hover:bg-raised" onClick={() => {
                  if (CAMERA_LENSES.some((l) => l.id === preset.cameraLensId)) setCameraLens(preset.cameraLensId as (typeof CAMERA_LENSES)[number]["id"]);
                  if (JOINT_SOLVERS.some((s) => s.id === preset.jointSolverId)) setJointSolver(preset.jointSolverId as (typeof JOINT_SOLVERS)[number]["id"]);
                  setSelectedShotId(preset.shotId); setCameraRequest((prev) => ({ fovDeg: preset.cameraFovDeg, nonce: prev.nonce + 1 }));
                  if (preset.posePresetId) { setActivePosePresetId(preset.posePresetId); void applyBodyRef.current?.({}, preset.posePresetId); }
                  setSheet(null);
                }}><span className="block truncate font-semibold text-fg">{preset.name}</span><span className="text-fg-3">{preset.shotId} · {Math.round(preset.cameraFovDeg)}°</span></button>
                <button type="button" aria-label={pickLang(`${preset.name} 삭제`, `Delete ${preset.name}`)} className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-2 hover:bg-raised hover:text-bad" onClick={async () => { await deleteUserPosePreset(preset.id); setUserPresets((prev) => prev.filter((item) => item.id !== preset.id)); }}><Trash2 size={14} aria-hidden /></button>
              </li>
            ))}
          </ul>
        </div>
      </WorkbenchSheet>
      <div ref={panelWrapRef} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {refPoseOverlay ? (
          <div data-testid="studio-poser-ref-overlay" className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-start">
            {refPoseVisible ? <img src={refPoseOverlay.pngDataUrl} alt={pickLang(`배경 참고: ${refPoseOverlay.name}`, `Reference: ${refPoseOverlay.name}`)} style={{ opacity: refPoseOpacity }} className="pointer-events-none h-full w-full object-contain" /> : null}
            <div className="pointer-events-auto absolute right-2 top-2 flex max-w-xs flex-wrap items-center gap-1.5 rounded-lg border border-line bg-panel/95 px-2 py-1.5 text-xs text-fg [word-break:keep-all]">
              <span className="sr-only">{pickLang(REF_POSE_LIMITATION_NOTICE_KO, "Overlayed locally as a background guide. Automatic 3D joint extraction from photos is not supported.")}</span>
              <input type="range" min={0.1} max={0.85} step={0.05} value={refPoseOpacity} aria-label={pickLang("참고 오버레이 투명도", "Reference overlay opacity")} onChange={(e) => setRefPoseOpacity(Number(e.target.value))} className="min-h-11 w-20 accent-accent" />
              <button type="button" aria-label={pickLang(refPoseVisible ? "참고 숨기기" : "참고 보기", refPoseVisible ? "Hide reference" : "Show reference")} onClick={() => setRefPoseVisible((v) => !v)} className="grid size-11 place-items-center rounded-md border border-line bg-card">{refPoseVisible ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}</button>
              <button type="button" aria-label={pickLang("참고 닫기", "Dismiss reference")} onClick={() => setRefPoseOverlay(null)} className="grid size-11 place-items-center rounded-md border border-line bg-card"><X size={14} aria-hidden /></button>
            </div>
          </div>
        ) : null}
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
          onCameraChange={readCamera}
          externalSolverRequest={solverRequest}
          pageChrome={{
            leading: (
              <>
                <button type="button" data-testid="studio-poser-page-return-studio" onClick={handleClose}
                  aria-label={pickLang("2D 원고 스튜디오로 복귀", "Return to 2D Studio")}
                  className="grid size-11 shrink-0 place-items-center rounded-xl text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
                  <ArrowLeft size={20} aria-hidden />
                </button>
                <Studio3dModeSwitcher compact activeMode="poser-studio" projectId={activeProjectId} />
              </>
            ),
            more: [
              { id: "target", label: pickLang("넣을 곳", "Where it goes"), icon: Layers, opensPanel: true, onSelect: () => setSheet("target") },
              { id: "user-presets", label: pickLang("내 포즈 프리셋", "My pose presets"), icon: Bookmark, opensPanel: true, onSelect: () => { setSheet("user-presets"); void loadUserPresets(); } },
              { id: "body-workbench", label: pickLang("체형·의상 정밀", "Body & outfit"), icon: Shirt, opensPanel: true, onSelect: () => setSheet("body") },
              { id: "scene-tools", label: pickLang("3D 연출 도구", "3D scene tools"), icon: Shapes, opensPanel: true, onSelect: () => setSheet("scene-tools") },
              { id: "stage", icon: Box, disabled: transfer.working, onSelect: () => { void transfer.open(); },
                label: transfer.working ? pickLang("포즈 옮기는 중…", "Preparing pose…")
                  : pickLang("배경과 함께 보기", "View with a background") },
            ],
            tools,
          }}
        />
        <StudioPoserBootNotice
          key={`boot-${panelNonce}`}
          panelRef={panelWrapRef}
          onRetry={handleRetryBoot}
          onReturnToStudio={handleClose}
        />
      </div>
    </div>
  );
}
