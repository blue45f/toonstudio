import { Box, Brush, Camera, FlaskConical, Hand, Layers, Move, Palette, Pencil, ShieldCheck, Smile, Sun, Sunrise, Wand2, Watch, Zap } from "lucide-react";
import { Suspense, useId, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { StudioHubCalmTabNavigator } from "./StudioHubCalmTabNavigator";

const LazyPuppetWarpStudioPanel = lazyRetry(
  () => import("../puppet-mesh-warp/PuppetWarpStudioPanel").then((m) => ({ default: m.PuppetWarpStudioPanel })),
  "PuppetWarpStudioPanel",
);
const loadThreeDCharacterPack = () => import("./three-d-character-panels-pack");
const LazyModel3dSurfacePaintPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.Model3dSurfacePaintPanel })), "Model3dSurfacePaintPanel");
const LazyModel3dHandCustomizerPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.Model3dHandCustomizerPanel })), "Model3dHandCustomizerPanel");
const LazyCspWatermarkVelocityPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.CspWatermarkVelocityPanel })), "CspWatermarkVelocityPanel");
const LazyProCommercialPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioProCommercialPanel })), "StudioProCommercialPanel");
const LazyCharlabCspSurpassPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioCharlabCspSurpassPanel })), "StudioCharlabCspSurpassPanel");
const LazyP3ColorLightingPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioP3ColorLightingPanel })), "StudioP3ColorLightingPanel");
const LazyNeuralUpscaleTexturesPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioNeuralUpscaleTexturesPanel })), "StudioNeuralUpscaleTexturesPanel");
const LazyKoreanLetteringPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioKoreanLetteringSfxPanel })), "StudioKoreanLetteringSfxPanel");
const LazyStudio3dLightingRigPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.Studio3dLightingRigPanel })), "Studio3dLightingRigPanel");
const LazyStudioActionFxLabPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioActionFxLabPanel })), "StudioActionFxLabPanel");
const LazyCharacterBiblePanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioCharacterSheetBiblePanel })), "StudioCharacterSheetBiblePanel");
const LazyStudioEditorialMoodboardPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioEditorialMoodboardPanel })), "StudioEditorialMoodboardPanel");
const LazyStudioCharExpressionPoseAdvisorPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioCharExpressionPoseAdvisorPanel })), "StudioCharExpressionPoseAdvisorPanel");
const LazyStudioSceneLightingAdvisorPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioSceneLightingAdvisorPanel })), "StudioSceneLightingAdvisorPanel");
const LazyStudioCameraFramingCoachPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioCameraFramingCoachPanel })), "StudioCameraFramingCoachPanel");
const LazyStudioHandPropAutoGripPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioHandPropAutoGripPanel })), "StudioHandPropAutoGripPanel");
const LazyStudioStyleSpectrumGuardianPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioStyleSpectrumGuardianPanel })), "StudioStyleSpectrumGuardianPanel");
const LazyStudioDryMediaCrayonAudioPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioDryMediaCrayonAudioPanel })), "StudioDryMediaCrayonAudioPanel");
const LazyStudioSixPhysicsBrushLabPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioSixPhysicsBrushLabPanel })), "StudioSixPhysicsBrushLabPanel");
const LazyStudioPapercraftUnfoldPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioPapercraftUnfoldPanel })), "StudioPapercraftUnfoldPanel");
const LazyStudioProceduralAssetSynthPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioProceduralAssetSynthPanel })), "StudioProceduralAssetSynthPanel");
const LazyStudioShapr3dCadPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioShapr3dCadPanel })), "StudioShapr3dCadPanel");
const LazyStudioAtelierCastPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioAtelierCastPanel })), "StudioAtelierCastPanel");
const LazyStudioAtelierOpticalFilterPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioAtelierOpticalFilterPanel })), "StudioAtelierOpticalFilterPanel");
const LazyStudioAtelierSolidCadProPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioAtelierSolidCadProPanel })), "StudioAtelierSolidCadProPanel");
const LazyStudioAtelierStyleOndevicePanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioAtelierStyleOndevicePanel })), "StudioAtelierStyleOndevicePanel");
const LazyStudioSfxHarmonizerFlipbookPanel = lazyRetry(() => loadThreeDCharacterPack().then((m) => ({ default: m.StudioSfxHarmonizerFlipbookPanel })), "StudioSfxHarmonizerFlipbookPanel");
// 이 패널은 묶음과 다른 청크로 두고 여기서 한 번만 lazy로 감싼다(두 번 감싸면 화면 전체가 멈춘다).
const LazyStudioVisualAi4SuitesPanel = lazyRetry(
  () => import("../ai-creative-suites/StudioVisualAi4SuitesPanel").then((m) => ({ default: m.StudioVisualAi4SuitesPanel })),
  "StudioVisualAi4SuitesPanel",
);
const LazyVectorStrokeEditorBridge = lazyRetry(
  () => import("./vector-stroke-editor-bridge").then((m) => ({ default: m.VectorStrokeEditorBridge })),
  "VectorStrokeEditorBridge",
);

