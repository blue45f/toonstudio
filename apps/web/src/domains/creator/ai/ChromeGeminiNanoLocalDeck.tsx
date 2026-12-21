import { Check, ChevronDown, Copy, Cpu, Download, FileText, Languages, MessageSquareText, Play, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  CHROME_NANO_SETUP_FLAGS, compressDialogueForMobileBalloon, probeChromeGeminiNanoCapabilities,
  summarizeEpisodeLoglineOnDevice, translateBalloonOnDevice,
  type BalloonCompressionResult, type BalloonTargetLanguage, type BalloonTranslationResult,
  type ChromeGeminiNanoCapabilities, type ChromeNanoAvailability, type EpisodeLoglineSummaryResult,
} from "@/shared/ai/chrome-builtin-gemini-nano";
import { copyText } from "@/shared/lib/copy-text";
import { cn } from "@/shared/lib/utils";

type NanoDeckTab = "balloon" | "translate" | "logline";

const TACTILE_BTN =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const SAMPLES: Readonly<Record<NanoDeckTab, string>> = Object.freeze({
  balloon: "지금 옥상 문이 잠기기 전에 열쇠를 되찾지 못하면, 내일 아침까지 이 건물에서 아무도 빠져나갈 수 없어!",
  translate: "해원: \"옥상 문이 잠겼어! '블랙 린넨' 열쇠가 아직 지하 보관실에 있을 거야.\"",
  logline: [
    "[1컷] 비 내리는 옥상 비상계단. 해원이 젖은 열쇠고리를 움켜쥔다.",
    "해원: 자정이 지나면 봉인이 닫혀. 이번엔 도망치지 않겠어.",
    "서진: 지하 보관실 기록을 확인했어. 열쇠를 바꾼 건 관리인이 아니야.",
    "[4컷] 비상등이 꺼지며 복도 끝에서 낯선 발소리가 다가온다.",
  ].join("\n"),
});

const TABS = Object.freeze([
  { id: "balloon" as const, labelKo: "말풍선 3톤 압축", icon: MessageSquareText, promptLabelKo: "말풍선에 넣을 한국어 대사" },
  { id: "translate" as const, labelKo: "온디바이스 식자 번역", icon: Languages, promptLabelKo: "식자 번역할 한국어 말풍선 원문" },
  { id: "logline" as const, labelKo: "회차 한 줄 예고 요약", icon: FileText, promptLabelKo: "요약할 회차 대본·장면 메모" },
]);

const TARGET_LANGUAGES: readonly { readonly code: BalloonTargetLanguage; readonly labelKo: string }[] = Object.freeze([
  { code: "en", labelKo: "영어 (EN)" }, { code: "ja", labelKo: "일본어 (JA)" }, { code: "es", labelKo: "스페인어 (ES)" },
]);

const INITIAL_CAPABILITIES: ChromeGeminiNanoCapabilities = Object.freeze({
  prompt: "unavailable", translator: "unavailable", summarizer: "unavailable", rewriter: "unavailable",
  overallStatus: "unavailable", zeroCostOffline: true, legacyAiFallbackDetected: false,
  browserHintKo: "브라우저 온디바이스 Gemini Nano 지원 여부를 확인하고 있어요.",
  browserHintEn: "Checking on-device Gemini Nano capability in this browser.",
});

const AVAILABILITY_CHIP_KO: Readonly<Record<ChromeNanoAvailability, string>> = Object.freeze({
  available: "사용 가능", downloadable: "다운로드 가능", downloading: "다운로드 중", unavailable: "미지원",
});

const overallBadgeText = (s: ChromeNanoAvailability): string =>
  s === "available" ? "온디바이스 Gemini Nano 사용 가능 · ₩0"
    : s === "downloadable" || s === "downloading" ? "모델 다운로드 가능 · ₩0" : "이 브라우저 미지원 · 로컬 규칙 폴백";

const availabilityToneClass = (s: ChromeNanoAvailability): string =>
  s === "available" ? "bg-good/12 text-good" : s === "downloadable" || s === "downloading" ? "bg-warn/12 text-warn" : "bg-raised text-fg-2";

interface CopyButtonProps {
  readonly id: string; readonly copiedId: string | null; readonly label: string;
  readonly onCopy: () => void; readonly testId?: string; readonly className?: string;
}

function CopyActionButton({ id, copiedId, label, onCopy, testId, className }: CopyButtonProps) {
  const copied = copiedId === id;
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onCopy}
      className={cn(TACTILE_BTN, "border border-line bg-card px-3 text-fg-2 hover:bg-raised hover:text-fg", className)}
    >
      {copied ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : <Copy className="size-3.5 shrink-0" aria-hidden="true" />}
      <span>{copied ? "복사됨" : label}</span>
    </button>
  );
}

