import { CheckCircle2, Clapperboard, GitBranch, Globe2, LayoutList, MapPin, MessageSquareText, Music, Palette, ScanSearch, SlidersHorizontal } from "lucide-react";
import { lazy, Suspense, useId, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";

import { StudioHubCalmTabNavigator } from "./StudioHubCalmTabNavigator";

const LazyAutoQaPixelScannerPanel = lazy(() =>
  import("../auto-qa-pixel-engine/AutoQaPixelScannerPanel").then((m) => ({
    default: m.AutoQaPixelScannerPanel,
  })),
);
const loadAutoQaCollabPack = () => import("./auto-qa-collab-panels-pack");
const LazyAutoQaLayoutSpecPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.AutoQaLayoutSpecPanel })));
const LazyAutoQaContinuityPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.AutoQaContinuityPanel })));
const LazyCollabSignoffHubPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.CollabSignoffHubPanel })));
const LazyStorySimulpubPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioStorySimulpubPanel })));
const LazyVirtualSpaceLivingPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioVirtualSpaceLivingPanel })));
const LazyRenderFarmVcsPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioRenderFarmVcsPanel })));
const LazyMovingtoonReelsPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioMovingtoonReelsPanel })));
const LazyCinematographyPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioCinematographyDirectorPanel })));
const LazyColorScriptPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioColorScriptLabPanel })));
const LazyPanelRhythmPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioWebtoonPanelRhythmPanel })));
const LazyMobileReaderPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioMobileReaderPreviewPanel })));
const LazyPacingThumbnailPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioEpisodePacingThumbnailPanel })));
const LazyStudioVisualPinReviewPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioVisualPinReviewPanel })));
const LazyStudioWebtoonAudioCuePanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioWebtoonAudioCuePanel })));
const LazyStudioBalloonSfxProposerPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioBalloonSfxProposerPanel })));
const LazyStudioModelSheetDriftCoachPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioModelSheetDriftCoachPanel })));
const LazyStudioOneLineOrchestratorPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioOneLineOrchestratorPanel })));
const LazyStudioScrollPacingComposerPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioScrollPacingComposerPanel })));
const LazyStudioDistributedCrdtSyncPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioDistributedCrdtSyncPanel })));
const LazyStudioHumanInkLedgerPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioHumanInkLedgerPanel })));
const LazyStudioShaderPrewarmWebCodecsPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioShaderPrewarmWebCodecsPanel })));
const LazyStudioLoomOfflineCollabPanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioLoomOfflineCollabPanel })));
const LazyStudioAiQaCompliancePanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioAiQaCompliancePanel })));
const LazyStudioWebRtcMirrorAndVoicePanel = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioWebRtcMirrorAndVoicePanel })));
const LazyStudioLiveLayerSeatDivisionBench = lazy(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioLiveLayerSeatDivisionBench })));

type QaHubTabId =
  | "loomOfflinePreview"
  | "pixel"
  | "layout"
  | "continuity"
  | "signoff"
  | "storySimulpub"
  | "virtualLiving"
  | "renderFarmVcs"
  | "movingtoonReels"
  | "cinematography"
  | "colorScript"
  | "panelRhythm"
  | "mobileReader"
  | "pacingThumbnail"
  | "visualPinReview"
  | "audioCueDirector"
  | "balloonSfxProposer"
  | "modelSheetDrift"
  | "oneLineOrchestrator"
  | "scrollPacing"
  | "distributedTileSync"
  | "humanInkLedger"
  | "shaderWebCodecs"
  | "aiQaCompliance"
  | "webrtcMirrorVoice"
  | "liveLayerSeatDivision";

