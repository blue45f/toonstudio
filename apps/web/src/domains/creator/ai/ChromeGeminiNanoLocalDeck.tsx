import { Check, ChevronDown, Copy, Cpu, Download, FileText, Languages, MessageSquareText, Play, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  CHROME_NANO_SETUP_FLAGS, compressDialogueForMobileBalloon, probeChromeGeminiNanoCapabilities,
  summarizeEpisodeLoglineOnDevice, translateBalloonOnDevice,
  type BalloonCompressionResult, type BalloonTargetLanguage, type BalloonTranslationResult,
  type ChromeGeminiNanoCapabilities, type ChromeNanoAvailability, type EpisodeLoglineSummaryResult,
} from "@/shared/ai/chrome-builtin-gemini-nano";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

type NanoDeckTab = "balloon" | "translate" | "logline";

const TACTILE_BTN =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const SAMPLES_KO: Readonly<Record<NanoDeckTab, string>> = Object.freeze({
  balloon: "지금 옥상 문이 잠기기 전에 열쇠를 되찾지 못하면, 내일 아침까지 이 건물에서 아무도 빠져나갈 수 없어!",
  translate: "해원: \"옥상 문이 잠겼어! '블랙 린넨' 열쇠가 아직 지하 보관실에 있을 거야.\"",
  logline: [
    "[1컷] 비 내리는 옥상 비상계단. 해원이 젖은 열쇠고리를 움켜쥔다.",
    "해원: 자정이 지나면 봉인이 닫혀. 이번엔 도망치지 않겠어.",
    "서진: 지하 보관실 기록을 확인했어. 열쇠를 바꾼 건 관리인이 아니야.",
    "[4컷] 비상등이 꺼지며 복도 끝에서 낯선 발소리가 다가온다.",
  ].join("\n"),
});

const SAMPLES_EN: Readonly<Record<NanoDeckTab, string>> = Object.freeze({
  balloon: "If we do not recover the key before the rooftop door locks, nobody leaves this building until morning!",
  translate: "Haewon: \"The rooftop door is locked! The Black Linen key is still in the basement vault.\"",
  logline: [
    "[Cut 1] Rainy rooftop stairwell. Haewon grips a wet keyring.",
    "Haewon: The seal closes at midnight. I am not running this time.",
    "Seojin: Checked the vault log. The caretaker did not swap the key.",
    "[Cut 4] Emergency lights flicker out as footsteps echo down the hall.",
  ].join("\n"),
});

const TABS = Object.freeze([
  { id: "balloon" as const, labelKo: "말풍선 3톤", labelEn: "3-Tone Balloon", icon: MessageSquareText },
  { id: "translate" as const, labelKo: "식자 번역", labelEn: "Translate", icon: Languages },
  { id: "logline" as const, labelKo: "회차 요약", labelEn: "Logline", icon: FileText },
]);

const TARGET_LANGUAGES: readonly { readonly code: BalloonTargetLanguage; readonly labelKo: string; readonly labelEn: string }[] = Object.freeze([
  { code: "en", labelKo: "영어 (EN)", labelEn: "English (EN)" },
  { code: "ja", labelKo: "일본어 (JA)", labelEn: "Japanese (JA)" },
  { code: "es", labelKo: "스페인어 (ES)", labelEn: "Spanish (ES)" },
]);

const INITIAL_CAPABILITIES: ChromeGeminiNanoCapabilities = Object.freeze({
  prompt: "unavailable", translator: "unavailable", summarizer: "unavailable", rewriter: "unavailable",
  overallStatus: "unavailable", zeroCostOffline: true, legacyAiFallbackDetected: false,
  browserHintKo: "온디바이스 Gemini Nano 지원 여부를 확인 중이에요.",
  browserHintEn: "Checking on-device Gemini Nano capability in this browser.",
});

const AVAILABILITY_CHIP: Readonly<Record<ChromeNanoAvailability, { readonly ko: string; readonly en: string }>> = Object.freeze({
  available: { ko: "가능", en: "Ready" },
  downloadable: { ko: "다운로드", en: "Downloadable" },
  downloading: { ko: "받는 중", en: "Downloading" },
  unavailable: { ko: "미지원", en: "Unavailable" },
});

const FLAG_DESC_EN: Readonly<Record<string, { readonly label: string; readonly desc: string }>> = Object.freeze({
  "optimization-guide-on-device-model": { label: "Optimization Guide On-Device Model", desc: "Set to Enabled BypassPerfRequirement." },
  "prompt-api-for-gemini-nano": { label: "Prompt API for Gemini Nano", desc: "Set to Enabled and relaunch Chrome 138+." },
});