/**
 * Chrome 138+ Built-in AI(온디바이스 Gemini Nano) 오프라인 크리에이터 작업대.
 * 네트워크 호출 0건, 브라우저 저장소 쓰기 0건으로 동작하며 미지원 환경에서는 로컬 규칙 폴백을 정직하게 안내한다.
 */
export function ChromeGeminiNanoLocalDeck() {
  const inputId = useId();
  const abortRef = useRef<AbortController | null>(null);

  const [capabilities, setCapabilities] = useState<ChromeGeminiNanoCapabilities>(INITIAL_CAPABILITIES);
  const [activeTab, setActiveTab] = useState<NanoDeckTab>("balloon");
  const [inputs, setInputs] = useState<Record<NanoDeckTab, string>>(() => ({ ...SAMPLES }));
  const [targetLang, setTargetLang] = useState<BalloonTargetLanguage>("en");
  const [running, setRunning] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState<number | null>(null);
  const [thumbHidden, setThumbHidden] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFeedbackKo, setCopyFeedbackKo] = useState<string | null>(null);
  const [balloonResult, setBalloonResult] = useState<BalloonCompressionResult | null>(null);
  const [translateResult, setTranslateResult] = useState<BalloonTranslationResult | null>(null);
  const [loglineResult, setLoglineResult] = useState<EpisodeLoglineSummaryResult | null>(null);

  useEffect(() => {
    let active = true;
    void probeChromeGeminiNanoCapabilities().then((probed) => { if (active) setCapabilities(probed); });
    return () => { active = false; abortRef.current?.abort(); };
  }, []);

  const currentInput = inputs[activeTab];
  const activeTabMeta = TABS.find((t) => t.id === activeTab) ?? TABS[0];
  const activeResult = activeTab === "balloon" ? balloonResult : activeTab === "translate" ? translateResult : loglineResult;
  const apiChips = [
    { label: "Prompt", status: capabilities.prompt }, { label: "Translator", status: capabilities.translator },
    { label: "Summarizer", status: capabilities.summarizer }, { label: "Rewriter", status: capabilities.rewriter },
  ] as const;

  async function handleCopy(id: string, value: string): Promise<void> {
    const ok = await copyText(value);
    setCopiedId(ok ? id : null);
    setCopyFeedbackKo(ok ? "클립보드에 복사했어요." : "이 환경에서는 자동 복사가 제한되어 직접 선택해 복사해 주세요.");
  }

  async function handleRunTask(): Promise<void> {
    const trimmed = currentInput.trim();
    if (!trimmed || running) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setDownloadPercent(null);
    try {
      const opts = { signal: controller.signal, onDownloadProgress: (percent: number) => setDownloadPercent(percent) };
      if (activeTab === "balloon") setBalloonResult(await compressDialogueForMobileBalloon(trimmed, opts));
      else if (activeTab === "translate") setTranslateResult(await translateBalloonOnDevice(trimmed, targetLang, opts));
      else setLoglineResult(await summarizeEpisodeLoglineOnDevice(trimmed, opts));
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        setCopyFeedbackKo("온디바이스 실행 중 오류가 발생했어요. 다시 시도해 주세요.");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  }

  return (
    <section
      id="chrome-gemini-nano"
      data-testid="chrome-gemini-nano-deck"
      aria-labelledby="chrome-gemini-nano-heading"
      className="mt-4 rounded-2xl border border-line bg-card p-3.5 sm:p-4 [word-break:keep-all]"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {!thumbHidden ? (
            <img
              src="/brand/atelier-editorial/ai-ondevice-nano-desk.webp"
              alt="온디바이스 Gemini Nano 로컬 작업대 일러스트"
              loading="lazy"
              onError={() => setThumbHidden(true)}
              data-testid="chrome-nano-editorial-thumb"
              className="hidden h-16 w-24 shrink-0 rounded-xl border border-line object-cover sm:block"
            />
          ) : null}
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Cpu className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <h4 id="chrome-gemini-nano-heading" className="text-sm font-bold text-fg sm:text-base">
                Chrome 온디바이스 Gemini Nano 오프라인 작업대
              </h4>
            </div>
            <p className="text-xs leading-5 text-fg-2">{capabilities.browserHintKo}</p>
          </div>
        </div>
        <span
          data-testid="chrome-nano-capability-badge"
          className={cn("inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tabular-nums", availabilityToneClass(capabilities.overallStatus))}
        >
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{overallBadgeText(capabilities.overallStatus)}</span>
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5" aria-label="Chrome Built-in AI API별 감지 상태">
        {apiChips.map((chip) => (
          <span key={chip.label} data-testid={`chrome-nano-api-${chip.label.toLowerCase()}`} className={cn("inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold", availabilityToneClass(chip.status))}>
            <span>{chip.label}</span>
            <span>· {AVAILABILITY_CHIP_KO[chip.status]}</span>
          </span>
        ))}
        <span className="inline-flex items-center rounded-lg border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg-2 tabular-nums">
          네트워크 0건 · 오프라인 ₩0
        </span>
      </div>

      <div role="tablist" aria-label="온디바이스 크리에이터 작업 선택" className="mt-3.5 flex flex-wrap gap-2">
        {TABS.map(({ id, labelKo, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            aria-controls={`chrome-nano-panel-${id}`}
            data-testid={`chrome-nano-tab-${id}`}
            onClick={() => setActiveTab(id)}
            className={cn(TACTILE_BTN, "px-3.5", activeTab === id ? "bg-accent text-on-accent" : "border border-line bg-panel text-fg-2 hover:bg-raised hover:text-fg")}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{labelKo}</span>
          </button>
        ))}
      </div>

      <div id={`chrome-nano-panel-${activeTab}`} role="tabpanel" className="mt-3 space-y-3 rounded-xl border border-line bg-panel/80 p-3.5">
        {activeTab === "translate" ? (
          <div role="group" aria-label="번역 대상 언어 선택" className="flex flex-wrap items-center gap-1.5">
            {TARGET_LANGUAGES.map((lang) => (
              <button
                key={lang.code}
                type="button"
                aria-pressed={targetLang === lang.code}
                data-testid={`chrome-nano-lang-${lang.code}`}
                onClick={() => setTargetLang(lang.code)}
                className={cn(TACTILE_BTN, "px-3", targetLang === lang.code ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
              >
                {lang.labelKo}
              </button>
            ))}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor={inputId} className="block text-xs font-bold text-fg">{activeTabMeta.promptLabelKo}</label>
          <textarea
            id={inputId}
            data-testid="chrome-nano-input"
            rows={activeTab === "logline" ? 4 : 3}
            value={currentInput}
            onChange={(event) => setInputs((prev) => ({ ...prev, [activeTab]: event.target.value }))}
            placeholder="원고 대사나 장면 요약을 입력하세요. 입력 내용은 외부 서버로 전송되지 않아요."
            className="w-full rounded-xl border border-line bg-card px-3 py-2.5 text-sm leading-6 text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="chrome-nano-run-btn"
            disabled={running || currentInput.trim().length === 0}
            onClick={() => void handleRunTask()}
            className={cn(TACTILE_BTN, "bg-accent px-4 text-on-accent hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45")}
          >
            <Play className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{running ? "기기 내 실행 중…" : "온디바이스 실행"}</span>
          </button>
          <button
            type="button"
            data-testid="chrome-nano-sample-btn"
            onClick={() => setInputs((prev) => ({ ...prev, [activeTab]: SAMPLES[activeTab] }))}
            className={cn(TACTILE_BTN, "border border-line bg-card px-3.5 text-fg-2 hover:bg-raised hover:text-fg")}
          >
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>샘플 불러오기</span>
          </button>
          {running ? (
            <button
              type="button"
              data-testid="chrome-nano-cancel-btn"
              onClick={() => abortRef.current?.abort()}
              className={cn(TACTILE_BTN, "border border-line bg-card px-3 text-fg-2 hover:bg-raised hover:text-fg")}
            >
              <X className="size-3.5 shrink-0" aria-hidden="true" />
              <span>취소</span>
            </button>
          ) : null}
          {downloadPercent !== null && running ? (
            <span data-testid="chrome-nano-download-progress" className="inline-flex items-center gap-1 text-xs font-semibold text-fg-2 tabular-nums">
              <Download className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>모델 내려받는 중 {downloadPercent}%</span>
            </span>
          ) : null}
        </div>

        {activeResult ? (
          <div data-testid="chrome-nano-result" data-engine={activeResult.engineUsed} className="space-y-2.5 rounded-xl border border-line bg-card p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                data-testid="chrome-nano-engine-badge"
                className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums", activeResult.engineUsed === "chrome-gemini-nano" ? "bg-good/12 text-good" : "bg-raised text-fg-2")}
              >
                {activeResult.engineUsed === "chrome-gemini-nano" ? "실행 엔진: Chrome 온디바이스 Gemini Nano (₩0)" : "실행 엔진: 로컬 결정론 규칙 폴백 (₩0)"}
              </span>
              {copyFeedbackKo ? <span className="text-[11px] font-medium text-fg-2">{copyFeedbackKo}</span> : null}
            </div>
            <p className="text-xs leading-5 text-fg-2">{activeResult.noticeKo}</p>

            {activeTab === "balloon" && balloonResult ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {balloonResult.variants.map((variant) => (
                  <article key={variant.id} data-testid={`chrome-nano-variant-${variant.id}`} className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-panel p-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-fg-2 tabular-nums">
                        <span>{variant.labelKo}</span>
                        <span>{variant.charCount}자</span>
                      </div>
                      <p className="whitespace-pre-line text-sm font-semibold leading-6 text-fg">{variant.text}</p>
                    </div>
                    <CopyActionButton id={variant.id} copiedId={copiedId} label="대사 복사" onCopy={() => void handleCopy(variant.id, variant.text)} className="w-full" />
                  </article>
                ))}
              </div>
            ) : null}

            {activeTab === "translate" && translateResult ? (
              <div className="space-y-2.5">
                {translateResult.machineTranslated && translateResult.translatedText ? (
                  <div data-testid="chrome-nano-translated-output" className="flex flex-col gap-2 rounded-xl border border-accent/50 bg-accent-soft/35 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <span className="text-[11px] font-bold text-accent">{translateResult.targetLabelKo} 온디바이스 번역 초안</span>
                      <p className="text-sm font-semibold leading-6 text-fg">{translateResult.translatedText}</p>
                    </div>
                    <CopyActionButton id="translated" copiedId={copiedId} label="번역 복사" onCopy={() => void handleCopy("translated", translateResult.translatedText ?? "")} className="shrink-0 text-fg" />
                  </div>
                ) : (
                  <div data-testid="chrome-nano-translation-prep" className="rounded-xl border border-line bg-panel p-3 text-xs leading-5 text-fg">
                    <p className="font-bold text-fg">기계 번역 미수행 · {translateResult.targetLabelKo} 식자·용어집 준비 메모</p>
                    <p className="mt-1 text-fg-2">Chrome Translator 모델이 준비된 브라우저에서 실행하면 실제 번역 초안이 생성돼요.</p>
                  </div>
                )}
                <ul className="space-y-1 text-xs leading-5 text-fg-2">
                  {translateResult.letteringPrepNotes.map((note) => <li key={note} className="rounded-lg bg-panel px-2.5 py-1.5">{note}</li>)}
                </ul>
              </div>
            ) : null}

            {activeTab === "logline" && loglineResult ? (
              <div data-testid="chrome-nano-logline-output" className="space-y-2.5 rounded-xl border border-line bg-panel p-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm font-bold leading-6 text-fg">{loglineResult.logline}</p>
                  <CopyActionButton id="logline" copiedId={copiedId} label="예고 복사" onCopy={() => void handleCopy("logline", loglineResult.logline)} className="shrink-0" />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                  {loglineResult.keywords.map((keyword) => <span key={keyword} className="rounded-full bg-accent-soft px-2.5 py-0.5 font-bold text-accent">#{keyword}</span>)}
                  <span className="text-fg-3">원고 {loglineResult.sourceLineCount}줄 분석</span>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <details data-testid="chrome-nano-flags-guide" className="group/nano-flags mt-3 rounded-xl border border-line bg-panel/70">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span>Chrome 138+ 온디바이스 Gemini Nano 활성화 플래그 설정 가이드</span>
          <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/nano-flags:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className="space-y-2 border-t border-line p-3.5 text-xs leading-5 text-fg-2">
          <p>데스크톱 Chrome 138 이상에서 아래 두 플래그를 켜고 브라우저를 다시 시작하면 오프라인 Gemini Nano를 바로 쓸 수 있어요.</p>
          {CHROME_NANO_SETUP_FLAGS.map((flag) => (
            <div key={flag.id} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <p className="font-bold text-fg">{flag.labelKo}</p>
                <p className="break-all font-mono text-[11px] text-accent">{flag.url}</p>
                <p className="text-[11px] text-fg-2">{flag.descriptionKo}</p>
              </div>
              <CopyActionButton id={`flag-${flag.id}`} copiedId={copiedId} label="주소 복사" testId={`chrome-nano-copy-flag-${flag.id}`} onCopy={() => void handleCopy(`flag-${flag.id}`, flag.url)} className="shrink-0 bg-panel text-fg" />
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

export default ChromeGeminiNanoLocalDeck;
