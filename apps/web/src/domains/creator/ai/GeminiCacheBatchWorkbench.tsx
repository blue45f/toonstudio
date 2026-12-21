import { BookOpen, Check, ChevronDown, Copy, Download, FileUp, Globe2, Layers, Play, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { useId, useMemo, useRef, useState, type ChangeEvent } from "react";

import { useUserAi } from "@/shared/ai/user-ai-store";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

import {
  GEMINI_BATCH_MAX_EPISODES,
  GEMINI_BATCH_MODELS,
  GEMINI_CACHE_BATCH_ANCHOR,
  GEMINI_CACHE_TTL_OPTIONS,
  GEMINI_CONTEXT_CACHE_MIN_TOKENS,
  GEMINI_DEFAULT_MODEL,
  GEMINI_LOCALIZATION_LANGUAGES,
  buildGeminiBatchJsonl,
  buildGeminiCachedContentPayload,
  buildSingleEpisodeDryRunPayload,
  createSampleGeminiBatchWorkspace,
  estimateGeminiCacheBatchPlan,
  parseEpisodeScriptsInput,
  resolveGeminiSingleCheckAccess,
  runSingleEpisodeGeminiCheck,
  type GeminiBatchModelId,
  type GeminiBatchWorkflowMode,
  type GeminiCacheTtlMinutes,
  type GeminiCostLaneEstimate,
  type GeminiLocalizationLanguage,
  type GeminiSingleCheckResult,
} from "./gemini-cache-batch-engine";

const BTN_SECONDARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const BTN_PRIMARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent transition-[background-color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const DISCLOSURE_SUMMARY =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden";

const EN_SAMPLE_BIBLE =
  "Series: Midnight Laundromat\nLead: Haewon (calm night-shift owner, dry wit)\nCo-lead: Seojin (regular customer, polite tone)\nRule: Only lost memories are washed after midnight; never invent extra magic.";
const EN_SAMPLE_EPISODES =
  "=== Episode 1\nHaewon: Doors lock at midnight. Leave the coat on the counter.\nSeojin: Did you find the brass key in the lining?\n=== Episode 2\nHaewon: The stain faded, yet the watch still stopped at 12:04.";

const LANE_LABELS_EN: Readonly<Record<GeminiCostLaneEstimate["id"], string>> = Object.freeze({
  standard: "Standard",
  "batch-only": "Batch Only",
  "context-cache": "Context Cache",
  combined: "Cache + Batch",
});

const LANG_LABELS_EN: Readonly<Record<GeminiLocalizationLanguage, string>> = Object.freeze({
  en: "English (EN)",
  ja: "Japanese (JA)",
  "zh-TW": "Traditional Chinese (ZH-TW)",
  es: "Spanish (ES)",
  id: "Indonesian (ID)",
  th: "Thai (TH)",
});

function triggerTextFileDownload(filename: string, content: string, mimeType: string): boolean {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return false;
  const objectUrl = URL.createObjectURL(new Blob([content], { type: mimeType }));
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return true;
  } catch {
    return false;
  } finally {
    globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  }
}

async function readUploadedTextFile(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("file-read-failed"));
    reader.readAsText(file, "utf-8");
  });
}

/**
 * `/studio/ai-lab#gemini-cache-batch` — Gemini Context Caching + Batch API 작업대.
 * 브라우저 저장소(localStorage/IndexedDB)에 쓰지 않으며, 기본값은 네트워크 0건 드라이런으로 동작한다.
 */
