import { Bot, Camera, CheckCircle2, Clapperboard, Compass, Eye, Gauge, Glasses, MessageSquareText, Music, Package, PenTool, ShieldCheck, Smartphone, UserCheck } from "lucide-react";
import { Suspense, useId, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { StudioHubCalmTabNavigator } from "./StudioHubCalmTabNavigator";

const LazyStudioCreatorCalibratorPanel = lazyRetry(
  () => import("../creator-experience-calibrator/StudioCreatorCalibratorPanel").then((m) => ({ default: m.StudioCreatorCalibratorPanel })),
  "StudioCreatorCalibratorPanel",
);
const loadCreatorHardwarePack = () => import("./creator-hardware-lab-panels-pack");
const LazyStudioSignatureWebtoonLabPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioSignatureWebtoonLabPanel })), "StudioSignatureWebtoonLabPanel");
const LazyStudioProductionGoodsPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioProductionGoodsPanel })), "StudioProductionGoodsPanel");
const LazyStudioRetentionBgmAcademyPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioRetentionBgmAcademyPanel })), "StudioRetentionBgmAcademyPanel");
const LazyStudioStylusDigitizerPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioStylusDigitizerPanel })), "StudioStylusDigitizerPanel");
const LazyStudioSpatialDeviceHubPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioSpatialDeviceHubPanel })), "StudioSpatialDeviceHubPanel");
const LazyStudioAppleGalaxyHardwarePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAppleGalaxyHardwarePanel })), "StudioAppleGalaxyHardwarePanel");
const LazyStudioLocalCreatorCopilotPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioLocalCreatorCopilotPanel })), "StudioLocalCreatorCopilotPanel");
const LazyStudioVrmNaturalRigPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioVrmNaturalRigPanel })), "StudioVrmNaturalRigPanel");
const LazyStudioWebtoonContinuityGuardPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioWebtoonContinuityGuardPanel })), "StudioWebtoonContinuityGuardPanel");
const LazyStudioSketchTo3dStagePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioSketchTo3dStagePanel })), "StudioSketchTo3dStagePanel");
const LazyStudioCutRhythmPromoDirectorPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioCutRhythmPromoDirectorPanel })), "StudioCutRhythmPromoDirectorPanel");
const LazyStudioVoiceToBalloonPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioVoiceToBalloonPanel })), "StudioVoiceToBalloonPanel");
const LazyStudioCameraLensBlockingPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioCameraLensBlockingPanel })), "StudioCameraLensBlockingPanel");
const LazyStudioSpatialStagePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioSpatialStagePanel })), "StudioSpatialStagePanel");
const LazyStudioCanvasOrbitalUxPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioCanvasOrbitalUxPanel })), "StudioCanvasOrbitalUxPanel");
const LazyStudioFeatureAtlasPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioFeatureAtlasPanel })), "StudioFeatureAtlasPanel");
const LazyStudioHandcraftedAtelierPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioHandcraftedAtelierPanel })), "StudioHandcraftedAtelierPanel");
const LazyStudioOnboardingDioramaPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioOnboardingDioramaPanel })), "StudioOnboardingDioramaPanel");
const LazyPerfDoctorPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioPerfDoctorPanel })), "StudioPerfDoctorPanel");
const LazyErgonomicsPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioErgonomicsMasterPanel })), "StudioErgonomicsMasterPanel");
const LazyCraftLauncherPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAtelierCraftLauncherPanel })), "StudioAtelierCraftLauncherPanel");
const LazyAtelierFoleyMixerPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAtelierFoleyMixerPanel })), "StudioAtelierFoleyMixerPanel");
const LazyStudioFocusPanHapticPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioFocusPanHapticPanel })), "StudioFocusPanHapticPanel");
const LazyStudioAdaptiveCalmGuardPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAdaptiveCalmGuardPanel })), "StudioAdaptiveCalmGuardPanel");
const LazyStudioStylusNeuralCompensationPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioStylusNeuralCompensationPanel })), "StudioStylusNeuralCompensationPanel");
const LazyStudioCalmIntentUxPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioCalmIntentUxPanel })), "StudioCalmIntentUxPanel");
const LazyStudioOneshotCutDirectorPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioOneshotCutDirectorPanel })), "StudioOneshotCutDirectorPanel");
const LazyStudioImmersiveFeedbackHudPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioImmersiveFeedbackHudPanel })), "StudioImmersiveFeedbackHudPanel");
const LazyStudioAtelierVisualSignaturePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAtelierVisualSignaturePanel })), "StudioAtelierVisualSignaturePanel");
const LazyStudioMobileThumbzonePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioMobileThumbzonePanel })), "StudioMobileThumbzonePanel");
const LazyStudioAtelierBrandRegistryPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAtelierBrandRegistryPanel })), "StudioAtelierBrandRegistryPanel");
const LazyStudioAtelierStageLivingPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAtelierStageLivingPanel })), "StudioAtelierStageLivingPanel");
const LazyStudioAtelierNavFlowPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAtelierNavFlowPanel })), "StudioAtelierNavFlowPanel");
const LazyStudioAtelierVibrantUiPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAtelierVibrantUiPanel })), "StudioAtelierVibrantUiPanel");
const LazyManualLearningOrder = lazyRetry(() => import("../manual/ManualLearningOrder").then((m) => ({ default: m.ManualLearningOrder })), "CreatorLabManualLearningOrder");
const LazyStudioToonMeshAndCutLockPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioToonMeshAndCutLockPanel })), "StudioToonMeshAndCutLockPanel");
const LazyStudioSemanticMentorTriagePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioSemanticMentorTriagePanel })), "StudioSemanticMentorTriagePanel");
const LazySubRouterArchitecturePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.SubRouterArchitecturePanel })), "SubRouterArchitecturePanel");
const LazyStudioEffortlessUxAndCrewPanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioEffortlessUxAndCrewPanel })), "StudioEffortlessUxAndCrewPanel");
const LazyStudioAdaptiveMotionAndStylePanel = lazyRetry(() => loadCreatorHardwarePack().then((m) => ({ default: m.StudioAdaptiveMotionAndStylePanel })), "StudioAdaptiveMotionAndStylePanel");