const RHYTHM_FOLEY_VISUAL_CARDS: readonly {
  readonly id: string;
  readonly src: string;
  readonly titleKo: string;
  readonly titleEn: string;
}[] = [
  { id: "lighttableConti", src: "/assets/atelier/rhythm-foley/rhythm-lighttable-conti.webp", titleKo: "세로 콘티 라이트테이블", titleEn: "Vertical Conti Light-Table" },
  { id: "gpenScreentone", src: "/assets/atelier/rhythm-foley/rhythm-gpen-screentone.webp", titleKo: "G펜·스크린톤 컷 연출", titleEn: "G-Pen & Screentone Craft" },
  { id: "seoulShadowbox", src: "/assets/atelier/rhythm-foley/rhythm-seoul-shadowbox.webp", titleKo: "서울 야경 사선 컷 디오라마", titleEn: "Seoul Rooftop Panel Diorama" },
  { id: "colorAccordion", src: "/assets/atelier/rhythm-foley/rhythm-color-accordion.webp", titleKo: "회차 컬러 스크립트 화첩", titleEn: "Episode Color-Script Folio" },
  { id: "gpenMacro", src: "/assets/atelier/rhythm-foley/foley-gpen-paper-macro.webp", titleKo: "스틸 펜촉·켄트지 마찰음", titleEn: "Steel Nib & Kent Acoustics" },
  { id: "rainyAtelier", src: "/assets/atelier/rhythm-foley/foley-rainy-atelier-lamp.webp", titleKo: "비 오는 밤 화실 앰비언스", titleEn: "Rainy Night Atelier Ambience" },
  { id: "hanokStudy", src: "/assets/atelier/rhythm-foley/foley-hanok-inkstone-desk.webp", titleKo: "한옥 목재·먹물 서재 공간음", titleEn: "Hanok Wood & Inkstone Study" },
  { id: "brassVuConsole", src: "/assets/atelier/rhythm-foley/foley-brass-vu-console.webp", titleKo: "황동 VU 미터·집중 타이머", titleEn: "Brass VU & Focus Console" },
];

const QA_HUB_TABS: readonly {
  readonly id: QaHubTabId;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { id: "pixel", labelKo: "픽셀 구멍·붉은펜 재검수·2D↔3D", labelEn: "Pixel Scan · Redline Reverify · 2D/3D" },
  { id: "layout", labelKo: "스마트 안전분할·360px·다국어·0-Defect", labelEn: "Safe-Slice · 360px · i18n · 0-Defect" },
  { id: "continuity", labelKo: "컬러 스크립트·설정집 대조", labelEn: "Color Script · Bible Checker" },
  { id: "signoff", labelKo: "7단계 결재선·부분승인·블라인드·SLA", labelEn: "7-Stage Signoff · Blind Link · SLA" },
  { id: "storySimulpub", labelKo: "인과·리플로우·무결성 예제", labelEn: "Causality · Reflow · Integrity Examples" },
  { id: "virtualLiving", labelKo: "방·아바타·분위기 물리 예제", labelEn: "Room · Avatar · Atmosphere Examples" },
  { id: "renderFarmVcs", labelKo: "렌더 일정·컷 병합 메모리 예제", labelEn: "Render Scheduling · Cut Merge Memory Examples" },
  { id: "movingtoonReels", labelKo: "무빙툰 좌표·비트·자막 문자열 예제", labelEn: "Moving-Toon Coordinates · Beats · Subtitle Examples" },
  { id: "cinematography", labelKo: "카메라 투영·시선 동선 예제", labelEn: "Camera Projection · Eye-Flow Examples" },
  { id: "colorScript", labelKo: "색상 대비·색각 변환 예제", labelEn: "Color Contrast · Vision Simulation Examples" },
  { id: "panelRhythm", labelKo: "컷 높이·여백·읽기 호흡 예제", labelEn: "Panel Size · Gutter · Rhythm Examples" },
  { id: "mobileReader", labelKo: "모바일 크기·독서 가독성 예제", labelEn: "Mobile Size · Reading Legibility Examples" },
  { id: "pacingThumbnail", labelKo: "컷 호흡·썸네일 수치 예제", labelEn: "Panel Rhythm · Thumbnail Metric Examples" },
  { id: "visualPinReview", labelKo: "핀·검수 메모 예제", labelEn: "Pin · Review Note Examples" },
  { id: "audioCueDirector", labelKo: "대사·배경음·효과음 큐 예제", labelEn: "Dialogue · Music · Sound Cue Examples" },
  { id: "balloonSfxProposer", labelKo: "말풍선·효과음 배치 예제", labelEn: "Balloon · Sound Effect Placement Examples" },
  { id: "modelSheetDrift", labelKo: "컷별 설정집 대조 예제", labelEn: "Cut-by-Cut Model Sheet Examples" },
  { id: "oneLineOrchestrator", labelKo: "한 줄 연출 예제", labelEn: "One-Line Direction Examples" },
  { id: "scrollPacing", labelKo: "스크롤 컷 호흡 예제", labelEn: "Scroll Pacing Examples" },
  { id: "distributedTileSync", labelKo: "협업 드로잉 타일 동기화·병합 예제", labelEn: "Collaborative Drawing Tile Sync & Merge Examples" },
  { id: "loomOfflinePreview", labelKo: "오프라인 복구와 협업 예제", labelEn: "Offline Recovery and Collaboration Example" },
  { id: "humanInkLedger", labelKo: "작화 출처 원장 예제", labelEn: "Stroke Provenance Ledger Examples" },
  { id: "shaderWebCodecs", labelKo: "셰이더 준비·영상 인코딩 계획", labelEn: "Shader Preparation and Video Encoding Plans" },
  { id: "aiQaCompliance", labelKo: "7대 AI 검수 · 글로벌 심의 컴플라이언스", labelEn: "7-Axis AI QA & Global Compliance" },
  { id: "webrtcMirrorVoice", labelKo: "WebRTC 라이브 미러 · 음성 연출 디렉터", labelEn: "WebRTC Live Mirror & Voice Director" },
  { id: "liveLayerSeatDivision", labelKo: "실시간 레이어 좌석 분업 벤치", labelEn: "Live Layer Seat Division Bench" },
];

