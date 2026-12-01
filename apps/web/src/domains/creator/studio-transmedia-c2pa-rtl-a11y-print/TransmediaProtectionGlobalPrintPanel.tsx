/**
 * ToonStudio 트랜스미디어 IP 컴파일 · C2PA/AI-Cloak 보호 · RTL/세로쓰기 ·
 * WCAG/EPUB3 접근성 내레이션 · B5 단행본 조판 Calm Atelier 통합 패널.
 *
 * - CSPRNG 기반 32바이트 로컬 세션 서명 키 생성(하드코딩 키 0건) 및 외부 키 주입 지원.
 * - WAI-ARIA 로빙 tabIndex + forced-colors:border-[Highlight] + 비색상 선택 표식 + 정적 aria-pressed 라벨.
 * - 숫자 입력 드래프트/블러 클램핑, role="status"/role="alert" 라이브 리전, 키보드 스크롤 가능한 코드 영역.
 */

import {
  AlertTriangle, BookOpen, CheckCircle2, Clapperboard, FileAudio, Globe2, Printer, ShieldAlert, ShieldCheck,
} from "lucide-react";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from "react";

import {
  compileAccessibleComicNarration,
  reflowVerticalWebtoonToTankobon,
  type TankobonBindingDirection,
  type TankobonTrimPreset,
} from "./a11y-narration-and-tankobon-reflow";
import {
  applyDeterministicAiCloakPerturbation,
  createC2paSoftBindingManifest,
  generateLocalSessionAttestationKeyHex,
  validateAttestationSecret,
  verifyC2paSoftBindingManifest,
} from "./c2pa-and-ai-cloak-shield";
import {
  mirrorEpisodeForArabicRtl,
  parseJapaneseRubyMarkup,
  typesetJapaneseTategaki,
} from "./global-rtl-and-tategaki-typesetter";
import {
  SAMPLE_ACCESSIBLE_EPISODE,
  SAMPLE_ARABIC_RTL_PAGE,
  SAMPLE_JAPANESE_TATEGAKI_MARKUP,
  SAMPLE_TANKOBON_CUTS,
  SAMPLE_TRANSMEDIA_EPISODE,
  createSampleWebtoonCanvasBuffer,
} from "./transmedia-sample-fixtures";
import { compileEpisodeThreeWay } from "./transmedia-ip-compiler";

export interface TransmediaProtectionGlobalPrintPanelProps {
  readonly className?: string;
  readonly initialTab?: WorkspaceTabId;
  /** 외부에서 주입하는 32바이트 이상 로컬 서명 키(미지정 시 CSPRNG 로컬 미리보기 세션 키 자동 생성) */
  readonly attestationSecret?: string;
}

type WorkspaceTabId = "transmedia" | "protection" | "rtl-tategaki" | "a11y" | "tankobon";
type TransmediaPreviewKind = "renpy" | "ssml" | "shortform";

const WORKSPACE_TABS: readonly { readonly id: WorkspaceTabId; readonly labelKo: string }[] = Object.freeze([
  { id: "transmedia", labelKo: "트랜스미디어 컴파일" },
  { id: "protection", labelKo: "C2PA·AI-Cloak 보호" },
  { id: "rtl-tategaki", labelKo: "RTL·세로쓰기 조판" },
  { id: "a11y", labelKo: "접근성 내레이션" },
  { id: "tankobon", labelKo: "B5 단행본 조판" },
]);