const LazyDrawingInputDeckSandbox = lazyRetry(async () => {
  const m = await import("../brush/StudioDrawingInputDeck");
  return {
    default: function DrawingInputDeckSandbox() {
      const [stabilizer, setStabilizer] = useState(4);
      const [stabilizerMode, setStabilizerMode] = useState<"standard" | "adaptive" | "precision" | "weighted">("adaptive");
      const [postCorrection, setPostCorrection] = useState(2);
      const [pressureCurveId, setPressureCurveId] = useState<"soft" | "linear" | "firm">("linear");
      const [stampTuning, setStampTuning] = useState<Parameters<typeof m.StudioDrawingInputDeck>[0]["stampTuning"]>(null);
      const [statusMsg, setStatusMsg] = useState<string>("드로잉 입력 덱을 열어 손떨림·필압 프로파일을 시험해 보세요.");
      return (
        <div className="relative min-h-48 rounded-xl border border-line bg-panel p-4">
          <p className="text-xs font-semibold text-fg">필압 · 손떨림 · 입력 프로파일 덱</p>
          <p className="mt-1 text-xs tabular-nums text-fg-2">
            보정 {stabilizer} ({stabilizerMode}) · 후처리 {postCorrection} · 필압 {pressureCurveId}
          </p>
          <p role="status" className="mt-2 text-xs text-fg-3">{statusMsg}</p>
          <m.StudioDrawingInputDeck
            brushLabel="G펜 프로파일"
            mobile={false}
            dockInsets={{ left: 12, right: 12 }}
            stabilizer={stabilizer}
            stabilizerMode={stabilizerMode}
            postCorrection={postCorrection}
            pressureCurveId={pressureCurveId}
            stampTuning={stampTuning}
            onStabilizerChange={setStabilizer}
            onStabilizerModeChange={setStabilizerMode}
            onPostCorrectionChange={setPostCorrection}
            onPressureCurveChange={setPressureCurveId}
            onStampTuningChange={setStampTuning}
            onOpenBrushStudio={() => setStatusMsg("브러시 스튜디오 프로파일 편집으로 이동 요청됨")}
          />
        </div>
      );
    },
  };
}, "DrawingInputDeckSandbox");

