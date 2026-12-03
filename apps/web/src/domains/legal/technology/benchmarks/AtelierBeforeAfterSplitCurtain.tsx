import {
  ArrowRight,
  CheckCircle2,
  Eye,
  GitCompareArrows,
  Layers,
  MapPin,
  SlidersHorizontal,
} from "lucide-react";
import { useState, type ReactElement } from "react";

import type { BenchmarkLocale } from "./benchmark-types";

import Link from "@/shared/navigation/router-link";

type InspectorMode = "split" | "onion" | "pins" | "subway";

interface DiffPinItem {
  readonly id: string;
  readonly number: number;
  readonly xPct: number;
  readonly yPct: number;
  readonly categoryKo: string;
  readonly categoryEn: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly beforeKo: string;
  readonly beforeEn: string;
  readonly afterKo: string;
  readonly afterEn: string;
  readonly severity: "pass" | "changed" | "guard";
}

interface SubwayStation {
  readonly id: string;
  readonly step: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly inputKo: string;
  readonly inputEn: string;
  readonly outputKo: string;
  readonly outputEn: string;
  readonly toolHref: string;
  readonly toolLabelKo: string;
  readonly toolLabelEn: string;
  readonly previewSrc: string;
  readonly previewAltKo: string;
  readonly previewAltEn: string;
}

const BEFORE_IMG = "/models/kwebtoon-hero/seoul-alley-vending-corner.png";
const AFTER_IMG = "/brand/atelier-editorial/city-of-gray-alley-panel.webp";

const AUTO_DIFF_PINS: readonly DiffPinItem[] = [
  {
    id: "pin-outline",
    number: 1,
    xPct: 28,
    yPct: 34,
    categoryKo: "3D → 선화 정합",
    categoryEn: "3D-to-Line Parity",
    titleKo: "건물 모서리·자판기 윤곽선 자동 추출",
    titleEn: "Auto-extracted building & vending edges",
    beforeKo: "v1: 수밀 3D 메쉬(Manifold 0) 기준 광원·원근만 배치",
    beforeEn: "v1: Watertight 3D mesh positioned with camera perspective",
    afterKo: "v2: 5패스 Sobel/Depth 윤곽선 + 펜선 강약 분리 레이어 적용",
    afterEn: "v2: 5-pass Sobel/Depth outlines split onto editable ink layer",
    severity: "changed",
  },
  {
    id: "pin-lighting",
    number: 2,
    xPct: 68,
    yPct: 28,
    categoryKo: "조명·색감 보정",
    categoryEn: "Lighting & Tone",
    titleKo: "노을→야간 골목 역광·림라이트 동기화",
    titleEn: "Sunset-to-night alley rim-light sync",
    beforeKo: "v1: 기본 중립 스튜디오 조명(명암 대비 낮음)",
    beforeEn: "v1: Neutral studio base light with flat contrast",
    afterKo: "v2: 야간 골목 조명 DNA + 그림자 컬러 보정 패스 적용",
    afterEn: "v2: Night alley lighting DNA + cast shadow tint pass applied",
    severity: "changed",
  },
  {
    id: "pin-safe-margin",
    number: 3,
    xPct: 52,
    yPct: 72,
    categoryKo: "식자 안전선 검수",
    categoryEn: "Lettering Safe Margin",
    titleKo: "모바일 800px 말풍선 여백·가독성 통과",
    titleEn: "Mobile 800px balloon margin verified",
    beforeKo: "v1: 하단 대사 배치 전 (안전선 미검증)",
    beforeEn: "v1: Pre-lettering frame (margins unchecked)",
    afterKo: "v2: 좌우 36px 안전선·대비 4.5:1+ 및 컷 경계 보호 통과",
    afterEn: "v2: Passed 36px margins, >= 4.5:1 contrast & cut-safe slice",
    severity: "pass",
  },
  {
    id: "pin-rights-bom",
    number: 4,
    xPct: 80,
    yPct: 76,
    categoryKo: "Rights BOM 권리 게이트",
    categoryEn: "Rights BOM Gate",
    titleKo: "상업 출고 권리·SHA-256 영수증 봉인",
    titleEn: "Commercial export rights & SHA-256 receipt",
    beforeKo: "v1: 에셋 출처·라이선스 수동 확인 필요",
    beforeEn: "v1: Manual license audit required",
    afterKo: "v2: 비상업(NC) 0건 · Rights BOM + SHA-256 검수 영수증 생성",
    afterEn: "v2: 0 NC assets · Rights BOM + SHA-256 receipt sealed",
    severity: "guard",
  },
];