const DEFAULT_BPM = 120;
const DEFAULT_SHORTS_BUDGET_SEC = 60;
const DEFAULT_TATEGAKI_MAX_COLS = 5;

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none ${FOCUS_RING}`;
const BTN_IDLE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_ACTIVE = `${BTN_BASE} border-accent bg-accent-soft text-accent forced-colors:border-[Highlight]`;

function resolveInitialTab(candidate: unknown): WorkspaceTabId {
  if (typeof candidate === "string" && WORKSPACE_TABS.some((tab) => tab.id === candidate)) {
    return candidate as WorkspaceTabId;
  }
  return "transmedia";
}

function clampInteger(raw: string, fallback: number, min: number, max: number): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function renderTabIcon(id: WorkspaceTabId): ReactElement {
  switch (id) {
    case "transmedia": return <Clapperboard className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "protection": return <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "rtl-tategaki": return <Globe2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "a11y": return <FileAudio className="h-4 w-4 shrink-0" aria-hidden="true" />;
    case "tankobon": return <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
}

export function TransmediaProtectionGlobalPrintPanel(props: TransmediaProtectionGlobalPrintPanelProps): ReactElement {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [activeTab, setActiveTab] = useState<WorkspaceTabId>(() => resolveInitialTab(props.initialTab));
  const [ephemeralSessionKey] = useState<string>(() => generateLocalSessionAttestationKeyHex());

  const [previewKind, setPreviewKind] = useState<TransmediaPreviewKind>("renpy");
  const [bpm, setBpm] = useState<number>(DEFAULT_BPM);
  const [bpmDraft, setBpmDraft] = useState<string>(String(DEFAULT_BPM));
  const [shortsBudgetSec, setShortsBudgetSec] = useState<number>(DEFAULT_SHORTS_BUDGET_SEC);
  const [budgetDraft, setBudgetDraft] = useState<string>(String(DEFAULT_SHORTS_BUDGET_SEC));

  const [allowAiTraining, setAllowAiTraining] = useState<boolean>(false);
  const [simulateTamper, setSimulateTamper] = useState<boolean>(false);
  const [aiCloakOptIn, setAiCloakOptIn] = useState<boolean>(false);
  const [cloakMaxDelta, setCloakMaxDelta] = useState<number>(4);

  const [tategakiMarkup, setTategakiMarkup] = useState<string>(SAMPLE_JAPANESE_TATEGAKI_MARKUP);
  const [tategakiMaxCols, setTategakiMaxCols] = useState<number>(DEFAULT_TATEGAKI_MAX_COLS);
  const [tategakiColsDraft, setTategakiColsDraft] = useState<string>(String(DEFAULT_TATEGAKI_MAX_COLS));

  const [simulateA11yGap, setSimulateA11yGap] = useState<boolean>(false);
  const [trimPreset, setTrimPreset] = useState<TankobonTrimPreset>("JIS-B5");
  const [bindingDirection, setBindingDirection] = useState<TankobonBindingDirection>("ko-ltr");
  const [gutterInsideMm, setGutterInsideMm] = useState<number>(20);

  const activeSecret = useMemo(() => {
    if (props.attestationSecret && validateAttestationSecret(props.attestationSecret).ok) {
      return props.attestationSecret;
    }
    return ephemeralSessionKey;
  }, [props.attestationSecret, ephemeralSessionKey]);

  const sampleCanvas = useMemo(() => createSampleWebtoonCanvasBuffer(32, 32), []);
  const transmediaBundle = useMemo(
    () => compileEpisodeThreeWay(SAMPLE_TRANSMEDIA_EPISODE, { bpm, shortsBudgetSec }),
    [bpm, shortsBudgetSec],
  );

  const protectionReport = useMemo(() => {
    const manifest = createC2paSoftBindingManifest({
      episodeId: SAMPLE_TRANSMEDIA_EPISODE.episodeId,
      title: SAMPLE_TRANSMEDIA_EPISODE.title,
      creatorId: "creator-atelier-01",
      creatorName: "김서연 작가",
      actionType: "c2pa.created",
      createdAtIso: "2026-12-01T11:00:00Z",
      episodePayload: JSON.stringify(SAMPLE_TRANSMEDIA_EPISODE),
      rightsBomPayload: "rights-bom:cc0-sky+original-characters",
      allowAiTraining,
      imageBuffer: sampleCanvas,
      localAttestationSecret: activeSecret,
    });
    const cloak = applyDeterministicAiCloakPerturbation({
      pixels: sampleCanvas.pixels, width: sampleCanvas.width, height: sampleCanvas.height,
      optInEnabled: aiCloakOptIn, seed: "ep07-clocktower-cloak-v1", maxDelta: cloakMaxDelta,
    });
    const effectiveManifest = simulateTamper
      ? {
          ...manifest,
          assertions: {
            ...manifest.assertions,
            "c2pa.training-mining": {
              entries: {
                ...manifest.assertions["c2pa.training-mining"].entries,
                "c2pa.ai_training": { use: "allowed" as const, constraintInfoKo: "위변조 시뮬레이션" },
              },
            },
          },
        }
      : manifest;
    const verify = verifyC2paSoftBindingManifest(effectiveManifest, activeSecret, {
      currentImage: { pixels: cloak.outputPixels, width: sampleCanvas.width, height: sampleCanvas.height },
    });
    return { manifest: effectiveManifest, cloak, verify };
  }, [allowAiTraining, simulateTamper, aiCloakOptIn, cloakMaxDelta, sampleCanvas, activeSecret]);

  const rtlResult = useMemo(() => mirrorEpisodeForArabicRtl(SAMPLE_ARABIC_RTL_PAGE), []);
  const tategakiResult = useMemo(
    () => typesetJapaneseTategaki(parseJapaneseRubyMarkup(tategakiMarkup), { maxCharsPerColumn: 8, maxColumns: tategakiMaxCols, autoTateChuYoko: true }),
    [tategakiMarkup, tategakiMaxCols],
  );

  const a11yReport = useMemo(() => {
    if (!simulateA11yGap) return compileAccessibleComicNarration(SAMPLE_ACCESSIBLE_EPISODE);
    return compileAccessibleComicNarration({
      ...SAMPLE_ACCESSIBLE_EPISODE,
      cuts: [
        SAMPLE_ACCESSIBLE_EPISODE.cuts[0],
        { cutId: "a11y-cut-2", declaredReadingOrder: 1, sceneDescription: "빗속", dialogues: [{ id: "ad-2", speakerName: "", text: "누구냐!" }], sfxItems: [{ label: "쿠웅", semanticMeaning: "" }] },
      ],
    });
  }, [simulateA11yGap]);

  const tankobonResult = useMemo(
    () => reflowVerticalWebtoonToTankobon(SAMPLE_TANKOBON_CUTS, { trimPreset, bindingDirection, gutterInsideMm, bleedMm: 3 }),
    [trimPreset, bindingDirection, gutterInsideMm],
  );

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number): void => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % WORKSPACE_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + WORKSPACE_TABS.length) % WORKSPACE_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = WORKSPACE_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = WORKSPACE_TABS[nextIndex];
    if (nextTab) {
      setActiveTab(nextTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const handleBpmChange = (raw: string): void => {
    setBpmDraft(raw);
    if (raw.trim().length > 0 && Number.isFinite(Number(raw))) {
      setBpm(clampInteger(raw, DEFAULT_BPM, 40, 220));
    }
  };

  const handleBpmBlur = (): void => {
    const committed = clampInteger(bpmDraft, DEFAULT_BPM, 40, 220);
    setBpm(committed);
    setBpmDraft(String(committed));
  };

  const handleBudgetChange = (raw: string): void => {
    setBudgetDraft(raw);
    if (raw.trim().length > 0 && Number.isFinite(Number(raw))) {
      setShortsBudgetSec(clampInteger(raw, DEFAULT_SHORTS_BUDGET_SEC, 10, 180));
    }
  };

  const handleBudgetBlur = (): void => {
    const committed = clampInteger(budgetDraft, DEFAULT_SHORTS_BUDGET_SEC, 10, 180);
    setShortsBudgetSec(committed);
    setBudgetDraft(String(committed));
  };

  const handleTategakiColsChange = (raw: string): void => {
    setTategakiColsDraft(raw);
    if (raw.trim().length > 0 && Number.isFinite(Number(raw))) {
      setTategakiMaxCols(clampInteger(raw, DEFAULT_TATEGAKI_MAX_COLS, 1, 12));
    }
  };

  const handleTategakiColsBlur = (): void => {
    const committed = clampInteger(tategakiColsDraft, DEFAULT_TATEGAKI_MAX_COLS, 1, 12);
    setTategakiMaxCols(committed);
    setTategakiColsDraft(String(committed));
  };

  const bpmInputId = `${baseId}-bpm`;
  const budgetInputId = `${baseId}-budget`;
  const cloakStrengthId = `${baseId}-cloak-delta`;
  const tategakiInputId = `${baseId}-tategaki-markup`;
  const tategakiColsId = `${baseId}-tategaki-cols`;
  const gutterSelectId = `${baseId}-gutter-mm`;

  return (
    <section aria-labelledby={`${baseId}-heading`} className={`rounded-2xl border border-line bg-canvas p-4 text-fg ${props.className ?? ""}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="space-y-1">
          <h2 id={`${baseId}-heading`} className="text-base font-bold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all]">
            트랜스미디어 IP · 창작자 보호 · 글로벌 조판 · 출판 워크벤치
          </h2>
          <p className="text-xs text-fg-2 [word-break:keep-all]">
            웹툰 원고에서 비주얼 노벨·오디오 드라마·숏폼을 동시에 컴파일하고, 로컬 서명 검증과 다국어·접근성·단행본 조판을 한곳에서 점검합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg">
            <Printer className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            {tankobonResult.trimMetrics.preset} · {tankobonResult.totalPages}쪽
          </span>
          <span className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1 font-semibold text-fg">
            WCAG {a11yReport.wcagScore}점
          </span>
        </div>
      </header>

      <div role="tablist" aria-label="트랜스미디어·보호·다국어·접근성·단행본 작업실 탭" className="mt-4 flex flex-wrap gap-1.5 rounded-xl border border-line bg-panel p-2">
        {WORKSPACE_TABS.map((tab, index) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => { tabRefs.current[index] = el; }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              data-testid={`track21-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index)}
              className={isSelected ? BTN_ACTIVE : BTN_IDLE}
            >
              {renderTabIcon(tab.id)}
              <span>{tab.labelKo}</span>
              {isSelected && <span aria-hidden="true" className="text-[10px]">●</span>}
            </button>
          );
        })}
      </div>

      {/* 1. 트랜스미디어 컴파일 */}
      <div id={`${baseId}-panel-transmedia`} role="tabpanel" aria-labelledby={`${baseId}-tab-transmedia`} hidden={activeTab !== "transmedia"} data-testid="track21-panel-transmedia" className="mt-4 space-y-3 rounded-2xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {([
              { id: "renpy", label: "Ren'Py 비주얼 노벨" },
              { id: "ssml", label: "SSML 오디오 드라마" },
              { id: "shortform", label: "9:16 숏폼 샷리스트" },
            ] as const).map((opt) => (
              <button key={opt.id} type="button" aria-pressed={previewKind === opt.id} data-testid={`transmedia-preview-${opt.id}`} onClick={() => setPreviewKind(opt.id)} className={previewKind === opt.id ? BTN_ACTIVE : BTN_IDLE}>
                {previewKind === opt.id && <span aria-hidden="true">✓</span>}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <label htmlFor={bpmInputId} className="flex items-center gap-1.5 font-medium text-fg-2">
              <span>BPM</span>
              <input id={bpmInputId} data-testid="input-bpm" type="number" min={40} max={220} value={bpmDraft} onChange={(e) => handleBpmChange(e.target.value)} onBlur={handleBpmBlur} className={`min-h-11 w-20 rounded-lg border border-line bg-card px-2.5 text-fg ${FOCUS_RING}`} />
            </label>
            <label htmlFor={budgetInputId} className="flex items-center gap-1.5 font-medium text-fg-2">
              <span>쇼츠 예산(초)</span>
              <input id={budgetInputId} data-testid="input-shorts-budget" type="number" min={10} max={180} value={budgetDraft} onChange={(e) => handleBudgetChange(e.target.value)} onBlur={handleBudgetBlur} className={`min-h-11 w-20 rounded-lg border border-line bg-card px-2.5 text-fg ${FOCUS_RING}`} />
            </label>
          </div>
        </div>
        <div className="grid gap-2 text-xs tabular-nums sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-card p-3">
            <p className="text-fg-2">Ren&apos;Py 컴파일</p>
            <p className="mt-1 font-semibold text-fg">화자 {transmediaBundle.renpy.characterDefinitions.length}명 · 대사 {transmediaBundle.renpy.dialogueCount}줄 · 분기 {transmediaBundle.renpy.branchCount}건</p>
          </div>
          <div className="rounded-xl border border-line bg-card p-3">
            <p className="text-fg-2">SSML 오디오 드라마</p>
            <p className="mt-1 font-semibold text-fg">휴지 {transmediaBundle.ssml.totalBreaksMs}ms · SFX {transmediaBundle.ssml.sfxCueCount}건</p>
          </div>
          <div className="rounded-xl border border-line bg-card p-3">
            <p className="text-fg-2">9:16 숏폼 러닝타임</p>
            <p data-testid="shortform-budget-readout" role="status" className={`mt-1 font-semibold ${transmediaBundle.shortForm.budgetStatus === "over-budget" ? "text-bad" : "text-good"}`}>
              {(transmediaBundle.shortForm.totalDurationMs / 1000).toFixed(1)}초 / {shortsBudgetSec}초 ({transmediaBundle.shortForm.shots.length}샷 · {transmediaBundle.shortForm.budgetStatus === "over-budget" ? "예산 초과" : "예산 이내"})
            </p>
          </div>
        </div>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 스크롤 가능한 코드 영역을 키보드만으로 탐색할 수 있어야 한다(WCAG 2.1.1 / axe scrollable-region-focusable). */}
        <pre tabIndex={0} role="region" aria-label="트랜스미디어 컴파일 출력 미리보기" data-testid="transmedia-output-preview" className={`max-h-60 overflow-auto overscroll-contain rounded-xl border border-line bg-card p-3 font-mono text-[11px] leading-relaxed text-fg ${FOCUS_RING}`}>
          {previewKind === "renpy" ? transmediaBundle.renpy.scriptText : previewKind === "ssml" ? transmediaBundle.ssml.ssmlXml : JSON.stringify(transmediaBundle.shortForm.shots, null, 2)}
        </pre>
      </div>

      {/* 2. C2PA · AI-Cloak 보호 */}
      <div id={`${baseId}-panel-protection`} role="tabpanel" aria-labelledby={`${baseId}-tab-protection`} hidden={activeTab !== "protection"} data-testid="track21-panel-protection" className="mt-4 space-y-3 rounded-2xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={!allowAiTraining} data-testid="toggle-do-not-train" onClick={() => setAllowAiTraining((v) => !v)} className={!allowAiTraining ? BTN_ACTIVE : BTN_IDLE}>
            {!allowAiTraining && <span aria-hidden="true">✓</span>}
            <span>AI 학습 금지(Do-Not-Train)</span>
          </button>
          <button type="button" aria-pressed={aiCloakOptIn} data-testid="toggle-ai-cloak-optin" onClick={() => setAiCloakOptIn((v) => !v)} className={aiCloakOptIn ? BTN_ACTIVE : BTN_IDLE}>
            {aiCloakOptIn && <span aria-hidden="true">✓</span>}
            <span>AI-Cloak 옵트인</span>
          </button>
          <button type="button" aria-pressed={simulateTamper} data-testid="toggle-tamper-sim" onClick={() => setSimulateTamper((v) => !v)} className={simulateTamper ? BTN_ACTIVE : BTN_IDLE}>
            {simulateTamper && <span aria-hidden="true">✓</span>}
            <span>매니페스트 변조 시험</span>
          </button>
          <label htmlFor={cloakStrengthId} className="inline-flex items-center gap-1.5 text-xs text-fg-2 tabular-nums">
            <span>L∞ 강도</span>
            <input id={cloakStrengthId} type="range" min={1} max={6} step={1} value={cloakMaxDelta} onChange={(e) => setCloakMaxDelta(Number(e.target.value))} className="w-24" />
            <span className="font-semibold text-fg">{cloakMaxDelta}</span>
          </label>
        </div>
        <p className="rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-2 [word-break:keep-all]">
          서명 방식: <strong className="text-fg">{protectionReport.manifest.signatureMode}</strong> — {protectionReport.manifest.honestDisclosureKo}
        </p>
        <div className="grid gap-2 text-xs sm:grid-cols-2">
          <div data-testid="c2pa-verify-card" role={protectionReport.verify.valid ? "status" : "alert"} className={`rounded-xl border p-3 [word-break:keep-all] ${protectionReport.verify.valid ? "border-good bg-good-soft" : "border-bad bg-card"}`}>
            <div className="flex items-center gap-1.5 font-semibold text-fg">
              {protectionReport.verify.valid ? <CheckCircle2 className="h-4 w-4 text-good" aria-hidden="true" /> : <ShieldAlert className="h-4 w-4 text-bad" aria-hidden="true" />}
              <span>{protectionReport.verify.valid ? "C2PA 2.1 무결성 검증 통과" : "매니페스트 변조 감지"}</span>
            </div>
            <p className="mt-1 text-fg-2 tabular-nums">
              dHash 거리: {protectionReport.verify.dHashDistance ?? "-"}비트 · Do-Not-Train: {protectionReport.verify.doNotTrainDeclared ? "차단(서명 확인)" : "미확인/허용"}
            </p>
          </div>
          <div data-testid="ai-cloak-status-card" role="status" className="rounded-xl border border-line bg-card p-3 [word-break:keep-all]">
            <p className="font-semibold text-fg">AI-Cloak 상태: {protectionReport.cloak.applied ? "적용 완료" : "미적용(옵트인 대기)"}</p>
            <p className="mt-1 text-fg-2 tabular-nums">PSNR {protectionReport.cloak.psnrDb} dB · SSIM {protectionReport.cloak.ssimApprox} · 최대 변위 {protectionReport.cloak.maxAbsDelta}</p>
            <p className="mt-1 text-fg-2">{protectionReport.cloak.reasonKo}</p>
          </div>
        </div>
      </div>

      {/* 3. RTL · 세로쓰기 조판 */}
      <div id={`${baseId}-panel-rtl-tategaki`} role="tabpanel" aria-labelledby={`${baseId}-tab-rtl-tategaki`} hidden={activeTab !== "rtl-tategaki"} data-testid="track21-panel-rtl-tategaki" className="mt-4 grid gap-4 rounded-2xl border border-line bg-panel p-4 lg:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-line bg-card p-3">
          <h3 className="text-sm font-bold text-fg [word-break:keep-all]">아랍어 RTL 보호 미러링 점검</h3>
          <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
            보호 요소 {rtlResult.protectedElementCount}건(반전 금지) · 일반 반전 {rtlResult.mirroredArtworkCount}건 · Bidi 격리 {rtlResult.bidiIsolatedCount}건
          </p>
          <ul className="space-y-1.5 text-xs">
            {rtlResult.mirroredPanels.flatMap((panel) =>
              panel.elements.map((el, elIdx) => (
                <li key={`${panel.panelId}-${el.elementId}-${elIdx}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-2">
                  <span className="font-medium text-fg [word-break:keep-all]">{el.label}</span>
                  <span className={`font-semibold tabular-nums ${el.mirrorArtworkX ? "text-fg-2" : "text-accent"}`}>
                    {el.mirrorArtworkX ? "아트워크 반전 허용" : "위치만 미러링 · 반전 금지"} (x={el.mirroredX})
                  </span>
                </li>
              )),
            )}
          </ul>
        </div>
        <div className="space-y-2 rounded-xl border border-line bg-card p-3">
          <h3 className="text-sm font-bold text-fg [word-break:keep-all]">일본어 세로쓰기(Tategaki) · 후리가나</h3>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <label htmlFor={tategakiInputId} className="space-y-1 text-xs text-fg-2">
              <span>루비 마크업 원문</span>
              <input id={tategakiInputId} type="text" value={tategakiMarkup} onChange={(e) => setTategakiMarkup(e.target.value)} className={`min-h-11 w-full rounded-lg border border-line bg-panel px-2.5 text-xs text-fg ${FOCUS_RING}`} />
            </label>
            <label htmlFor={tategakiColsId} className="space-y-1 text-xs text-fg-2 tabular-nums">
              <span>최대 열 수</span>
              <input id={tategakiColsId} data-testid="input-tategaki-cols" type="number" min={1} max={12} value={tategakiColsDraft} onChange={(e) => handleTategakiColsChange(e.target.value)} onBlur={handleTategakiColsBlur} className={`min-h-11 w-20 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg ${FOCUS_RING}`} />
            </label>
          </div>
          <p data-testid="tategaki-summary" role="status" className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
            총 {tategakiResult.totalColumns}열 · 루비 {tategakiResult.rubyGroupCount}쌍 · 縦中横 {tategakiResult.tateChuYokoCount}건 · 금칙 보정 {tategakiResult.kinsokuAdjustments.length}건
            {tategakiResult.hasOverflow ? ` · 넘침 ${tategakiResult.overflowColumnCount}열` : " · 말풍선 내 수납"}
          </p>
        </div>
      </div>

      {/* 4. 접근성 내레이션 */}
      <div id={`${baseId}-panel-a11y`} role="tabpanel" aria-labelledby={`${baseId}-tab-a11y`} hidden={activeTab !== "a11y"} data-testid="track21-panel-a11y" className="mt-4 space-y-3 rounded-2xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="status" className="text-xs [word-break:keep-all]">
            <span className="font-bold text-fg tabular-nums">WCAG 2.2 점수: {a11yReport.wcagScore}점 ({a11yReport.complianceGrade})</span>
            <span className="ml-2 text-fg-2 tabular-nums">총 내레이션 {(a11yReport.totalDurationMs / 1000).toFixed(1)}초 · 결함 {a11yReport.issues.length}건</span>
          </div>
          <button type="button" aria-pressed={simulateA11yGap} data-testid="toggle-a11y-gap" onClick={() => setSimulateA11yGap((v) => !v)} className={simulateA11yGap ? BTN_ACTIVE : BTN_IDLE}>
            {simulateA11yGap && <span aria-hidden="true">✓</span>}
            <span>접근성 누락 시뮬레이션</span>
          </button>
        </div>
        {a11yReport.issues.length > 0 && (
          <ul role="alert" className="space-y-1.5 text-xs">
            {a11yReport.issues.map((issue, idx) => (
              <li key={`${issue.cutId}-${issue.kind}-${idx}`} className="flex items-start gap-2 rounded-lg border border-warn bg-warning-soft px-3 py-2 text-fg [word-break:keep-all]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" aria-hidden="true" />
                <span>[{issue.wcagCriterion}] {issue.messageKo}</span>
              </li>
            ))}
          </ul>
        )}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 스크롤 가능한 SMIL 코드 영역을 키보드만으로 탐색할 수 있어야 한다(WCAG 2.1.1 / axe scrollable-region-focusable). */}
        <pre tabIndex={0} role="region" aria-label="EPUB3 SMIL 접근성 내레이션 미리보기" data-testid="epub3-smil-preview" className={`max-h-56 overflow-auto overscroll-contain rounded-xl border border-line bg-card p-3 font-mono text-[11px] leading-relaxed text-fg ${FOCUS_RING}`}>
          {a11yReport.epub3SmilXml}
        </pre>
      </div>

      {/* 5. B5 단행본 조판 */}
      <div id={`${baseId}-panel-tankobon`} role="tabpanel" aria-labelledby={`${baseId}-tab-tankobon`} hidden={activeTab !== "tankobon"} data-testid="track21-panel-tankobon" className="mt-4 space-y-3 rounded-2xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(["JIS-B5", "A5"] as const).map((preset) => (
            <button key={preset} type="button" aria-pressed={trimPreset === preset} data-testid={`tankobon-preset-${preset}`} onClick={() => setTrimPreset(preset)} className={trimPreset === preset ? BTN_ACTIVE : BTN_IDLE}>
              {trimPreset === preset && <span aria-hidden="true">✓</span>}
              <span>{preset} ({preset === "JIS-B5" ? "182×257mm" : "148×210mm"})</span>
            </button>
          ))}
          {([{ id: "ko-ltr", label: "한국 좌→우 (좌철)" }, { id: "jp-rtl", label: "일본 우→좌 (우철)" }] as const).map((dir) => (
            <button key={dir.id} type="button" aria-pressed={bindingDirection === dir.id} data-testid={`tankobon-dir-${dir.id}`} onClick={() => setBindingDirection(dir.id)} className={bindingDirection === dir.id ? BTN_ACTIVE : BTN_IDLE}>
              {bindingDirection === dir.id && <span aria-hidden="true">✓</span>}
              <span>{dir.label}</span>
            </button>
          ))}
          <label htmlFor={gutterSelectId} className="inline-flex items-center gap-1.5 text-xs text-fg-2 tabular-nums">
            <span>안쪽 제본 여백(mm)</span>
            <select id={gutterSelectId} value={gutterInsideMm} onChange={(e) => setGutterInsideMm(Number(e.target.value))} className={`min-h-11 rounded-lg border border-line bg-card px-2.5 text-fg ${FOCUS_RING}`}>
              <option value={18}>18mm (최소)</option>
              <option value={20}>20mm (표준)</option>
              <option value={24}>24mm (두꺼운 단행본)</option>
            </select>
          </label>
        </div>
        <p data-testid="tankobon-metrics-summary" role="status" className="text-xs text-fg-2 tabular-nums [word-break:keep-all]">
          재단 300DPI: {tankobonResult.trimMetrics.trimWidthPx}×{tankobonResult.trimMetrics.trimHeightPx}px · 도련 포함 {tankobonResult.trimMetrics.fullWidthWithBleedMm}×{tankobonResult.trimMetrics.fullHeightWithBleedMm}mm · 양면 스프레드 {tankobonResult.doubleSpreadCount}쌍 · 제본선 말풍선 경고 {tankobonResult.spineIntrusionWarnings.length}건
        </p>
        {tankobonResult.spineIntrusionWarnings.length > 0 && (
          <ul role="alert" className="space-y-1.5 text-xs">
            {tankobonResult.spineIntrusionWarnings.map((warn, idx) => (
              <li key={`${warn.pageNumber}-${warn.cutId}-${warn.balloonId}-${idx}`} className="flex items-start gap-2 rounded-lg border border-bad bg-card px-3 py-2 text-bad [word-break:keep-all]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{warn.messageKo}</span>
              </li>
            ))}
          </ul>
        )}
        <ul className="grid gap-2 text-xs tabular-nums sm:grid-cols-2 lg:grid-cols-3">
          {tankobonResult.pages.map((page) => (
            <li key={page.pageNumber} className="rounded-xl border border-line bg-card p-3">
              <p className="font-semibold text-fg">
                {page.pageNumber}쪽 ({page.side === "left" ? "좌면" : "우면"})
                {page.isDoubleSpreadStart ? " · 양면 스프레드 시작" : page.isDoubleSpreadContinuation ? " · 양면 스프레드 이어짐" : page.isBlankBreathingPage ? " · 호흡 여백" : ""}
              </p>
              <p className="mt-1 text-fg-2">안전영역 X: {page.safeAreaMm.xMinMm}~{page.safeAreaMm.xMaxMm}mm · 컷 {page.panels.length}개</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