type CreatorLabTabId =
  | "manualGuide"
  | "toonMeshCutLock"
  | "stageLivingPreview"
  | "navFlowPreview"
  | "vibrantMotionPreview"
  | "calibrator"
  | "signatureLab"
  | "productionGoods"
  | "retentionBgm"
  | "stylusHardware"
  | "spatialDevices"
  | "appleGalaxyHw"
  | "localCopilot"
  | "vrmNaturalRig"
  | "continuityGuard"
  | "sketchTo3d"
  | "cutRhythmPromo"
  | "voiceBalloon"
  | "cameraLensBlocking"
  | "spatialStage"
  | "canvasOrbitalUx"
  | "featureAtlas"
  | "handcraftedAtelier"
  | "onboardingDiorama"
  | "perfDoctor"
  | "ergonomics"
  | "craftLauncher"
  | "atelierFoley"
  | "focusHaptics"
  | "adaptiveCalm"
  | "stylusCompensation"
  | "calmIntentExample"
  | "oneshotCutDirector"
  | "immersiveFeedbackPreview"
  | "visualSignaturePreview"
  | "mobileThumbzonePreview"
  | "brandRegistryAudit"
  | "semanticMentorTriage"
  | "subRouterArch"
  | "effortlessUxCrew"
  | "adaptiveMotionStyle"
  | "drawingInputDeck";