const SUBWAY_STATIONS: readonly SubwayStation[] = [
  {
    id: "story",
    step: "01",
    titleKo: "기획·대본",
    titleEn: "Story & Script",
    inputKo: "한 줄 로그라인 · 캐릭터 바이블",
    inputEn: "1-line logline & character bible",
    outputKo: "4~8컷 대사·감정·3D 구도 패킷",
    outputEn: "4–8 cut script, emotion & 3D cue packet",
    toolHref: "/studio",
    toolLabelKo: "작가실·1클릭 자동완성 열기",
    toolLabelEn: "Open Writer Room",
    previewSrc: "/brand/atelier-editorial/story-world-gallery.webp",
    previewAltKo: "스토리 기획과 세계관 바이블 정리 화면",
    previewAltEn: "Story planning and worldbuilding bible stage",
  },
  {
    id: "bg3d",
    step: "02",
    titleKo: "3D 배경·포즈",
    titleEn: "3D Set & Pose",
    inputKo: ".glb / .skp / .vrm 에셋 · 14종 카메라",
    inputEn: ".glb / .skp / .vrm assets & 14 cameras",
    outputKo: "수밀 3D 구도 · 5패스 선화/명암 패스",
    outputEn: "Watertight 3D staging & 5-pass NPR layers",
    toolHref: "/studio/bg3d",
    toolLabelKo: "3D 배경 스튜디오 열기",
    toolLabelEn: "Open 3D Studio",
    previewSrc: BEFORE_IMG,
    previewAltKo: "서울 골목 자판기 수밀 3D 히어로 모델",
    previewAltEn: "Watertight Seoul alley vending corner 3D hero",
  },
  {
    id: "ink",
    step: "03",
    titleKo: "선화·밑색",
    titleEn: "Ink & Flatting",
    inputKo: "3D 투시 가이드 · 8폴더 표준 레이어",
    inputEn: "3D perspective guide & 8-folder layers",
    outputKo: "WASM64 SIMD 펜선 · 3존 클리핑 밑색",
    outputEn: "WASM64 SIMD lineart & 3-zone clipped flats",
    toolHref: "/studio",
    toolLabelKo: "2D 드로잉 캔버스 열기",
    toolLabelEn: "Open Drawing Canvas",
    previewSrc: "/brand/atelier-editorial/pipeline-three-stage-transform.webp",
    previewAltKo: "선화에서 밑색·완성 채색으로 이어지는 3단계 변환",
    previewAltEn: "Three-stage transform from ink to final color",
  },
  {
    id: "collab",
    step: "04",
    titleKo: "협업·소싱 광장",
    titleEn: "Collab & Plaza",
    inputKo: "어시스턴트 컷 배분 · 8개 언어 지시서",
    inputEn: "Assistant cut split & 8-language brief",
    outputKo: "표준 PSD 검수 · 3컷 트라이얼 통과",
    outputEn: "Standard PSD review & 3-cut trial pass",
    toolHref: "/collaborate?view=plaza",
    toolLabelKo: "글로벌 소싱 광장 입장",
    toolLabelEn: "Enter Global Plaza",
    previewSrc: "/brand/atelier-editorial/studio-live-collab-desk.webp",
    previewAltKo: "실시간 협업과 핀 피드백 작업 책상",
    previewAltEn: "Live collaborative review desk",
  },
  {
    id: "lettering",
    step: "05",
    titleKo: "식자·현지화",
    titleEn: "Lettering & L10n",
    inputKo: "UTF-8 BOM 대사표 CSV/JSON",
    inputEn: "UTF-8 BOM dialogue CSV/JSON",
    outputKo: "말풍선·SFX · EN/JA/TH 폭 검증 완료",
    outputEn: "Balloons, SFX & EN/JA/TH fit checked",
    toolHref: "/studio/toolchain",
    toolLabelKo: "대사표·현장 호환 열기",
    toolLabelEn: "Open CSV Exchange",
    previewSrc: AFTER_IMG,
    previewAltKo: "조명과 식자까지 마무리된 서울 골목 완성 컷",
    previewAltEn: "Completed Seoul alley webtoon panel",
  },
  {
    id: "delivery",
    step: "06",
    titleKo: "검수·납품",
    titleEn: "QA & Delivery",
    inputKo: "14일 마감 버퍼 · Rights BOM 검사",
    inputEn: "14-day deadline buffer & Rights BOM",
    outputKo: "컷 안전 슬라이스 · SHA-256 납품 영수증",
    outputEn: "Cut-safe slices & SHA-256 receipt",
    toolHref: "/studio/toolchain",
    toolLabelKo: "연재 병목·납품 작업대 열기",
    toolLabelEn: "Open Delivery Ops",
    previewSrc: "/brand/atelier-editorial/hero-sunlit-atelier.webp",
    previewAltKo: "최종 출고 준비가 끝난 아틀리에 작업실",
    previewAltEn: "Sunlit atelier ready for episode delivery",
  },
];