const QA_HUB_PINNED_TABS: readonly QaHubTabId[] = [
  "pixel",
  "layout",
  "continuity",
  "signoff",
  "mobileReader",
  "distributedTileSync",
];

function QaHubIcon({ id }: { readonly id: QaHubTabId }) {
  switch (id) {
    case "shaderWebCodecs":
      return <Clapperboard size={15} aria-hidden="true" />;
    case "humanInkLedger":
      return <GitBranch size={15} aria-hidden="true" />;
    case "loomOfflinePreview":
      return <GitBranch size={15} aria-hidden="true" />;
    case "distributedTileSync":
      return <GitBranch size={15} aria-hidden="true" />;
    case "scrollPacing":
      return <LayoutList size={15} aria-hidden="true" />;
    case "oneLineOrchestrator":
      return <MessageSquareText size={15} aria-hidden="true" />;
    case "modelSheetDrift":
      return <ScanSearch size={15} aria-hidden="true" />;
    case "balloonSfxProposer":
      return <MessageSquareText size={15} aria-hidden="true" />;
    case "visualPinReview":
      return <MapPin size={15} aria-hidden="true" />;
    case "audioCueDirector":
      return <Music size={15} aria-hidden="true" />;
    case "mobileReader":
      return <LayoutList size={15} aria-hidden="true" />;
    case "pacingThumbnail":
      return <Clapperboard size={15} aria-hidden="true" />;
    case "panelRhythm":
      return <LayoutList size={15} aria-hidden="true" />;
    case "pixel":
      return <ScanSearch size={15} aria-hidden="true" />;
    case "layout":
      return <LayoutList size={15} aria-hidden="true" />;
    case "continuity":
      return <Palette size={15} aria-hidden="true" />;
    case "signoff":
      return <CheckCircle2 size={15} aria-hidden="true" />;
    case "storySimulpub":
      return <Globe2 size={15} aria-hidden="true" />;
    case "virtualLiving":
      return <SlidersHorizontal size={15} aria-hidden="true" />;
    case "renderFarmVcs":
      return <GitBranch size={15} aria-hidden="true" />;
    case "cinematography":
      return <Clapperboard size={15} aria-hidden="true" />;
    case "colorScript":
      return <Palette size={15} aria-hidden="true" />;
    case "movingtoonReels":
      return <Clapperboard size={15} aria-hidden="true" />;
    case "aiQaCompliance":
      return <CheckCircle2 size={15} aria-hidden="true" />;
    case "webrtcMirrorVoice":
      return <Music size={15} aria-hidden="true" />;
    case "liveLayerSeatDivision":
      return <GitBranch size={15} aria-hidden="true" />;
  }
}