const CREATOR_LAB_TABS: readonly {
  readonly id: CreatorLabTabId;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { id: "calibrator", labelKo: "4분할 색역 ΔE·필압·360px 스크롤", labelEn: "4-Way Gamut · Pressure · 360px Scroll" },
  { id: "signatureLab", labelKo: "시선 히트맵·OKLCH 리라이팅·자석", labelEn: "Eye-Flow · OKLCH Relight · Magnetic" },
  { id: "productionGoods", labelKo: "캐릭터 도크·액션FX·워룸·굿즈 칼선", labelEn: "Ref Dock · Action FX · War-Room · Goods" },
  { id: "retentionBgm", labelKo: "1~5화 이탈·BGM 큐·1획 복원·첨삭", labelEn: "Retention · BGM Cue · Crash · Redpen" },
  { id: "stylusHardware", labelKo: "태블릿·디지타이저 7대 하드웨어", labelEn: "Tablet & Digitizer 7-Hardware" },
  { id: "spatialDevices", labelKo: "Mac/iPad·워치·AR 글래스·VR 스카우팅", labelEn: "Mac/iPad · Watch · AR/VR Scouting" },
  { id: "appleGalaxyHw", labelKo: "Apple·Galaxy 특화·3D 충돌·MIDI/페달", labelEn: "Apple · Galaxy · 3D Collision · MIDI" },
  { id: "localCopilot", labelKo: "온디바이스 로컬 습관 비서", labelEn: "On-Device Local Habit Copilot" },
  { id: "vrmNaturalRig", labelKo: "3D 쇄골·시선·소품 자연 리깅", labelEn: "3D Natural Pose & Prop Rig" },
  { id: "continuityGuard", labelKo: "60컷 자동 연속성 감시관", labelEn: "60-Cut Continuity Guard" },
  { id: "sketchTo3d", labelKo: "2D 러프 → 3D 포즈·화각·조명", labelEn: "Sketch-to-3D Stage Solver" },
  { id: "cutRhythmPromo", labelKo: "컷 리듬 → 2.5D 무빙툰·15초 프로모", labelEn: "Cut Rhythm → 2.5D Moving-Toon Promo" },
  { id: "voiceBalloon", labelKo: "음성 운율 → 말풍선 자동 조판", labelEn: "Voice Prosody → Speech Balloons" },
  { id: "cameraLensBlocking", labelKo: "3D 시네마 렌즈·180° 카메라 연출", labelEn: "3D Cinema Lens · 180° Blocking" },
  { id: "spatialStage", labelKo: "가상 스튜디오 3D HRTF·공간 라이트박스", labelEn: "Virtual Studio 3D HRTF · Spatial Desk" },
  { id: "canvasOrbitalUx", labelKo: "휠·명령 구성·기기 UX 예제", labelEn: "Wheel & Command Examples · Device UX" },
  { id: "featureAtlas", labelKo: "기능 안내·실습·계산 예제", labelEn: "Feature Guide · Walkthroughs · Computation Examples" },
  { id: "handcraftedAtelier", labelKo: "지터·관성·작업대 구성 예제", labelEn: "Jitter · Inertia · Workbench Examples" },
  { id: "onboardingDiorama", labelKo: "첫 컷 구성·창작자 설정 추천 예제", labelEn: "First-Cut Layout · Creator Setting Examples" },
  { id: "perfDoctor", labelKo: "성능 수치·설정 제안 예제", labelEn: "Performance Metrics · Setting Examples" },
  { id: "ergonomics", labelKo: "단축키·배치 제안 예제", labelEn: "Shortcut · Layout Examples" },
  { id: "craftLauncher", labelKo: "도구 탐색·작업 준비", labelEn: "Tool Finder · Work Preparation" },
  { id: "atelierFoley", labelKo: "작업실 음향·웹 오디오", labelEn: "Atelier Sound · Web Audio" },
  { id: "focusHaptics", labelKo: "집중·화면 이동·햅틱 예제", labelEn: "Focus · View Movement · Haptic Examples" },
  { id: "adaptiveCalm", labelKo: "작업 도구 배치·기기 예산 예제", labelEn: "Tool Layout · Device Budget Examples" },
  { id: "stylusCompensation", labelKo: "필압 곡선과 획 보정 예제", labelEn: "Pressure Curve and Stroke Compensation Examples" },
  { id: "calmIntentExample", labelKo: "도구 배치와 색상 대비 예제", labelEn: "Tool Layout and Palette Contrast Examples" },
  { id: "oneshotCutDirector", labelKo: "컷 구도와 대사 배치 예제", labelEn: "Panel Framing and Dialogue Layout Examples" },
  { id: "immersiveFeedbackPreview", labelKo: "몰입 화면과 획 피드백 미리보기", labelEn: "Immersive Canvas and Stroke Feedback Preview" },
  { id: "visualSignaturePreview", labelKo: "작업대 색상과 다이얼 미리보기", labelEn: "Workbench Colors and Dial Preview" },
  { id: "mobileThumbzonePreview", labelKo: "한 손 모바일 도구 배치 미리보기", labelEn: "One-Handed Mobile Tool Layout Preview" },
  { id: "brandRegistryAudit", labelKo: "브랜드 이름 검사", labelEn: "Brand Name Audit" },
  { id: "stageLivingPreview", labelKo: "가상 무대 카메라와 조명 미리보기", labelEn: "Virtual Stage Camera and Lights Preview" },
  { id: "navFlowPreview", labelKo: "작업 순서와 메뉴 배치 미리보기", labelEn: "Workflow and Navigation Preview" },
  { id: "manualGuide", labelKo: "작업실 사용법과 연습 순서", labelEn: "Studio Guide and Practice Steps" },
  { id: "vibrantMotionPreview", labelKo: "작업대 색상과 움직임 미리보기", labelEn: "Workbench Colors and Motion Preview" },
  { id: "toonMeshCutLock", labelKo: "ToonMesh P2P 연산·컷-락 협업", labelEn: "ToonMesh P2P Compute & Cut-Lock" },
  { id: "semanticMentorTriage", labelKo: "시맨틱 검색 · 멘토 트리아지", labelEn: "Semantic Search & Mentor Triage" },
  { id: "subRouterArch", labelKo: "서브라우터 · 뷰 트랜지션 아키텍처", labelEn: "Sub-Router & View Transitions" },
  { id: "effortlessUxCrew", labelKo: "무마찰 UX · 버추얼 크루 리뷰", labelEn: "Effortless UX & Virtual Crew" },
  { id: "adaptiveMotionStyle", labelKo: "적응형 모션 · 화풍 스티어링", labelEn: "Adaptive Motion & Style Steering" },
  { id: "drawingInputDeck", labelKo: "필압·손떨림 입력 프로파일 덱", labelEn: "Drawing Input & Pressure Deck" },
];

const CREATOR_LAB_PINNED_TABS: readonly CreatorLabTabId[] = [
  "calibrator",
  "signatureLab",
  "stylusHardware",
  "sketchTo3d",
  "voiceBalloon",
  "craftLauncher",
];