export interface AtelierBeforeAfterSplitCurtainProps {
  readonly locale: BenchmarkLocale;
  readonly className?: string;
}

/**
 * 4모드 스마트 버전 비교·자동 검수 핀 + 1컷 6역 지하철 노선도 스텝퍼.
 * Calm Atelier 종이 톤 위에서 텍스트 대신 눈으로 공정과 v1/v2 차이를 즉시 확인한다.
 */
export function AtelierBeforeAfterSplitCurtain({
  locale,
  className = "",
}: AtelierBeforeAfterSplitCurtainProps): ReactElement {
  const isEn = locale === "en";
  const [mode, setMode] = useState<InspectorMode>("split");
  const [splitPct, setSplitPct] = useState<number>(52);
  const [onionPct, setOnionPct] = useState<number>(55);
  const [activePinId, setActivePinId] = useState<string>(AUTO_DIFF_PINS[0].id);
  const [activeStationId, setActiveStationId] = useState<string>(SUBWAY_STATIONS[1].id);

  const activePin = AUTO_DIFF_PINS.find((pin) => pin.id === activePinId) ?? AUTO_DIFF_PINS[0];
  const activeStation =
    SUBWAY_STATIONS.find((station) => station.id === activeStationId) ?? SUBWAY_STATIONS[0];

  const modes: readonly { readonly id: InspectorMode; readonly labelKo: string; readonly labelEn: string }[] = [
    { id: "split", labelKo: "좌우 분할 커튼", labelEn: "Split Curtain" },
    { id: "onion", labelKo: "양파껍질 겹침", labelEn: "Onion Skin" },
    { id: "pins", labelKo: "자동 검수 핀 (4)", labelEn: "Auto QA Pins (4)" },
    { id: "subway", labelKo: "1컷 6역 노선도", labelEn: "1-Cut Journey Map" },
  ];

  return (
    <section
      data-testid="atelier-visual-diff-inspector"
      aria-labelledby="atelier-visual-diff-title"
      className={`rounded-[2rem] border border-line/75 bg-panel/80 p-5 text-fg shadow-sm [word-break:keep-all] sm:p-7 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <p className="inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.12em] text-accent uppercase">
            <GitCompareArrows className="size-4 shrink-0" aria-hidden="true" />
            {isEn ? "VISUAL VERSION DIFF & 1-CUT JOURNEY" : "시각 버전 비교 · 자동 검수 · 1컷 공정 노선도"}
          </p>
          <h2
            id="atelier-visual-diff-title"
            className="mt-2 font-display text-2xl font-black tracking-tight text-fg [text-wrap:balance] sm:text-3xl"
          >
            {isEn
              ? "Inspect v1 vs. v2 changes and walk one cut across 6 production stations"
              : "이전 버전(v1)과 완성본(v2) 차이를 눈으로 비교하고 1컷의 6단계 변신을 확인하세요"}
          </h2>
          <p className="mt-2 text-sm leading-7 text-fg-2">
            {isEn
              ? "Drag the curtain, blend onion-skin opacity, inspect automated QA pins, or click any station on the subway map to see exactly how inputs turn into publish-ready webtoon cuts."
              : "긴 매뉴얼 대신 좌우 분할 커튼·양파껍질 겹침·자동 검수 핀·6역 노선도로 3D 원형에서 완성 컷 납품까지의 변화를 한눈에 확인할 수 있습니다."}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={isEn ? "Visual inspector mode" : "시각 비교 모드 선택"}
          className="flex flex-wrap gap-1.5"
        >
          {modes.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={mode === item.id}
              data-testid={`visual-diff-mode-${item.id}`}
              onClick={() => setMode(item.id)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                mode === item.id
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg"
              }`}
            >
              {item.id === "split" ? <SlidersHorizontal className="size-3.5" aria-hidden="true" /> : null}
              {item.id === "onion" ? <Eye className="size-3.5" aria-hidden="true" /> : null}
              {item.id === "pins" ? <MapPin className="size-3.5" aria-hidden="true" /> : null}
              {item.id === "subway" ? <Layers className="size-3.5" aria-hidden="true" /> : null}
              <span>{isEn ? item.labelEn : item.labelKo}</span>
            </button>
          ))}
        </div>
      </div>

      {mode === "subway" ? (
        <div className="mt-6 space-y-5" data-testid="visual-diff-subway-view">
          <ol
            aria-label={isEn ? "6 production stations" : "1컷 6역 제작 노선도"}
            className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
          >
            {SUBWAY_STATIONS.map((station) => {
              const selected = station.id === activeStation.id;
              return (
                <li key={station.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    data-testid={`subway-station-${station.id}`}
                    onClick={() => setActiveStationId(station.id)}
                    className={`flex min-h-16 w-full flex-col items-start justify-between gap-1 rounded-2xl border p-3 text-left transition-colors ${
                      selected
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-fg"
                    }`}
                  >
                    <span className="font-mono text-[11px] font-bold tabular-nums opacity-80">
                      {isEn ? `STN ${station.step}` : `${station.step}역`}
                    </span>
                    <span className="text-xs font-bold text-fg">
                      {isEn ? station.titleEn : station.titleKo}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          <div className="grid gap-4 rounded-2xl border border-line/75 bg-card p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="overflow-hidden rounded-xl border border-line/70 bg-panel">
              <img
                src={activeStation.previewSrc}
                alt={isEn ? activeStation.previewAltEn : activeStation.previewAltKo}
                loading="lazy"
                decoding="async"
                className="aspect-[16/10] w-full object-cover"
              />
            </div>
            <div className="flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <span className="inline-flex items-center rounded-md border border-accent/35 bg-accent-soft px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-accent">
                  {isEn ? `Station ${activeStation.step}` : `${activeStation.step}역`} ·{" "}
                  {isEn ? activeStation.titleEn : activeStation.titleKo}
                </span>
                <dl className="space-y-2.5 text-xs">
                  <div className="rounded-xl border border-line/70 bg-panel/70 p-3">
                    <dt className="font-bold text-fg-3">{isEn ? "Input entering station" : "들어오는 작업물 (Input)"}</dt>
                    <dd className="mt-1 text-sm font-semibold text-fg">
                      {isEn ? activeStation.inputEn : activeStation.inputKo}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-good/35 bg-good/10 p-3">
                    <dt className="font-bold text-good">{isEn ? "Output leaving station" : "완성되어 나가는 결과물 (Output)"}</dt>
                    <dd className="mt-1 text-sm font-semibold text-fg">
                      {isEn ? activeStation.outputEn : activeStation.outputKo}
                    </dd>
                  </div>
                </dl>
              </div>
              <Link
                href={activeStation.toolHref}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-xs font-bold text-on-accent hover:opacity-90"
              >
                <span>{isEn ? activeStation.toolLabelEn : activeStation.toolLabelKo}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <div
              data-testid="visual-diff-stage"
              className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-line bg-card select-none"
            >
              {/* Base layer: v1 3D watertight hero */}
              <img
                src={BEFORE_IMG}
                alt={isEn ? "v1 watertight 3D Seoul alley background" : "v1 수밀 3D 서울 골목 배경 원형"}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 size-full object-cover"
              />

              {/* Overlay layer: v2 final webtoon cut */}
              <img
                src={AFTER_IMG}
                alt={isEn ? "v2 final toon-shaded webtoon panel" : "v2 5패스 툰·조명 완성 웹툰 컷"}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 size-full object-cover"
                style={
                  mode === "split"
                    ? { clipPath: `inset(0 0 0 ${splitPct}%)` }
                    : mode === "onion"
                      ? { opacity: onionPct / 100 }
                      : { opacity: 0.92 }
                }
              />

              {/* Split divider line */}
              {mode === "split" ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent shadow-sm"
                  style={{ left: `${splitPct}%` }}
                >
                  <span className="absolute top-1/2 left-1/2 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-accent bg-card text-accent shadow">
                    <GitCompareArrows className="size-4" />
                  </span>
                </div>
              ) : null}

              {/* Auto QA Diff Pins */}
              {mode === "pins"
                ? AUTO_DIFF_PINS.map((pin) => {
                    const selected = pin.id === activePin.id;
                    return (
                      <button
                        key={pin.id}
                        type="button"
                        data-testid={`diff-pin-btn-${pin.number}`}
                        aria-label={isEn ? `Inspect pin ${pin.number}: ${pin.titleEn}` : `${pin.number}번 검수 핀 보기: ${pin.titleKo}`}
                        aria-pressed={selected}
                        onClick={() => setActivePinId(pin.id)}
                        style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
                        className={`absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 font-mono text-xs font-black tabular-nums shadow-md transition-transform ${
                          selected
                            ? "scale-110 border-on-accent bg-accent text-on-accent"
                            : "border-accent bg-card text-accent hover:scale-105"
                        }`}
                      >
                        {pin.number}
                      </button>
                    );
                  })
                : null}

              {/* Corner badges */}
              <span className="pointer-events-none absolute top-3 left-3 rounded-lg border border-line bg-card/90 px-2.5 py-1 text-[11px] font-bold text-fg">
                {isEn ? "v1 · 3D Watertight Base" : "v1 · 3D 수밀 배경 원형"}
              </span>
              <span className="pointer-events-none absolute top-3 right-3 rounded-lg border border-accent/40 bg-card/90 px-2.5 py-1 text-[11px] font-bold text-accent">
                {isEn ? "v2 · Final Webtoon Cut" : "v2 · 완성 웹툰 연출 컷"}
              </span>
            </div>

            {mode === "split" ? (
              <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-card px-4 py-3 text-xs font-semibold text-fg">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="visual-diff-split-slider">
                    {isEn ? "Curtain split position (v1 ↔ v2)" : "분할 커튼 위치 조절 (v1 3D 원형 ↔ v2 완성 컷)"}
                  </label>
                  <span className="font-mono tabular-nums text-accent">{splitPct}%</span>
                </div>
                <input
                  id="visual-diff-split-slider"
                  type="range"
                  min={5}
                  max={95}
                  value={splitPct}
                  data-testid="visual-diff-split-slider"
                  onChange={(event) => setSplitPct(Number(event.target.value))}
                  className="h-11 w-full cursor-pointer accent-[var(--color-accent)]"
                />
              </div>
            ) : null}

            {mode === "onion" ? (
              <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-card px-4 py-3 text-xs font-semibold text-fg">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="visual-diff-onion-slider">
                    {isEn ? "Onion-skin v2 overlay opacity" : "양파껍질 겹침 투명도 (v2 오버레이)"}
                  </label>
                  <span className="font-mono tabular-nums text-accent">{onionPct}%</span>
                </div>
                <input
                  id="visual-diff-onion-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={onionPct}
                  data-testid="visual-diff-onion-slider"
                  onChange={(event) => setOnionPct(Number(event.target.value))}
                  className="h-11 w-full cursor-pointer accent-[var(--color-accent)]"
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-line/75 bg-card p-4">
            <div className="space-y-3">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                <CheckCircle2 className="size-4 shrink-0 text-good" aria-hidden="true" />
                <span>{isEn ? "Automated Version Diff & QA Summary" : "자동 버전 비교 · 검수 항목 요약"}</span>
              </h3>
              <ul className="space-y-2">
                {AUTO_DIFF_PINS.map((pin) => {
                  const selected = pin.id === activePin.id;
                  return (
                    <li key={pin.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setMode("pins");
                          setActivePinId(pin.id);
                        }}
                        className={`flex w-full flex-col gap-1 rounded-xl border p-3 text-left text-xs transition-colors ${
                          selected
                            ? "border-accent bg-accent-soft/70 text-fg"
                            : "border-line/75 bg-panel/60 text-fg-2 hover:border-accent/45"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-fg">
                            <span className="mr-1.5 font-mono text-accent">#{pin.number}</span>
                            {isEn ? pin.titleEn : pin.titleKo}
                          </span>
                          <span className="rounded bg-card px-1.5 py-0.5 text-[10px] font-semibold text-fg-2">
                            {isEn ? pin.categoryEn : pin.categoryKo}
                          </span>
                        </div>
                        <p className="text-[11px] text-fg-3">{isEn ? pin.beforeEn : pin.beforeKo}</p>
                        <p className="text-[11px] font-semibold text-fg">{isEn ? pin.afterEn : pin.afterKo}</p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <p className="text-[11px] leading-5 text-fg-3">
              {isEn
                ? "Visual showcase built on real ToonStudio watertight 3D assets and editorial panels; full manuscript pixel-diff runs inside /collaborate review rooms."
                : "실제 수밀 3D 히어로와 완성 컷으로 시연한 버전 비교 뷰어입니다. 실제 원고 픽셀 Diff·어시스턴트 검수는 /collaborate 공유 검수방에서 바로 사용할 수 있습니다."}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
