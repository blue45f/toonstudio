import { CheckCircle2, Clapperboard, GitBranch, Globe2, LayoutList, MapPin, MessageSquareText, Music, Palette, ScanSearch, SlidersHorizontal } from "lucide-react";
import { Suspense, useId, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import type {
  OneLineOrchestratorSession,
  ResolvedOrchestratorView,
} from "../oneline-multi-advisor-chain/oneline-orchestrator-engine";
import { StudioHubCalmTabNavigator } from "./StudioHubCalmTabNavigator";

const LazyAutoQaPixelScannerPanel = lazyRetry(
  () => import("../auto-qa-pixel-engine/AutoQaPixelScannerPanel").then((m) => ({ default: m.AutoQaPixelScannerPanel })),
  "AutoQaPixelScannerPanel",
);
const loadAutoQaCollabPack = () => import("./auto-qa-collab-panels-pack");
const LazyAutoQaLayoutSpecPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.AutoQaLayoutSpecPanel })), "AutoQaLayoutSpecPanel");
const LazyAutoQaContinuityPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.AutoQaContinuityPanel })), "AutoQaContinuityPanel");
const LazyCollabSignoffHubPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.CollabSignoffHubPanel })), "CollabSignoffHubPanel");
const LazyStorySimulpubPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioStorySimulpubPanel })), "StudioStorySimulpubPanel");
const LazyVirtualSpaceLivingPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioVirtualSpaceLivingPanel })), "StudioVirtualSpaceLivingPanel");
const LazyRenderFarmVcsPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioRenderFarmVcsPanel })), "StudioRenderFarmVcsPanel");
const LazyMovingtoonReelsPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioMovingtoonReelsPanel })), "StudioMovingtoonReelsPanel");
const LazyCinematographyPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioCinematographyDirectorPanel })), "StudioCinematographyDirectorPanel");
const LazyColorScriptPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioColorScriptLabPanel })), "StudioColorScriptLabPanel");
const LazyPanelRhythmPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioWebtoonPanelRhythmPanel })), "StudioWebtoonPanelRhythmPanel");
const LazyMobileReaderPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioMobileReaderPreviewPanel })), "StudioMobileReaderPreviewPanel");
const LazyPacingThumbnailPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioEpisodePacingThumbnailPanel })), "StudioEpisodePacingThumbnailPanel");
const LazyStudioVisualPinReviewPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioVisualPinReviewPanel })), "StudioVisualPinReviewPanel");
const LazyStudioWebtoonAudioCuePanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioWebtoonAudioCuePanel })), "StudioWebtoonAudioCuePanel");
const LazyStudioBalloonSfxProposerPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioBalloonSfxProposerPanel })), "StudioBalloonSfxProposerPanel");
const LazyStudioModelSheetDriftCoachPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioModelSheetDriftCoachPanel })), "StudioModelSheetDriftCoachPanel");
const LazyStudioOneLineOrchestratorPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioOneLineOrchestratorPanel })), "StudioOneLineOrchestratorPanel");
const LazyStudioScrollPacingComposerPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioScrollPacingComposerPanel })), "StudioScrollPacingComposerPanel");
const LazyStudioDistributedCrdtSyncPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioDistributedCrdtSyncPanel })), "StudioDistributedCrdtSyncPanel");
const LazyStudioHumanInkLedgerPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioHumanInkLedgerPanel })), "StudioHumanInkLedgerPanel");
const LazyStudioShaderPrewarmWebCodecsPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioShaderPrewarmWebCodecsPanel })), "StudioShaderPrewarmWebCodecsPanel");
const LazyStudioLoomOfflineCollabPanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioLoomOfflineCollabPanel })), "StudioLoomOfflineCollabPanel");
// 이 패널은 묶음과 다른 청크로 두고 여기서 한 번만 lazy로 감싼다(두 번 감싸면 화면 전체가 멈춘다).
const LazyStudioAiQaCompliancePanel = lazyRetry(
  () => import("../ai-qa-compliance/StudioAiQaCompliancePanel").then((m) => ({ default: m.StudioAiQaCompliancePanel })),
  "StudioAiQaCompliancePanel",
);
const LazyStudioWebRtcMirrorAndVoicePanel = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioWebRtcMirrorAndVoicePanel })), "StudioWebRtcMirrorAndVoicePanel");
const LazyStudioLiveLayerSeatDivisionBench = lazyRetry(() => loadAutoQaCollabPack().then((m) => ({ default: m.StudioLiveLayerSeatDivisionBench })), "StudioLiveLayerSeatDivisionBench");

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
  { id: "storySimulpub", labelKo: "인과·리플로우·연재 검수", labelEn: "Causality · Reflow · Serialization QA" },
  { id: "virtualLiving", labelKo: "작업실·아바타·분위기 연출", labelEn: "Room · Avatar · Atmosphere Staging" },
  { id: "renderFarmVcs", labelKo: "렌더 일정·컷 병합 관리", labelEn: "Render Scheduling · Cut Merge History" },
  { id: "movingtoonReels", labelKo: "무빙툰 좌표·비트·자막", labelEn: "Moving-Toon Coordinates · Beats · Subtitles" },
  { id: "cinematography", labelKo: "카메라 구도·시선 동선", labelEn: "Camera Projection · Eye-Flow Studio" },
  { id: "colorScript", labelKo: "색상 대비·색각 접근성", labelEn: "Color Contrast · Vision Simulation" },
  { id: "panelRhythm", labelKo: "컷 높이·여백·읽기 호흡", labelEn: "Panel Size · Gutter · Rhythm" },
  { id: "mobileReader", labelKo: "모바일 뷰·독서 가독성", labelEn: "Mobile View · Reading Legibility" },
  { id: "pacingThumbnail", labelKo: "컷 호흡·썸네일 점검", labelEn: "Panel Rhythm · Thumbnail Audit" },
  { id: "visualPinReview", labelKo: "핀 메모·시각 검수", labelEn: "Pin Notes · Visual Review" },
  { id: "audioCueDirector", labelKo: "대사·배경음·효과음 큐", labelEn: "Dialogue · Music · Sound Cues" },
  { id: "balloonSfxProposer", labelKo: "말풍선·효과음 자리 배치", labelEn: "Balloon · Sound Effect Placement" },
  { id: "modelSheetDrift", labelKo: "컷별 설정집 대조 검수", labelEn: "Cut-by-Cut Model Sheet Audit" },
  { id: "oneLineOrchestrator", labelKo: "4대 원라인 연출·적용", labelEn: "One-Line Director Apply" },
  { id: "scrollPacing", labelKo: "스크롤 컷 호흡 조율", labelEn: "Scroll Pacing Composer" },
  { id: "distributedTileSync", labelKo: "협업 드로잉 타일 동기화·병합", labelEn: "Collaborative Drawing Tile Sync & Merge" },
  { id: "loomOfflinePreview", labelKo: "오프라인 복구·협업 동기화", labelEn: "Offline Recovery & Collaboration" },
  { id: "humanInkLedger", labelKo: "작화 출처·이력 원장", labelEn: "Stroke Provenance Ledger" },
  { id: "shaderWebCodecs", labelKo: "셰이더 준비·영상 인코딩 계획", labelEn: "Shader Preparation and Video Encoding Plans" },
  { id: "aiQaCompliance", labelKo: "대사 검수 · 검수 예시 7종", labelEn: "Dialogue Check · 7 Review Examples" },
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
  const [directorHandoff, setDirectorHandoff] = useState<{
    readonly recipeLabelKo: string;
    readonly recipeLabelEn: string;
    readonly status: OneLineOrchestratorSession["status"];
    readonly appliedSlotCount: number;
    readonly shotSummary: string;
    readonly balloonSummary: string;
    readonly sfxText: string;
    readonly exportedJson: string | null;
  } | null>(null);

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
          {active === "oneLineOrchestrator" ? (
            <div className="flex flex-col gap-3">
              <LazyStudioOneLineOrchestratorPanel
                locale={isEn ? "en" : "ko"}
                onApplyBundle={(view: ResolvedOrchestratorView, session: OneLineOrchestratorSession) => {
                  setDirectorHandoff((prev) => ({
                    recipeLabelKo: view.recipeLabelKo,
                    recipeLabelEn: view.recipeLabelEn,
                    status: session.status,
                    appliedSlotCount: session.appliedSlotCount,
                    shotSummary: `${view.camera.proposal.titleKo} · ${view.lighting.proposal.rig.keyLight.kelvin}K`,
                    balloonSummary: view.balloon.proposal.balloons.map((b) => `${b.speakerNameKo}: ${b.text}`).join(" / "),
                    sfxText: view.balloon.proposal.sfx.text,
                    exportedJson: prev?.exportedJson ?? null,
                  }));
                }}
                onExportJson={(text: string, session: OneLineOrchestratorSession) => {
                  setDirectorHandoff((prev) => ({
                    recipeLabelKo: prev?.recipeLabelKo ?? "4대 연출 번들 JSON",
                    recipeLabelEn: prev?.recipeLabelEn ?? "Unified bundle JSON",
                    status: session.status,
                    appliedSlotCount: session.appliedSlotCount,
                    shotSummary: prev?.shotSummary ?? (isEn ? "Exported orchestrator bundle" : "전달용 JSON 번들 생성됨"),
                    balloonSummary: prev?.balloonSummary ?? "",
                    sfxText: prev?.sfxText ?? "",
                    exportedJson: text,
                  }));
                }}
              />
              {directorHandoff ? (
                <section
                  data-testid="auto-qa-director-handoff-preview"
                  aria-live="polite"
                  className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 text-xs text-fg"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-sm font-semibold [word-break:keep-all]">
                      {isEn
                        ? `Director Handoff Ready (${directorHandoff.appliedSlotCount}/4 applied · ${directorHandoff.recipeLabelEn})`
                        : `전달용 4대 연출 번들 확정 (${directorHandoff.appliedSlotCount}/4 적용 · ${directorHandoff.recipeLabelKo})`}
                    </strong>
                    <button
                      type="button"
                      className="min-h-11 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-fg-2 transition-colors duration-150 motion-reduce:transition-none hover:bg-panel"
                      onClick={() => setDirectorHandoff(null)}
                    >
                      {isEn ? "Clear Handoff Preview" : "전달 미리보기 비우기"}
                    </button>
                  </div>
                  <p className="text-fg-2 [word-break:keep-all]">
                    {isEn ? "Shot & Lighting:" : "카메라·조명:"} {directorHandoff.shotSummary}
                    {directorHandoff.sfxText ? ` · ${isEn ? "SFX" : "효과음"}: ${directorHandoff.sfxText}` : ""}
                  </p>
                  {directorHandoff.balloonSummary ? (
                    <p className="text-fg-2 [word-break:keep-all]">
                      {isEn ? "Dialogue Balloons:" : "대사·말풍선:"} {directorHandoff.balloonSummary}
                    </p>
                  ) : null}
                  {directorHandoff.exportedJson ? (
                    <pre
                      data-testid="auto-qa-director-handoff-json"
                      className="max-h-36 overflow-auto overscroll-contain rounded-lg border border-line bg-card p-2 text-[11px] leading-relaxed text-fg-2"
                    >
                      {directorHandoff.exportedJson}
                    </pre>
                  ) : null}
                </section>
              ) : null}
            </div>
          ) : null}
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