function CreatorLabIcon({ id }: { readonly id: CreatorLabTabId }) {
  switch (id) {
    case "immersiveFeedbackPreview":
      return <PenTool size={15} aria-hidden="true" />;
    case "visualSignaturePreview":
      return <Eye size={15} aria-hidden="true" />;
    case "mobileThumbzonePreview":
      return <Smartphone size={15} aria-hidden="true" />;
    case "stageLivingPreview":
      return <Camera size={15} aria-hidden="true" />;
    case "manualGuide":
      return <CheckCircle2 size={15} aria-hidden="true" />;
    case "toonMeshCutLock":
      return <ShieldCheck size={15} aria-hidden="true" />;
    case "navFlowPreview":
      return <Compass size={15} aria-hidden="true" />;
    case "vibrantMotionPreview":
      return <Eye size={15} aria-hidden="true" />;
    case "brandRegistryAudit":
      return <CheckCircle2 size={15} aria-hidden="true" />;
    case "oneshotCutDirector":
      return <Clapperboard size={15} aria-hidden="true" />;
    case "calmIntentExample":
      return <Compass size={15} aria-hidden="true" />;
    case "stylusCompensation":
      return <PenTool size={15} aria-hidden="true" />;
    case "adaptiveCalm":
      return <Compass size={15} aria-hidden="true" />;
    case "focusHaptics":
      return <Gauge size={15} aria-hidden="true" />;
    case "craftLauncher":
      return <Compass size={15} aria-hidden="true" />;
    case "atelierFoley":
      return <Music size={15} aria-hidden="true" />;
    case "calibrator":
      return <Gauge size={15} aria-hidden="true" />;
    case "signatureLab":
      return <Eye size={15} aria-hidden="true" />;
    case "productionGoods":
      return <Package size={15} aria-hidden="true" />;
    case "retentionBgm":
      return <Music size={15} aria-hidden="true" />;
    case "stylusHardware":
      return <PenTool size={15} aria-hidden="true" />;
    case "spatialDevices":
      return <Glasses size={15} aria-hidden="true" />;
    case "appleGalaxyHw":
      return <Smartphone size={15} aria-hidden="true" />;
    case "localCopilot":
      return <Bot size={15} aria-hidden="true" />;
    case "vrmNaturalRig":
      return <UserCheck size={15} aria-hidden="true" />;
    case "continuityGuard":
      return <CheckCircle2 size={15} aria-hidden="true" />;
    case "sketchTo3d":
      return <Camera size={15} aria-hidden="true" />;
    case "cutRhythmPromo":
      return <Clapperboard size={15} aria-hidden="true" />;
    case "voiceBalloon":
      return <MessageSquareText size={15} aria-hidden="true" />;
    case "cameraLensBlocking":
      return <Compass size={15} aria-hidden="true" />;
    case "spatialStage":
      return <Music size={15} aria-hidden="true" />;
    case "canvasOrbitalUx":
      return <Compass size={15} aria-hidden="true" />;
    case "featureAtlas":
      return <CheckCircle2 size={15} aria-hidden="true" />;
    case "handcraftedAtelier":
      return <PenTool size={15} aria-hidden="true" />;
    case "perfDoctor":
      return <Gauge size={15} aria-hidden="true" />;
    case "ergonomics":
      return <UserCheck size={15} aria-hidden="true" />;
    case "onboardingDiorama":
      return <Camera size={15} aria-hidden="true" />;
    case "semanticMentorTriage":
      return <Bot size={15} aria-hidden="true" />;
    case "subRouterArch":
      return <Compass size={15} aria-hidden="true" />;
    case "effortlessUxCrew":
      return <UserCheck size={15} aria-hidden="true" />;
    case "adaptiveMotionStyle":
      return <Eye size={15} aria-hidden="true" />;
    case "drawingInputDeck":
      return <PenTool size={15} aria-hidden="true" />;
  }
}