type Csp3dTabId =
  | "stylePipelinePreview"
  | "opticalFilterPreview"
  | "solidCadPreview"
  | "castDesignPreview"
  | "puppet"
  | "surface3d"
  | "hand3d"
  | "watermark"
  | "commercialPro"
  | "charlabCsp"
  | "p3ColorLight"
  | "neuralUpscale"
  | "koreanLettering"
  | "lightingRig3d"
  | "actionFxLab"
  | "characterBible"
  | "editorialMoodboard"
  | "charExprAdvisor"
  | "sceneLightingAdv"
  | "cameraFramingAdv"
  | "handPropAutoGrip"
  | "styleSpectrum"
  | "dryMediaCrayonAudio"
  | "sixPhysicsBrushLab"
  | "papercraftUnfold"
  | "proceduralAssetSynth"
  | "parametricSketch"
  | "sfxHarmonizerFlipbook"
  | "visualAiSuites"
  | "vectorStrokeEditor";

const CSP3D_TABS: readonly {
  readonly id: Csp3dTabId;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { id: "puppet", labelKo: "2D 퍼펫 변형 (MLS 강체)", labelEn: "2D Puppet Warp (MLS)" },
  { id: "surface3d", labelKo: "3D 표면 직접 페인팅·4층 UV", labelEn: "3D Surface Paint · 4-Layer UV" },
  { id: "hand3d", labelKo: "15관절 3D 손·가중치·STL·LOD", labelEn: "15-Joint 3D Hand · Weights · STL · LOD" },
  { id: "watermark", labelKo: "비가시 워터마크·속도곡선·경계블러", labelEn: "Anti-AI Watermark · Velocity · Safe Blur" },
  { id: "commercialPro", labelKo: "리라이트·식자·투고 구성 예제", labelEn: "Relight · Lettering · Submission Examples" },
  { id: "charlabCsp", labelKo: "캐릭터·벡터·워치 큐 예제", labelEn: "Character · Vector · Watch Queue Examples" },
  { id: "castDesignPreview", labelKo: "캐릭터 체형과 옷 맞춤 미리보기", labelEn: "Character Shape and Clothing Fit Preview" },
  { id: "opticalFilterPreview", labelKo: "광학 필터와 스크린톤 미리보기", labelEn: "Optical Filter and Screentone Preview" },
  { id: "stylePipelinePreview", labelKo: "화풍 변환과 기기별 연산 계획", labelEn: "Style Transformations and Device Planning" },
  { id: "solidCadPreview", labelKo: "입체 도면과 치수 미리보기", labelEn: "Solid Drawing and Dimensions Preview" },
  { id: "p3ColorLight", labelKo: "광색역·CMYK 근사·조명 계산 예제", labelEn: "Wide Gamut · Approximate CMYK · Lighting Examples" },
  { id: "neuralUpscale", labelKo: "CPU 확대·절차 텍스처 예제", labelEn: "CPU Upscale · Procedural Texture Examples" },
  { id: "koreanLettering", labelKo: "한글 조판·SVG 글자 배치 예제", labelEn: "Korean Typesetting · SVG Text Examples" },
  { id: "lightingRig3d", labelKo: "하늘·조명·그림자 수치 예제", labelEn: "Sky · Lighting · Shadow Examples" },
  { id: "actionFxLab", labelKo: "액션·로맨스 SVG 효과 예제", labelEn: "Action · Romance SVG Examples" },
  { id: "characterBible", labelKo: "캐릭터 설정·표정 조판 예제", labelEn: "Character Sheet · Expression Layout Examples" },
  { id: "editorialMoodboard", labelKo: "무드보드·팔레트 예제", labelEn: "Moodboard · Palette Examples" },
  { id: "charExprAdvisor", labelKo: "표정·포즈 제안 예제", labelEn: "Expression · Pose Suggestion Examples" },
  { id: "sceneLightingAdv", labelKo: "컷 조명·색온도 제안 예제", labelEn: "Scene Lighting · Color Temperature Examples" },
  { id: "cameraFramingAdv", labelKo: "카메라 구도·시선 축 예제", labelEn: "Camera Framing · Sightline Examples" },
  { id: "handPropAutoGrip", labelKo: "손·소품 그립 제안 예제", labelEn: "Hand · Prop Grip Examples" },
  { id: "styleSpectrum", labelKo: "화풍·재질 비교 예제", labelEn: "Art Style · Material Examples" },
  { id: "dryMediaCrayonAudio", labelKo: "크레용·연필 질감과 소리", labelEn: "Crayon and Pencil Texture · Sound" },
  { id: "sixPhysicsBrushLab", labelKo: "브러시 물리 모형 비교", labelEn: "Brush Physics Model Comparison" },
  { id: "papercraftUnfold", labelKo: "페이퍼크래프트 전개도와 접힘 미리보기", labelEn: "Papercraft Dieline and Fold Preview" },
  { id: "proceduralAssetSynth", labelKo: "절차적 소재 미리보기", labelEn: "Procedural Asset Preview" },
  { id: "parametricSketch", labelKo: "아틀리에 솔리드 CAD · 파라메트릭 도면", labelEn: "Atelier Solid CAD · Parametric Drawing" },
  { id: "sfxHarmonizerFlipbook", labelKo: "효과음 베지어 · 3D→2D 조화 · 플립북", labelEn: "SFX Bezier · 3D→2D Harmonizer · Flipbook" },
  { id: "visualAiSuites", labelKo: "비주얼 AI 4대 크리에이티브 스위트", labelEn: "Visual AI 4-Suite Creative Lab" },
  { id: "vectorStrokeEditor", labelKo: "벡터 스트로크 선폭·붓끝 편집기", labelEn: "Vector Stroke Width & Tip Editor" },
];