const availabilityToneClass = (s: ChromeNanoAvailability): string =>
  s === "available" ? "bg-good/12 text-good" : s === "downloadable" || s === "downloading" ? "bg-warn/12 text-warn" : "bg-raised text-fg-2";

interface CopyButtonProps {
  readonly id: string; readonly copiedId: string | null; readonly label: string; readonly copiedLabel: string;
  readonly onCopy: () => void; readonly testId?: string; readonly className?: string;
}

function CopyActionButton({ id, copiedId, label, copiedLabel, onCopy, testId, className }: CopyButtonProps) {
  const copied = copiedId === id;
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onCopy}
      className={cn(TACTILE_BTN, "border border-line bg-card px-3 text-fg-2 hover:bg-raised hover:text-fg", className)}
    >
      {copied ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : <Copy className="size-3.5 shrink-0" aria-hidden="true" />}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}

/**
 * Chrome 138+ Built-in AI(온디바이스 Gemini Nano) 오프라인 크리에이터 작업대.
 * 네트워크 호출 0건, 브라우저 저장소 쓰기 0건으로 동작하며 미지원 환경에서는 로컬 규칙 폴백을 정직하게 안내한다.
 */
export function ChromeGeminiNanoLocalDeck() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);

  const headingId = useId();
  const inputId = useId();
  const abortRef = useRef<AbortController | null>(null);

  const [capabilities, setCapabilities] = useState<ChromeGeminiNanoCapabilities>(INITIAL_CAPABILITIES);
  const [activeTab, setActiveTab] = useState<NanoDeckTab>("balloon");
  const [inputOverrides, setInputOverrides] = useState<Partial<Record<NanoDeckTab, string>>>({});
  const [targetLang, setTargetLang] = useState<BalloonTargetLanguage>("en");
  const [running, setRunning] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [balloonResult, setBalloonResult] = useState<BalloonCompressionResult | null>(null);
  const [translateResult, setTranslateResult] = useState<BalloonTranslationResult | null>(null);
  const [loglineResult, setLoglineResult] = useState<EpisodeLoglineSummaryResult | null>(null);

  useEffect(() => {
    let active = true;
    void probeChromeGeminiNanoCapabilities().then((probed) => { if (active) setCapabilities(probed); });
    return () => { active = false; abortRef.current?.abort(); };
  }, []);

  const defaultSamples = ko ? SAMPLES_KO : SAMPLES_EN;
  const currentInput = inputOverrides[activeTab] ?? defaultSamples[activeTab];
  const activeResult = activeTab === "balloon" ? balloonResult : activeTab === "translate" ? translateResult : loglineResult;
  const apiChips = [
    { label: "Prompt", status: capabilities.prompt },
    { label: "Translator", status: capabilities.translator },
    { label: "Summarizer", status: capabilities.summarizer },
    { label: "Rewriter", status: capabilities.rewriter },
  ] as const;

  const overallBadgeText =
    capabilities.overallStatus === "available"
      ? t("온디바이스 Gemini Nano 사용 가능 · ₩0", "On-Device Gemini Nano Ready · ₩0")
      : capabilities.overallStatus === "downloadable" || capabilities.overallStatus === "downloading"
        ? t("모델 다운로드 가능 · ₩0", "Model Downloadable · ₩0")
        : t("이 브라우저 미지원 · 로컬 규칙 폴백", "Unavailable · Local Rule Fallback");

  async function handleCopy(id: string, value: string): Promise<void> {
    const ok = await copyText(value);
    setCopiedId(ok ? id : null);
    setCopyFeedback(ok ? t("복사됨", "Copied") : t("직접 선택해 복사해 주세요.", "Select and copy manually."));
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
        setCopyFeedback(t("온디바이스 실행 오류가 발생했어요.", "On-device execution error."));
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
      aria-labelledby={headingId}
      className="mt-4 rounded-2xl border border-line bg-card p-3.5 sm:p-4 [word-break:keep-all]"
    >
      <span
        aria-hidden="true"
        data-testid="chrome-nano-banner"
        className="mb-3 block h-28 w-full rounded-2xl bg-raised bg-cover bg-center sm:h-32"
        style={{ backgroundImage: "url('/brand/atelier-editorial/ai-ondevice-nano-desk.webp')" }}
      />

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="size-4 shrink-0 text-accent" aria-hidden="true" />
            <h4 id={headingId} className="text-sm font-bold text-fg sm:text-base">
              {t("Chrome 온디바이스 Gemini Nano", "Chrome On-Device Gemini Nano")}
            </h4>
          </div>
          <p className="text-xs text-fg-2">
            {t("서버 전송 없이 기기 안에서 말풍선·번역·요약을 처리해요.", "Run balloon edits, translation, and loglines offline on device.")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-full bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">
            {t("₩0 기기 내장", "₩0 On-Device")}
          </span>
          <span
            data-testid="chrome-nano-capability-badge"
            className={cn("inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold tabular-nums", availabilityToneClass(capabilities.overallStatus))}
          >
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{overallBadgeText}</span>
          </span>
        </div>
      </div>

      <div role="tablist" aria-label={t("온디바이스 작업 선택", "Select on-device task")} className="mt-3 flex flex-wrap gap-2">
        {TABS.map(({ id, labelKo, labelEn, icon: Icon }) => (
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
            <span>{ko ? labelKo : labelEn}</span>
          </button>
        ))}
      </div>

      <div id={`chrome-nano-panel-${activeTab}`} role="tabpanel" className="mt-3 space-y-3 rounded-xl border border-line bg-panel/80 p-3">
        {activeTab === "translate" ? (
          <div role="group" aria-label={t("번역 대상 언어", "Target language")} className="flex flex-wrap items-center gap-1.5">
            {TARGET_LANGUAGES.map((item) => (
              <button
                key={item.code}
                type="button"
                aria-pressed={targetLang === item.code}
                data-testid={`chrome-nano-lang-${item.code}`}
                onClick={() => setTargetLang(item.code)}
                className={cn(TACTILE_BTN, "px-3", targetLang === item.code ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
              >
                {ko ? item.labelKo : item.labelEn}
              </button>
            ))}
          </div>
        ) : null}

        <div className="space-y-1">
          <label htmlFor={inputId} className="block text-xs font-bold text-fg">{t("입력 원고", "Source Text")}</label>
          <textarea
            id={inputId}
            data-testid="chrome-nano-input"
            rows={activeTab === "logline" ? 4 : 3}
            value={currentInput}
            onChange={(event) => setInputOverrides((prev) => ({ ...prev, [activeTab]: event.target.value }))}
            placeholder={t("대사나 장면 메모를 입력하세요.", "Enter dialogue or scene notes.")}
            className="w-full rounded-xl border border-line bg-card px-3 py-2 text-sm leading-6 text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
            <span>{running ? t("실행 중…", "Running…") : t("온디바이스 실행", "Run On-Device")}</span>
          </button>
          <button
            type="button"
            data-testid="chrome-nano-sample-btn"
            onClick={() => setInputOverrides((prev) => ({ ...prev, [activeTab]: defaultSamples[activeTab] }))}
            className={cn(TACTILE_BTN, "border border-line bg-card px-3.5 text-fg-2 hover:bg-raised hover:text-fg")}
          >
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("샘플", "Sample")}</span>
          </button>
          {running ? (
            <button
              type="button"
              data-testid="chrome-nano-cancel-btn"
              onClick={() => abortRef.current?.abort()}
              className={cn(TACTILE_BTN, "border border-line bg-card px-3 text-fg-2 hover:bg-raised hover:text-fg")}
            >
              <X className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t("취소", "Cancel")}</span>
            </button>
          ) : null}
          {downloadPercent !== null && running ? (
            <span data-testid="chrome-nano-download-progress" className="inline-flex items-center gap-1 text-xs font-semibold text-fg-2 tabular-nums">
              <Download className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>{t(`다운로드 ${downloadPercent}%`, `Downloading ${downloadPercent}%`)}</span>
            </span>
          ) : null}
        </div>

        {activeResult ? (
          <div data-testid="chrome-nano-result" data-engine={activeResult.engineUsed} className="space-y-2.5 rounded-xl border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                data-testid="chrome-nano-engine-badge"
                className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums", activeResult.engineUsed === "chrome-gemini-nano" ? "bg-good/12 text-good" : "bg-raised text-fg-2")}
              >
                {activeResult.engineUsed === "chrome-gemini-nano"
                  ? t("Gemini Nano · ₩0", "Gemini Nano · ₩0")
                  : t("로컬 규칙 폴백 · ₩0", "Local Rule Fallback · ₩0")}
              </span>
              {copyFeedback ? <span className="text-[11px] font-medium text-fg-2">{copyFeedback}</span> : null}
            </div>

            {activeTab === "balloon" && balloonResult ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {balloonResult.variants.map((variant) => (
                  <article key={variant.id} data-testid={`chrome-nano-variant-${variant.id}`} className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-panel p-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-fg-2 tabular-nums">
                        <span>{ko ? variant.labelKo : variant.id}</span>
                        <span>{variant.charCount}{t("자", "ch")}</span>
                      </div>
                      <p className="whitespace-pre-line text-sm font-semibold leading-6 text-fg">{variant.text}</p>
                    </div>
                    <CopyActionButton id={variant.id} copiedId={copiedId} label={t("복사", "Copy")} copiedLabel={t("복사됨", "Copied")} onCopy={() => void handleCopy(variant.id, variant.text)} className="w-full" />
                  </article>
                ))}
              </div>
            ) : null}

            {activeTab === "translate" && translateResult ? (
              <div className="space-y-2">
                {translateResult.machineTranslated && translateResult.translatedText ? (
                  <div data-testid="chrome-nano-translated-output" className="flex flex-col gap-2 rounded-xl border border-accent/50 bg-accent-soft/35 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-0.5">
                      <span className="text-[11px] font-bold text-accent">{t(`${translateResult.targetLabelKo} 번역 초안`, `${targetLang.toUpperCase()} Draft`)}</span>
                      <p className="text-sm font-semibold leading-6 text-fg">{translateResult.translatedText}</p>
                    </div>
                    <CopyActionButton id="translated" copiedId={copiedId} label={t("복사", "Copy")} copiedLabel={t("복사됨", "Copied")} onCopy={() => void handleCopy("translated", translateResult.translatedText ?? "")} className="shrink-0 text-fg" />
                  </div>
                ) : (
                  <div data-testid="chrome-nano-translation-prep" className="rounded-xl border border-line bg-panel p-2.5 text-xs text-fg">
                    <p className="font-bold">{t(`기계 번역 미수행 · ${translateResult.targetLabelKo} 식자 준비`, `Not machine-translated · ${targetLang.toUpperCase()} lettering prep`)}</p>
                  </div>
                )}
              </div>
            ) : null}

            {activeTab === "logline" && loglineResult ? (
              <div data-testid="chrome-nano-logline-output" className="space-y-2 rounded-xl border border-line bg-panel p-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm font-bold leading-6 text-fg">{loglineResult.logline}</p>
                  <CopyActionButton id="logline" copiedId={copiedId} label={t("복사", "Copy")} copiedLabel={t("복사됨", "Copied")} onCopy={() => void handleCopy("logline", loglineResult.logline)} className="shrink-0" />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                  {loglineResult.keywords.map((keyword) => <span key={keyword} className="rounded-full bg-accent-soft px-2.5 py-0.5 font-bold text-accent">#{keyword}</span>)}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <details data-testid="chrome-nano-flags-guide" className="group/nano-flags mt-3 rounded-xl border border-line bg-panel/70">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          <span>{t("브라우저 감지 상세 · Chrome 138+ 플래그", "Browser Capabilities & Chrome 138+ Flags")}</span>
          <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/nano-flags:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className="space-y-2.5 border-t border-line p-3 text-xs leading-5 text-fg-2">
          <p>{ko ? capabilities.browserHintKo : capabilities.browserHintEn}</p>
          <div className="flex flex-wrap items-center gap-1.5" aria-label={t("API 감지 상태", "API detection status")}>
            {apiChips.map((chip) => (
              <span key={chip.label} data-testid={`chrome-nano-api-${chip.label.toLowerCase()}`} className={cn("inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold", availabilityToneClass(chip.status))}>
                <span>{chip.label}</span>
                <span>· {ko ? AVAILABILITY_CHIP[chip.status].ko : AVAILABILITY_CHIP[chip.status].en}</span>
              </span>
            ))}
          </div>
          {CHROME_NANO_SETUP_FLAGS.map((flag) => (
            <div key={flag.id} className="flex flex-col gap-2 rounded-xl border border-line bg-card p-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-0.5">
                <p className="font-bold text-fg">{ko ? flag.labelKo : (FLAG_DESC_EN[flag.id]?.label ?? flag.id)}</p>
                <p className="break-all font-mono text-[11px] text-accent">{flag.url}</p>
              </div>
              <CopyActionButton id={`flag-${flag.id}`} copiedId={copiedId} label={t("복사", "Copy")} copiedLabel={t("복사됨", "Copied")} testId={`chrome-nano-copy-flag-${flag.id}`} onCopy={() => void handleCopy(`flag-${flag.id}`, flag.url)} className="shrink-0 bg-panel text-fg" />
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}

export default ChromeGeminiNanoLocalDeck;