export function CreatorLabHardwareHubPanel() {
  const lang = useI18n((state) => state.lang);
  const isEn = lang === "en";
  const baseId = useId();
  const [active, setActive] = useState<CreatorLabTabId>("calibrator");

  return (
    <section
      className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-3"
      aria-label={isEn ? "Creator Calibration, Signature Webtoon Lab, and Hardware Hub" : "창작자 캘리브레이터 · 웹툰 시그니처 랩 · 주변기기 허브"}
      data-testid="creator-lab-hardware-hub"
    >
      <StudioHubCalmTabNavigator
        baseId={baseId}
        ariaLabel={isEn ? "Creator lab modules" : "창작 랩 및 하드웨어 모듈 선택"}
        tabs={CREATOR_LAB_TABS}
        pinnedIds={CREATOR_LAB_PINNED_TABS}
        activeId={active}
        onSelect={setActive}
        renderIcon={(id) => <CreatorLabIcon id={id} />}
        isEn={isEn}
        searchPlaceholderKo="필압, 색역, 태블릿, 3D 포즈, 음향, 단축키 등으로 검색…"
        searchPlaceholderEn="Search pressure, gamut, tablet, 3D pose, audio, shortcuts…"
      />

      <div id={`${baseId}-panel-${active}`} role="tabpanel" aria-labelledby={`${baseId}-tab-${active}`}>
        <Suspense
          fallback={
            <p className="p-4 text-xs text-fg-2">
              {isEn ? "Loading creator lab module..." : "창작자 캘리브레이션·하드웨어 랩을 불러오는 중입니다…"}
            </p>
          }
        >
          {active === "calibrator" ? <LazyStudioCreatorCalibratorPanel /> : null}
          {active === "signatureLab" ? <LazyStudioSignatureWebtoonLabPanel /> : null}
          {active === "productionGoods" ? <LazyStudioProductionGoodsPanel /> : null}
          {active === "retentionBgm" ? <LazyStudioRetentionBgmAcademyPanel /> : null}
          {active === "stylusHardware" ? <LazyStudioStylusDigitizerPanel /> : null}
          {active === "spatialDevices" ? <LazyStudioSpatialDeviceHubPanel /> : null}
          {active === "appleGalaxyHw" ? <LazyStudioAppleGalaxyHardwarePanel /> : null}
          {active === "localCopilot" ? <LazyStudioLocalCreatorCopilotPanel /> : null}
          {active === "vrmNaturalRig" ? <LazyStudioVrmNaturalRigPanel /> : null}
          {active === "continuityGuard" ? <LazyStudioWebtoonContinuityGuardPanel /> : null}
          {active === "sketchTo3d" ? <LazyStudioSketchTo3dStagePanel /> : null}
          {active === "cutRhythmPromo" ? <LazyStudioCutRhythmPromoDirectorPanel /> : null}
          {active === "voiceBalloon" ? <LazyStudioVoiceToBalloonPanel /> : null}
          {active === "cameraLensBlocking" ? <LazyStudioCameraLensBlockingPanel /> : null}
          {active === "spatialStage" ? <LazyStudioSpatialStagePanel /> : null}
          {active === "canvasOrbitalUx" ? <LazyStudioCanvasOrbitalUxPanel /> : null}
          {active === "featureAtlas" ? <LazyStudioFeatureAtlasPanel /> : null}
          {active === "handcraftedAtelier" ? <LazyStudioHandcraftedAtelierPanel /> : null}
          {active === "onboardingDiorama" ? <LazyStudioOnboardingDioramaPanel /> : null}
          {active === "perfDoctor" ? <LazyPerfDoctorPanel /> : null}
          {active === "ergonomics" ? <LazyErgonomicsPanel /> : null}
          {active === "craftLauncher" ? <LazyCraftLauncherPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "atelierFoley" ? <LazyAtelierFoleyMixerPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "focusHaptics" ? <LazyStudioFocusPanHapticPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "adaptiveCalm" ? <LazyStudioAdaptiveCalmGuardPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "stylusCompensation" ? <LazyStudioStylusNeuralCompensationPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "calmIntentExample" ? <LazyStudioCalmIntentUxPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "oneshotCutDirector" ? <LazyStudioOneshotCutDirectorPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "immersiveFeedbackPreview" ? <LazyStudioImmersiveFeedbackHudPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "visualSignaturePreview" ? <LazyStudioAtelierVisualSignaturePanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "mobileThumbzonePreview" ? <LazyStudioMobileThumbzonePanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "brandRegistryAudit" ? <LazyStudioAtelierBrandRegistryPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "stageLivingPreview" ? <LazyStudioAtelierStageLivingPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "navFlowPreview" ? <LazyStudioAtelierNavFlowPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "manualGuide" ? <LazyManualLearningOrder /> : null}
          {active === "vibrantMotionPreview" ? <LazyStudioAtelierVibrantUiPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "toonMeshCutLock" ? <LazyStudioToonMeshAndCutLockPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "semanticMentorTriage" ? <LazyStudioSemanticMentorTriagePanel /> : null}
          {active === "subRouterArch" ? <LazySubRouterArchitecturePanel /> : null}
          {active === "effortlessUxCrew" ? <LazyStudioEffortlessUxAndCrewPanel /> : null}
          {active === "adaptiveMotionStyle" ? <LazyStudioAdaptiveMotionAndStylePanel /> : null}
          {active === "drawingInputDeck" ? <LazyDrawingInputDeckSandbox /> : null}
        </Suspense>
      </div>
    </section>
  );
}