const CSP3D_PINNED_TABS: readonly Csp3dTabId[] = [
  "puppet",
  "surface3d",
  "hand3d",
  "watermark",
  "koreanLettering",
  "parametricSketch",
];

const STUDIO_CRAFT_VISUAL_CARDS: readonly {
  readonly id: string;
  readonly src: string;
  readonly titleKo: string;
  readonly titleEn: string;
}[] = [
  { id: "relight", src: "/assets/atelier/studio-craft/studio-relight-triptych.webp", titleKo: "비파괴 3층 리라이트", titleEn: "3-Layer Relight" },
  { id: "breakout", src: "/assets/atelier/studio-craft/studio-panel-breakout.webp", titleKo: "컷 밖 돌파 마스킹", titleEn: "Out-of-Panel Breakout" },
  { id: "goods", src: "/assets/atelier/studio-craft/studio-goods-standee.webp", titleKo: "굿즈·아크릴 칼선", titleEn: "Goods Die-Cut" },
  { id: "scroll", src: "/assets/atelier/studio-craft/studio-storyboard-scroll.webp", titleKo: "9:16 스크롤 콘티", titleEn: "9:16 Scroll Storyboard" },
  { id: "height", src: "/assets/atelier/studio-craft/craft-height-turntable.webp", titleKo: "cm 키 비율 자동 맞춤", titleEn: "Metric Height Scale" },
  { id: "watercolor", src: "/assets/atelier/studio-craft/craft-gravity-watercolor.webp", titleKo: "기울기 중력 수채화", titleEn: "Tilt Gravity Watercolor" },
  { id: "watch", src: "/assets/atelier/studio-craft/craft-smartwatch-dial.webp", titleKo: "스마트워치 크라운 다이얼", titleEn: "SmartWatch Dial" },
  { id: "lt", src: "/assets/atelier/studio-craft/craft-lt-courtyard-tone.webp", titleKo: "3D LT 선화·스크린톤", titleEn: "3D LT Line & Screentone" },
];