export function AutoQaCollabHubPanel() {
  const lang = useI18n((state) => state.lang);
  const isEn = lang === "en";
  const baseId = useId();
  const [active, setActive] = useState<QaHubTabId>("pixel");

  return (
    <section
      className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-3"
      aria-label={isEn ? "Automated QA and Collaborative Signoff Hub" : "자동 검수 10종 및 사람 협업 결재 허브"}
      data-testid="auto-qa-collab-hub-panel"
    >
      <StudioHubCalmTabNavigator
        baseId={baseId}
        ariaLabel={isEn ? "QA and review engines" : "자동·협업 검수 엔진 선택"}
        tabs={QA_HUB_TABS}
        pinnedIds={QA_HUB_PINNED_TABS}
        activeId={active}
        onSelect={setActive}
        renderIcon={(id) => <QaHubIcon id={id} />}
        isEn={isEn}
        searchPlaceholderKo="픽셀 검수, 결재, 360px, 설정집, 말풍선, 협업 드로잉 등으로 검색…"
        searchPlaceholderEn="Search pixel QA, signoff, 360px, bible, balloon, collaborative drawing…"
      />

      <div id={`${baseId}-panel-${active}`} role="tabpanel" aria-labelledby={`${baseId}-tab-${active}`}>
        <Suspense
          fallback={
            <p className="p-4 text-xs text-fg-2">
              {isEn ? "Loading QA & collaborative review engine..." : "자동·협업 검수 엔진을 불러오는 중입니다…"}
            </p>
          }
        >
          {active === "pixel" ? <LazyAutoQaPixelScannerPanel /> : null}
          {active === "layout" ? <LazyAutoQaLayoutSpecPanel /> : null}
          {active === "continuity" ? <LazyAutoQaContinuityPanel /> : null}
          {active === "signoff" ? <LazyCollabSignoffHubPanel /> : null}
          {active === "storySimulpub" ? <LazyStorySimulpubPanel /> : null}
          {active === "virtualLiving" ? <LazyVirtualSpaceLivingPanel /> : null}
          {active === "renderFarmVcs" ? <LazyRenderFarmVcsPanel /> : null}
          {active === "movingtoonReels" ? <LazyMovingtoonReelsPanel /> : null}
          {active === "cinematography" ? <LazyCinematographyPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "colorScript" ? <LazyColorScriptPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "panelRhythm" ? <LazyPanelRhythmPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "mobileReader" ? <LazyMobileReaderPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "pacingThumbnail" ? <LazyPacingThumbnailPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "visualPinReview" ? <LazyStudioVisualPinReviewPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "audioCueDirector" ? <LazyStudioWebtoonAudioCuePanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "balloonSfxProposer" ? <LazyStudioBalloonSfxProposerPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "modelSheetDrift" ? <LazyStudioModelSheetDriftCoachPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "oneLineOrchestrator" ? <LazyStudioOneLineOrchestratorPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "scrollPacing" ? <LazyStudioScrollPacingComposerPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "distributedTileSync" ? <LazyStudioDistributedCrdtSyncPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "loomOfflinePreview" ? <LazyStudioLoomOfflineCollabPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "humanInkLedger" ? <LazyStudioHumanInkLedgerPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "shaderWebCodecs" ? <LazyStudioShaderPrewarmWebCodecsPanel locale={isEn ? "en" : "ko"} /> : null}
          {active === "aiQaCompliance" ? <LazyStudioAiQaCompliancePanel /> : null}
          {active === "webrtcMirrorVoice" ? <LazyStudioWebRtcMirrorAndVoicePanel /> : null}
          {active === "liveLayerSeatDivision" ? <LazyStudioLiveLayerSeatDivisionBench /> : null}
        </Suspense>
      </div>
      <details className="rounded-xl border border-line bg-panel p-2.5">
        <summary className="flex min-h-11 cursor-pointer list-none items-center select-none text-xs font-semibold text-fg [word-break:keep-all]">
          {isEn
            ? `Storyboard Rhythm & Analog Foley Atelier Cards (${RHYTHM_FOLEY_VISUAL_CARDS.length})`
            : `세로 컷 리듬·화실 사운드 아틀리에 비주얼 카드 (${RHYTHM_FOLEY_VISUAL_CARDS.length}종)`}
        </summary>
        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RHYTHM_FOLEY_VISUAL_CARDS.map((card) => (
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
              <figcaption className="px-2 py-1.5 text-[11px] font-medium text-fg-2 [word-break:keep-all]">
                {isEn ? card.titleEn : card.titleKo}
              </figcaption>
            </figure>
          ))}
        </div>
      </details>
    </section>
  );
}