export function GeminiCacheBatchWorkbench() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);

  const initialSample = useMemo(() => createSampleGeminiBatchWorkspace(), []);
  const userAi = useUserAi();
  const titleId = useId();
  const bibleInputId = useId();
  const episodesInputId = useId();
  const projectedInputId = useId();
  const cacheRefInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<GeminiBatchWorkflowMode>("continuity-qa");
  const [model, setModel] = useState<GeminiBatchModelId>(GEMINI_DEFAULT_MODEL);
  const [ttlMinutes, setTtlMinutes] = useState<GeminiCacheTtlMinutes>(60);
  const [targetLanguages, setTargetLanguages] = useState<readonly GeminiLocalizationLanguage[]>(["en", "ja"]);
  const [storyBibleOverride, setStoryBibleOverride] = useState<string | null>(null);
  const [episodesOverride, setEpisodesOverride] = useState<string | null>(null);
  const [projectedEpisodeCount, setProjectedEpisodeCount] = useState<number>(10);
  const [cachedContentRef, setCachedContentRef] = useState<string>("");
  const [allowUserFundedByok, setAllowUserFundedByok] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedCache, setCopiedCache] = useState<boolean>(false);
  const [runningLiveCheck, setRunningLiveCheck] = useState<boolean>(false);
  const [liveResult, setLiveResult] = useState<GeminiSingleCheckResult | null>(null);

  const storyBible = storyBibleOverride ?? (ko ? initialSample.storyBible : EN_SAMPLE_BIBLE);
  const episodesText = episodesOverride ?? (ko ? initialSample.episodesText : EN_SAMPLE_EPISODES);

  const parsedEpisodes = useMemo(() => parseEpisodeScriptsInput(episodesText), [episodesText]);
  const planInput = useMemo(
    () => ({
      mode,
      model,
      storyBible,
      episodes: parsedEpisodes,
      targetLanguages,
      ttlMinutes,
      projectedEpisodeCount,
      cachedContentRef: cachedContentRef.trim() || null,
    }),
    [mode, model, storyBible, parsedEpisodes, targetLanguages, ttlMinutes, projectedEpisodeCount, cachedContentRef],
  );

  const estimate = useMemo(() => estimateGeminiCacheBatchPlan(planInput), [planInput]);
  const cachedContentPayload = useMemo(() => buildGeminiCachedContentPayload(planInput), [planInput]);
  const batchOutput = useMemo(() => buildGeminiBatchJsonl(planInput), [planInput]);
  const dryRunPayload = useMemo(() => buildSingleEpisodeDryRunPayload(planInput, 0), [planInput]);
  const keyAccess = useMemo(
    () => resolveGeminiSingleCheckAccess(userAi.configuration, { allowUserFundedByok }),
    [userAi.configuration, allowUserFundedByok],
  );

  const toggleLanguage = (code: GeminiLocalizationLanguage) => {
    setTargetLanguages((prev) =>
      prev.includes(code) ? (prev.length > 1 ? prev.filter((item) => item !== code) : prev) : [...prev, code],
    );
  };

  const handleLoadSample = () => {
    const sample = createSampleGeminiBatchWorkspace();
    setStoryBibleOverride(ko ? sample.storyBible : EN_SAMPLE_BIBLE);
    setEpisodesOverride(ko ? sample.episodesText : EN_SAMPLE_EPISODES);
    setProjectedEpisodeCount(10);
    setLiveResult(null);
    setStatusMessage(t("웹툰 설정집 샘플(3화)을 불러왔어요.", "Loaded the 3-episode sample workspace."));
  };

  const handleStoryBibleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const content = await readUploadedTextFile(file);
      if (!content.trim()) {
        setStatusMessage(t("선택한 파일에 텍스트가 없어요.", "Selected file has no readable text."));
        return;
      }
      setStoryBibleOverride(content);
      setStatusMessage(
        t(`'${file.name}' 파일을 세션 편집기에 불러왔어요.`, `Loaded '${file.name}' into session memory.`),
      );
    } catch {
      setStatusMessage(t("UTF-8 .md 또는 .txt 파일인지 확인해 주세요.", "Check that the file is UTF-8 .md or .txt."));
    }
  };

  const handleDownloadJsonl = () => {
    if (!batchOutput.jsonl) {
      setStatusMessage(t("원고를 1화 이상 입력해 주세요.", "Enter at least one episode script first."));
      return;
    }
    const filename = `toonstudio-gemini-batch-${mode}.jsonl`;
    const ok = triggerTextFileDownload(filename, `${batchOutput.jsonl}\n`, "application/x-ndjson;charset=utf-8");
    setStatusMessage(
      ok
        ? t(`Batch 파일(${filename} · ${batchOutput.entries.length}건)을 저장했어요.`, `Saved ${filename} (${batchOutput.entries.length} items).`)
        : t("파일 저장을 시작할 수 없어요. 드라이런 JSON을 확인해 주세요.", "Download blocked. Check the dry-run JSON below."),
    );
  };

  const handleCopyCacheJson = async () => {
    const ok = await copyText(JSON.stringify(cachedContentPayload, null, 2));
    setCopiedCache(ok);
    setStatusMessage(
      ok ? t("Context Cache JSON을 복사했어요.", "Copied Context Cache JSON.") : t("클립보드 복사가 차단됐어요.", "Clipboard copy was blocked."),
    );
  };

  const handleRunSingleEpisodeCheck = async () => {
    if (!keyAccess.allowed) {
      const dryRes = await runSingleEpisodeGeminiCheck({ plan: planInput, executeLive: true, allowUserFundedByok, configuration: userAi.configuration });
      setLiveResult(dryRes);
      setStatusMessage(ko ? dryRes.noticeKo : "Dry-run only: connect a Gemini key in /settings/ai or opt in first.");
      return;
    }
    setRunningLiveCheck(true);
    setStatusMessage(t("1화 시험 요청을 보내는 중이에요...", "Running 1-episode check..."));
    try {
      const result = await runSingleEpisodeGeminiCheck({ plan: planInput, episodeIndex: 0, executeLive: true, allowUserFundedByok, configuration: userAi.configuration });
      setLiveResult(result);
      setStatusMessage(ko ? result.noticeKo : result.ok ? "Completed 1-episode check." : "Request blocked or failed.");
    } finally {
      setRunningLiveCheck(false);
    }
  };

  const laneCards = [estimate.lanes.standard, estimate.lanes.batchOnly, estimate.lanes.contextCache, estimate.lanes.combined];
  const keyStatusLabel =
    keyAccess.reason === "ready-free-tier"
      ? t(`무료 키 연결됨 (${keyAccess.remainingRequests ?? "-"}건)`, `Free Key (${keyAccess.remainingRequests ?? "-"} left)`)
      : keyAccess.reason === "ready-user-funded"
        ? t("유료 키 동의됨", "Paid Key Consented")
        : keyAccess.reason === "paid-consent-required"
          ? t("유료 키 · 동의 전 차단", "Paid Key · Blocked")
          : keyAccess.reason === "budget-blocked"
            ? t("일일 한도 도달", "Daily Limit Reached")
            : t("키 미연결 · 드라이런", "No Key · Dry-Run");

  const numberLocale = ko ? "ko-KR" : "en-US";

  return (
    <section
      id={GEMINI_CACHE_BATCH_ANCHOR}
      data-testid="gemini-cache-batch-workbench"
      aria-labelledby={titleId}
      className="scroll-mt-24 min-w-0 rounded-3xl border border-line bg-card/85 p-4 sm:p-6 [word-break:keep-all]"
    >
      <span
        aria-hidden="true"
        data-testid="gemini-cache-batch-banner"
        className="mb-3 block h-28 w-full rounded-2xl bg-raised bg-cover bg-center sm:h-32"
        style={{ backgroundImage: "url('/brand/atelier-editorial/ai-mode-cache-batch.webp')" }}
      />

      <header className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl">
            {t("장편 검수 · 다국어 배치", "Series QA & Multilingual Batch")}
          </h2>
          <p className="text-sm text-fg-2">
            {t("설정집을 캐시로 묶어 50화 배치(.jsonl)를 만들어요.", "Cache your Story Bible for up to 50-episode .jsonl batches.")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("캐시·배치 50% 절감", "50% Cache + Batch")}</span>
          </span>
          <span data-testid="gemini-batch-policy-badge" className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-3 py-1 text-xs font-bold text-fg">
            <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            <span>{t("드라이런 · Fail-Closed", "Dry-Run · Fail-Closed")}</span>
          </span>
          <span
            data-testid="gemini-batch-key-status"
            className={cn("inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold tabular-nums", keyAccess.allowed ? "bg-good/12 text-good" : "bg-warn/12 text-warn")}
          >
            {keyStatusLabel}
          </span>
        </div>
      </header>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={t("배치 작업 모드", "Batch workflow mode")} className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="gemini-batch-mode-continuity"
            aria-pressed={mode === "continuity-qa"}
            onClick={() => { setMode("continuity-qa"); setLiveResult(null); }}
            className={cn(mode === "continuity-qa" ? BTN_PRIMARY : BTN_SECONDARY)}
          >
            <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("세계관·말투 검수", "Continuity QA")}</span>
          </button>
          <button
            type="button"
            data-testid="gemini-batch-mode-localization"
            aria-pressed={mode === "multilingual-localization"}
            onClick={() => { setMode("multilingual-localization"); setLiveResult(null); }}
            className={cn(mode === "multilingual-localization" ? BTN_PRIMARY : BTN_SECONDARY)}
          >
            <Globe2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("다국어 대사 번역", "Multilingual Translation")}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="gemini-batch-load-sample-btn" onClick={handleLoadSample} className={BTN_SECONDARY}>
            <BookOpen className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>{t("샘플", "Sample")}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.txt,text/markdown,text/plain"
            aria-label={t("설정집 마크다운 또는 텍스트 파일 선택", "Select Story Bible .md or .txt file")}
            data-testid="gemini-batch-file-input"
            className="sr-only"
            onChange={(event) => void handleStoryBibleFileChange(event)}
          />
          <button type="button" data-testid="gemini-batch-upload-bible-btn" onClick={() => fileInputRef.current?.click()} className={BTN_SECONDARY}>
            <FileUp className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>{t("설정집 파일", "Upload Bible")}</span>
          </button>
        </div>
      </div>

      {mode === "multilingual-localization" ? (
        <div role="group" aria-label={t("번역 대상 언어", "Target languages")} data-testid="gemini-batch-language-picker" className="mt-3 flex flex-wrap items-center gap-1.5 rounded-2xl border border-line bg-panel/70 p-2.5">
          <span className="px-1 text-xs font-bold text-fg-2">{t("언어", "Lang")}</span>
          {GEMINI_LOCALIZATION_LANGUAGES.map((item) => {
            const active = targetLanguages.includes(item.code);
            return (
              <button
                key={item.code}
                type="button"
                data-testid={`gemini-batch-lang-${item.keySlug}`}
                aria-pressed={active}
                onClick={() => toggleLanguage(item.code)}
                className={cn("inline-flex min-h-11 items-center rounded-full px-3 text-xs font-bold transition-colors", active ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
              >
                {ko ? item.labelKo : LANG_LABELS_EN[item.code]}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={bibleInputId} className="flex items-center justify-between text-xs font-bold text-fg">
            <span>{t("설정집 · 용어집", "Story Bible & Glossary")}</span>
            <span className="text-fg-2 tabular-nums">{estimate.sharedPrefixTokens.toLocaleString(numberLocale)}t</span>
          </label>
          <textarea
            id={bibleInputId}
            data-testid="gemini-batch-bible-textarea"
            rows={5}
            value={storyBible}
            onChange={(event) => setStoryBibleOverride(event.target.value)}
            className="w-full rounded-2xl border border-line bg-panel p-3 text-xs leading-5 text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor={episodesInputId} className="flex items-center justify-between text-xs font-bold text-fg">
            <span>{t("회차 원고 (`=== N화` 구분)", "Episode Scripts (`=== Episode N`)")}</span>
            <span className="text-fg-2 tabular-nums">
              {t(`${estimate.parsedEpisodeCount}화 · ${batchOutput.entries.length}행`, `${estimate.parsedEpisodeCount} ep · ${batchOutput.entries.length} rows`)}
            </span>
          </label>
          <textarea
            id={episodesInputId}
            data-testid="gemini-batch-episodes-textarea"
            rows={5}
            value={episodesText}
            onChange={(event) => setEpisodesOverride(event.target.value)}
            className="w-full rounded-2xl border border-line bg-panel p-3 text-xs leading-5 text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>
      </div>

      <div data-testid="gemini-batch-estimate-card" className="mt-4 rounded-2xl border border-line bg-panel/75 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-fg tabular-nums">
            {t(`${estimate.requestCount}건 · 입력 ${estimate.totalInputTokens.toLocaleString(numberLocale)}t · TTL ${estimate.ttlMinutes}분`, `${estimate.requestCount} reqs · ${estimate.totalInputTokens.toLocaleString(numberLocale)} in-tokens · TTL ${estimate.ttlMinutes}m`)}
          </span>
          <span
            data-testid="gemini-batch-cache-eligibility"
            className={cn("rounded-full px-2.5 py-1 text-xs font-bold tabular-nums", estimate.cacheEligible ? "bg-good/12 text-good" : "bg-warn/12 text-warn")}
          >
            {estimate.cacheEligible
              ? t(`캐시 충족 (${estimate.sharedPrefixTokens.toLocaleString(numberLocale)}/${GEMINI_CONTEXT_CACHE_MIN_TOKENS.toLocaleString(numberLocale)}+)`, `Cache Ready (${estimate.sharedPrefixTokens.toLocaleString(numberLocale)}/${GEMINI_CONTEXT_CACHE_MIN_TOKENS.toLocaleString(numberLocale)}+)`)
              : t(`캐시 미달 (${estimate.sharedPrefixTokens.toLocaleString(numberLocale)}/${GEMINI_CONTEXT_CACHE_MIN_TOKENS.toLocaleString(numberLocale)})`, `Below Min (${estimate.sharedPrefixTokens.toLocaleString(numberLocale)}/${GEMINI_CONTEXT_CACHE_MIN_TOKENS.toLocaleString(numberLocale)})`)}
          </span>
        </div>

        <div className="mt-2.5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {laneCards.map((lane) => (
            <div key={lane.id} data-testid={`gemini-batch-lane-${lane.id}`} className="flex items-baseline justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2.5">
              <span className="text-xs font-bold text-fg">{ko ? lane.labelKo : LANE_LABELS_EN[lane.id]}</span>
              <span className="text-sm font-extrabold text-accent tabular-nums">
                {lane.relativeInputMultiplier.toFixed(2)}x
                {lane.estimatedSavingsPercent > 0 ? (
                  <span className="ml-1 text-[11px] font-bold text-good">-{lane.estimatedSavingsPercent}%</span>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      </div>

      {keyAccess.reason === "paid-consent-required" || keyAccess.reason === "ready-user-funded" ? (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-warn/40 bg-warn/12 px-3 py-2 text-xs font-semibold text-fg">
          <input
            type="checkbox"
            data-testid="gemini-batch-paid-consent-checkbox"
            checked={allowUserFundedByok}
            onChange={(event) => setAllowUserFundedByok(event.target.checked)}
            className="size-4 accent-accent"
          />
          <span>{t("유료 Gemini 키로 1화 시험 호출에 직접 동의해요.", "Consent to a 1-episode check on my paid Gemini key.")}</span>
        </label>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" data-testid="gemini-batch-download-jsonl-btn" onClick={handleDownloadJsonl} className={BTN_PRIMARY}>
          <Download className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t("Batch .jsonl 저장", "Download .jsonl")}</span>
        </button>

        <button type="button" data-testid="gemini-batch-copy-cache-btn" onClick={() => void handleCopyCacheJson()} className={BTN_SECONDARY}>
          {copiedCache ? <Check className="size-3.5 shrink-0 text-good" aria-hidden="true" /> : <Copy className="size-3.5 shrink-0" aria-hidden="true" />}
          <span>{t("Cache JSON 복사", "Copy Cache JSON")}</span>
        </button>

        <button type="button" data-testid="gemini-batch-live-check-btn" disabled={runningLiveCheck} onClick={() => void handleRunSingleEpisodeCheck()} className={cn(BTN_SECONDARY, "bg-raised disabled:opacity-60")}>
          <Play className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>{runningLiveCheck ? t("시험 중...", "Running...") : t("1화 시험 실행", "Test 1 Episode")}</span>
        </button>

        {keyAccess.reason === "no-key" || keyAccess.reason === "unverified-policy" ? (
          <Link href="/settings/ai" data-testid="gemini-batch-settings-link" className="inline-flex min-h-11 items-center rounded-xl bg-accent-soft px-3 text-xs font-bold text-accent hover:opacity-90">
            {t("Gemini 키 연결 →", "Connect Gemini Key →")}
          </Link>
        ) : null}
      </div>

      <div className="mt-3 space-y-2">
        <details data-testid="gemini-batch-advanced-options" className="group/adv rounded-2xl border border-line bg-panel/70">
          <summary className={DISCLOSURE_SUMMARY}>
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>{t("모델 · TTL · 회차 옵션", "Model · TTL · Options")}</span>
            </span>
            <span className="inline-flex items-center gap-2 text-fg-2 tabular-nums">
              <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold">
                {model} · {ttlMinutes}{t("분", "m")} · {projectedEpisodeCount}{t("화", "ep")}
              </span>
              <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/adv:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </span>
          </summary>
          <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs font-bold text-fg-2">{t("모델", "Model")}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t("Gemini 모델 선택", "Select Gemini model")}>
                {GEMINI_BATCH_MODELS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={model === item.id}
                    onClick={() => setModel(item.id)}
                    className={cn("min-h-11 rounded-lg px-2.5 text-xs font-bold transition-colors", model === item.id ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised")}
                  >
                    {item.labelKo}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-fg-2">TTL</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t("캐시 유지 시간", "Cache TTL")}>
                {GEMINI_CACHE_TTL_OPTIONS.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    data-testid={`gemini-batch-ttl-${minutes}`}
                    aria-pressed={ttlMinutes === minutes}
                    onClick={() => setTtlMinutes(minutes)}
                    className={cn("min-h-11 rounded-lg px-3 text-xs font-bold tabular-nums transition-colors", ttlMinutes === minutes ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised")}
                  >
                    {minutes}{t("분", "m")}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor={projectedInputId} className="block text-xs font-bold text-fg-2">
                {t(`계획 회차 (1~${GEMINI_BATCH_MAX_EPISODES})`, `Episodes (1–${GEMINI_BATCH_MAX_EPISODES})`)}
              </label>
              <input
                id={projectedInputId}
                data-testid="gemini-batch-episode-count-input"
                type="number"
                min={1}
                max={GEMINI_BATCH_MAX_EPISODES}
                value={projectedEpisodeCount}
                onChange={(event) => setProjectedEpisodeCount(Math.min(GEMINI_BATCH_MAX_EPISODES, Math.max(1, Number(event.target.value) || 1)))}
                className="mt-1.5 min-h-11 w-24 rounded-xl border border-line bg-card px-3 text-sm font-bold text-fg tabular-nums"
              />
            </div>

            <div>
              <label htmlFor={cacheRefInputId} className="block text-xs font-bold text-fg-2">
                {t("cachedContent 이름 (선택)", "cachedContent Ref (optional)")}
              </label>
              <input
                id={cacheRefInputId}
                type="text"
                value={cachedContentRef}
                onChange={(event) => setCachedContentRef(event.target.value)}
                placeholder="cachedContents/your-cache-id"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3"
              />
            </div>
          </div>
        </details>

        <details data-testid="gemini-batch-dryrun-disclosure" className="group/dry rounded-2xl border border-line bg-panel/70">
          <summary data-testid="gemini-batch-preview-dryrun-btn" className={DISCLOSURE_SUMMARY}>
            <span className="tabular-nums">
              {t(`드라이런 요청 JSON (${dryRunPayload.episodeKey} · 네트워크 0건)`, `Dry-Run Request JSON (${dryRunPayload.episodeKey} · 0 network)`)}
            </span>
            <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/dry:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div data-testid="gemini-batch-dryrun-preview" className="border-t border-line p-3">
            <pre className="max-h-60 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg-2">
              {JSON.stringify(dryRunPayload, null, 2)}
            </pre>
          </div>
        </details>
      </div>

      {statusMessage ? (
        <p role="status" aria-live="polite" data-testid="gemini-batch-status" className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg">
          {statusMessage}
        </p>
      ) : null}

      {liveResult?.outputText ? (
        <div data-testid="gemini-batch-live-output" className="mt-3 rounded-2xl border border-good/40 bg-panel p-3">
          <p className="text-xs font-bold text-good">
            {t(`1화 시험 응답 (${liveResult.model} · ${liveResult.episodeKey})`, `1-Episode Output (${liveResult.model} · ${liveResult.episodeKey})`)}
          </p>
          <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg">{liveResult.outputText}</pre>
        </div>
      ) : null}
    </section>
  );
}

export default GeminiCacheBatchWorkbench;