function Csp3dIcon({ id }: { readonly id: Csp3dTabId }) {
  switch (id) {
    case "parametricSketch":
      return <Box size={15} aria-hidden="true" />;
    case "proceduralAssetSynth":
      return <Palette size={15} aria-hidden="true" />;
    case "dryMediaCrayonAudio":
      return <Pencil size={15} aria-hidden="true" />;
    case "sixPhysicsBrushLab":
      return <FlaskConical size={15} aria-hidden="true" />;
    case "papercraftUnfold":
      return <Box size={15} aria-hidden="true" />;
    case "styleSpectrum":
      return <Palette size={15} aria-hidden="true" />;
    case "handPropAutoGrip":
      return <Hand size={15} aria-hidden="true" />;
    case "cameraFramingAdv":
      return <Camera size={15} aria-hidden="true" />;
    case "sceneLightingAdv":
      return <Sun size={15} aria-hidden="true" />;
    case "editorialMoodboard":
      return <Palette size={15} aria-hidden="true" />;
    case "charExprAdvisor":
      return <Smile size={15} aria-hidden="true" />;
    case "characterBible":
      return <Hand size={15} aria-hidden="true" />;
    case "lightingRig3d":
      return <Sunrise size={15} aria-hidden="true" />;
    case "actionFxLab":
      return <Zap size={15} aria-hidden="true" />;
    case "puppet":
      return <Move size={15} aria-hidden="true" />;
    case "surface3d":
      return <Brush size={15} aria-hidden="true" />;
    case "hand3d":
      return <Hand size={15} aria-hidden="true" />;
    case "watermark":
      return <ShieldCheck size={15} aria-hidden="true" />;
    case "commercialPro":
      return <Layers size={15} aria-hidden="true" />;
    case "stylePipelinePreview":
      return <Palette size={15} aria-hidden="true" />;
    case "opticalFilterPreview":
      return <Sun size={15} aria-hidden="true" />;
    case "solidCadPreview":
      return <Box size={15} aria-hidden="true" />;
    case "castDesignPreview":
      return <Smile size={15} aria-hidden="true" />;
    case "charlabCsp":
      return <Watch size={15} aria-hidden="true" />;
    case "p3ColorLight":
      return <Sun size={15} aria-hidden="true" />;
    case "koreanLettering":
      return <Brush size={15} aria-hidden="true" />;
    case "neuralUpscale":
      return <Wand2 size={15} aria-hidden="true" />;
    case "sfxHarmonizerFlipbook":
      return <Zap size={15} aria-hidden="true" />;
    case "visualAiSuites":
      return <Wand2 size={15} aria-hidden="true" />;
    case "vectorStrokeEditor":
      return <Pencil size={15} aria-hidden="true" />;
  }
}

export function Csp3dUpgradeHubPanel() {
  const lang = useI18n((state) => state.lang);
  const isEn = lang === "en";
  const baseId = useId();
  const [active, setActive] = useState<Csp3dTabId>("puppet");
  const [sculptDiag, setSculptDiag] = useState<string | null>(null);
  const [sculptDiagBusy, setSculptDiagBusy] = useState(false);

  const runSculptDeformDiag = async () => {
    setSculptDiagBusy(true);
    try {
      const { runSculptDeformDiagnosticsSummary } = await loadThreeDCharacterPack();
      setSculptDiag(runSculptDeformDiagnosticsSummary());
    } finally {
      setSculptDiagBusy(false);
    }
  };

  return (
    <section
      className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-3"
      aria-label={isEn ? "Pro Drawing and High-Craft 3D Workbench Hub" : "프로 작화·3D 워크벤치 및 고품질 3D 커스텀 허브"}
      data-testid="csp-3d-upgrade-hub-panel"
    >
      <StudioHubCalmTabNavigator
        baseId={baseId}
        ariaLabel={isEn ? "Pro Drawing and 3D customizer engines" : "프로 작화·3D 커스텀 엔진 선택"}
        tabs={CSP3D_TABS}
        pinnedIds={CSP3D_PINNED_TABS}
        activeId={active}
        onSelect={setActive}
        renderIcon={(id) => <Csp3dIcon id={id} />}
        isEn={isEn}
        searchPlaceholderKo="퍼펫, 3D 손, 조판, 조명, 브러시, 아틀리에 솔리드 CAD 등으로 검색…"
        searchPlaceholderEn="Search puppet, 3D hand, lettering, lighting, Atelier Solid CAD…"
      />

      <div id={`${baseId}-panel-${active}`} role="tabpanel" aria-labelledby={`${baseId}-tab-${active}`}>
        <Suspense
          fallback={
            <p className="p-4 text-xs text-fg-2">
              {isEn ? "Loading Pro Drawing & 3D studio engine..." : "프로 작화·3D 스튜디오 엔진을 불러오는 중이에요…"}
            </p>
          }
        >
          {active === "puppet" ? <LazyPuppetWarpStudioPanel /> : null}
          {active === "surface3d" ? <LazyModel3dSurfacePaintPanel /> : null}
          {active === "hand3d" ? <LazyModel3dHandCustomizerPanel /> : null}
          {active === "watermark" ? <LazyCspWatermarkVelocityPanel /> : null}
          {active === "commercialPro" ? <LazyProCommercialPanel /> : null}
          {active === "charlabCsp" ? <LazyCharlabCspSurpassPanel /> : null}
          {active === "castDesignPreview" ? <LazyStudioAtelierCastPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "opticalFilterPreview" ? <LazyStudioAtelierOpticalFilterPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "stylePipelinePreview" ? <LazyStudioAtelierStyleOndevicePanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "solidCadPreview" ? <LazyStudioAtelierSolidCadProPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "p3ColorLight" ? <LazyP3ColorLightingPanel /> : null}
          {active === "neuralUpscale" ? <LazyNeuralUpscaleTexturesPanel /> : null}
          {active === "koreanLettering" ? <LazyKoreanLetteringPanel /> : null}
          {active === "lightingRig3d" ? <LazyStudio3dLightingRigPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "actionFxLab" ? <LazyStudioActionFxLabPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "characterBible" ? <LazyCharacterBiblePanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "editorialMoodboard" ? <LazyStudioEditorialMoodboardPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "charExprAdvisor" ? <LazyStudioCharExpressionPoseAdvisorPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "sceneLightingAdv" ? <LazyStudioSceneLightingAdvisorPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "cameraFramingAdv" ? <LazyStudioCameraFramingCoachPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "handPropAutoGrip" ? <LazyStudioHandPropAutoGripPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "styleSpectrum" ? <LazyStudioStyleSpectrumGuardianPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "dryMediaCrayonAudio" ? <LazyStudioDryMediaCrayonAudioPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "sixPhysicsBrushLab" ? <LazyStudioSixPhysicsBrushLabPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "papercraftUnfold" ? <LazyStudioPapercraftUnfoldPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "proceduralAssetSynth" ? <LazyStudioProceduralAssetSynthPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "parametricSketch" ? <LazyStudioShapr3dCadPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "sfxHarmonizerFlipbook" ? <LazyStudioSfxHarmonizerFlipbookPanel /> : null}
          {active === "visualAiSuites" ? <LazyStudioVisualAi4SuitesPanel /> : null}
          {active === "vectorStrokeEditor" ? <LazyVectorStrokeEditorBridge /> : null}
        </Suspense>
      </div>

      <details className="rounded-xl border border-line bg-panel p-2.5">
        <summary className="flex min-h-11 cursor-pointer list-none items-center select-none text-xs font-semibold text-fg [word-break:keep-all]">
          {isEn ? "3D Sculpt Stroke & Weighted Deformation Worker Check" : "3D 스컬프트 스트로크 · 가중치 변형 워커 진단"}
        </summary>
        <div className="mt-2 space-y-2 border-t border-line pt-2.5">
          <button
            type="button"
            disabled={sculptDiagBusy}
            onClick={() => void runSculptDeformDiag()}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent hover:text-accent disabled:opacity-50"
          >
            {sculptDiagBusy ? (isEn ? "Checking..." : "진단 중…") : (isEn ? "Run Sculpt & Deform Check" : "스컬프트 · 변형 워커 점검 실행")}
          </button>
          {sculptDiag ? <p role="status" className="text-xs tabular-nums text-fg-2">{sculptDiag}</p> : null}
        </div>
      </details>

      <details className="rounded-xl border border-line bg-panel p-2.5">
        <summary className="flex min-h-11 cursor-pointer list-none items-center select-none text-xs font-semibold text-fg [word-break:keep-all]">
          {isEn
            ? `Atelier Craft & Commercial Studio Visual Gallery (${STUDIO_CRAFT_VISUAL_CARDS.length})`
            : `상업 연재·크래프트 아틀리에 비주얼 카드 (${STUDIO_CRAFT_VISUAL_CARDS.length}종)`}
        </summary>
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STUDIO_CRAFT_VISUAL_CARDS.map((card) => (
            <figure
              key={card.id}
              className="overflow-hidden rounded-lg border border-line bg-card"
            >
              <img
                src={card.src}
                alt={isEn ? card.titleEn : card.titleKo}
                loading="lazy"
                decoding="async"
                className="aspect-square w-full object-cover outline-1 -outline-offset-1 outline-line"
              />
              <figcaption className="px-2 py-1.5 text-xs font-medium text-fg-2 [word-break:keep-all]">
                {isEn ? card.titleEn : card.titleKo}
              </figcaption>
            </figure>
          ))}
        </div>
      </details>
    </section>
  );
}
