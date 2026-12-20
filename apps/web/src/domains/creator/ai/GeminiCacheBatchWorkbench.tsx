import { BookOpen, Check, Copy, Download, Eye, FileUp, Globe2, Layers, Play, ShieldCheck } from "lucide-react";
import { useId, useMemo, useRef, useState, type ChangeEvent } from "react";

import { useUserAi } from "@/shared/ai/user-ai-store";
import { copyText } from "@/shared/lib/copy-text";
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
  type GeminiLocalizationLanguage,
  type GeminiSingleCheckResult,
} from "./gemini-cache-batch-engine";

const BTN_SECONDARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg transition-colors hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const BTN_PRIMARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent transition-[background-color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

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
  const initialSample = useMemo(() => createSampleGeminiBatchWorkspace(), []);
  const userAi = useUserAi();
  const bibleInputId = useId();
  const episodesInputId = useId();
  const projectedInputId = useId();
  const cacheRefInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<GeminiBatchWorkflowMode>("continuity-qa");
  const [model, setModel] = useState<GeminiBatchModelId>(GEMINI_DEFAULT_MODEL);
  const [ttlMinutes, setTtlMinutes] = useState<GeminiCacheTtlMinutes>(60);
  const [targetLanguages, setTargetLanguages] = useState<readonly GeminiLocalizationLanguage[]>(["en", "ja"]);
  const [storyBible, setStoryBible] = useState<string>(initialSample.storyBible);
  const [episodesText, setEpisodesText] = useState<string>(initialSample.episodesText);
  const [projectedEpisodeCount, setProjectedEpisodeCount] = useState<number>(10);
  const [cachedContentRef, setCachedContentRef] = useState<string>("");
  const [showDryRunPreview, setShowDryRunPreview] = useState<boolean>(false);
  const [allowUserFundedByok, setAllowUserFundedByok] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedCache, setCopiedCache] = useState<boolean>(false);
  const [runningLiveCheck, setRunningLiveCheck] = useState<boolean>(false);
  const [liveResult, setLiveResult] = useState<GeminiSingleCheckResult | null>(null);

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
    setTargetLanguages((prev) => (prev.includes(code) ? (prev.length > 1 ? prev.filter((item) => item !== code) : prev) : [...prev, code]));
  };

  const handleLoadSample = () => {
    const sample = createSampleGeminiBatchWorkspace();
    setStoryBible(sample.storyBible);
    setEpisodesText(sample.episodesText);
    setProjectedEpisodeCount(10);
    setLiveResult(null);
    setStatusMessage("한국어 웹툰 설정집 샘플(별빛 세탁소의 야간 영업 · 3화 원고)을 불러왔어요.");
  };

  const handleStoryBibleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const content = await readUploadedTextFile(file);
      if (!content.trim()) {
        setStatusMessage("선택한 파일에 읽을 텍스트가 없어요.");
        return;
      }
      setStoryBible(content);
      setStatusMessage(`설정집 파일 '${file.name}'을 현재 세션 편집기에 불러왔어요(기기 저장소에 기록하지 않음).`);
    } catch {
      setStatusMessage("설정집 파일을 읽지 못했어요. UTF-8 .md 또는 .txt 파일인지 확인해 주세요.");
    }
  };

  const handleDownloadJsonl = () => {
    if (!batchOutput.jsonl) {
      setStatusMessage("내려받을 회차 원고가 없어요. 원고를 1화 이상 입력해 주세요.");
      return;
    }
    const filename = `toonstudio-gemini-batch-${mode}.jsonl`;
    const ok = triggerTextFileDownload(filename, `${batchOutput.jsonl}\n`, "application/x-ndjson;charset=utf-8");
    setStatusMessage(
      ok
        ? `Batch API 파일(${filename} · ${batchOutput.entries.length}건)을 내려받았어요.`
        : "현재 환경에서는 파일 내려받기를 시작할 수 없어요. 아래 드라이런 미리보기를 확인해 주세요.",
    );
  };

  const handleCopyCacheJson = async () => {
    const ok = await copyText(JSON.stringify(cachedContentPayload, null, 2));
    setCopiedCache(ok);
    setStatusMessage(
      ok ? "Gemini Context Cache(cachedContents) JSON을 클립보드에 복사했어요." : "클립보드 복사가 차단됐어요. 브라우저 권한을 확인해 주세요.",
    );
  };

  const handleRunSingleEpisodeCheck = async () => {
    if (!keyAccess.allowed) {
      const dryRes = await runSingleEpisodeGeminiCheck({ plan: planInput, executeLive: true, allowUserFundedByok, configuration: userAi.configuration });
      setLiveResult(dryRes);
      setStatusMessage(dryRes.noticeKo);
      return;
    }
    setRunningLiveCheck(true);
    setStatusMessage("1화 단일 회차 시험 요청을 보내고 있어요...");
    try {
      const result = await runSingleEpisodeGeminiCheck({ plan: planInput, episodeIndex: 0, executeLive: true, allowUserFundedByok, configuration: userAi.configuration });
      setLiveResult(result);
      setStatusMessage(result.noticeKo);
    } finally {
      setRunningLiveCheck(false);
    }
  };

  const laneCards = [estimate.lanes.standard, estimate.lanes.batchOnly, estimate.lanes.contextCache, estimate.lanes.combined];
  const keyStatusLabel =
    keyAccess.reason === "ready-free-tier"
      ? `Gemini 무료 키 연결됨 (남은 안전 요청 ${keyAccess.remainingRequests ?? "-"}건)`
      : keyAccess.reason === "ready-user-funded"
        ? "유료 Gemini 키 · 사용자 동의 확인됨"
        : keyAccess.reason === "paid-consent-required"
          ? "유료 Gemini 키 감지 · 동의 전 차단"
          : keyAccess.reason === "budget-blocked"
            ? "무료 일일 안전 한도 도달 · 차단됨"
            : "Gemini 키 미연결 · 드라이런 전용";

  return (
    <section
      id={GEMINI_CACHE_BATCH_ANCHOR}
      data-testid="gemini-cache-batch-workbench"
      aria-labelledby="gemini-cache-batch-title"
      className="scroll-mt-24 min-w-0 rounded-3xl border border-line bg-card/85 p-4 sm:p-6 [word-break:keep-all]"
    >
      <header className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 max-w-2xl space-y-1.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-accent">
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Gemini Context Caching · Batch API 작업대</span>
          </p>
          <h2 id="gemini-cache-batch-title" className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl">
            장편 설정 검수 · 다국어 대사 배치 생성기
          </h2>
          <p className="text-sm leading-6 text-fg-2">
            공유 설정집(Story Bible)을 Context Cache로 묶고 1~50화 회차 작업을 Batch API(.jsonl)로 준비해요. 기본값은 네트워크 호출 없는 드라이런이며, 유료 키를 몰래 호출하지 않아요.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="gemini-batch-policy-badge" className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg">
            <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            <span>기본 드라이런 · Fail-Closed 보호</span>
          </span>
          <span
            data-testid="gemini-batch-key-status"
            className={cn("inline-flex items-center rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums", keyAccess.allowed ? "bg-good/12 text-good" : "bg-warn/12 text-warn")}
          >
            {keyStatusLabel}
          </span>
        </div>
      </header>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div role="group" aria-label="Gemini 배치 작업 모드" className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="gemini-batch-mode-continuity"
            aria-pressed={mode === "continuity-qa"}
            onClick={() => { setMode("continuity-qa"); setLiveResult(null); }}
            className={cn(mode === "continuity-qa" ? BTN_PRIMARY : BTN_SECONDARY)}
          >
            <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
            <span>세계관·말투 검수</span>
          </button>
          <button
            type="button"
            data-testid="gemini-batch-mode-localization"
            aria-pressed={mode === "multilingual-localization"}
            onClick={() => { setMode("multilingual-localization"); setLiveResult(null); }}
            className={cn(mode === "multilingual-localization" ? BTN_PRIMARY : BTN_SECONDARY)}
          >
            <Globe2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>다국어 대사 번역</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="gemini-batch-load-sample-btn" onClick={handleLoadSample} className={BTN_SECONDARY}>
            <BookOpen className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>웹툰 샘플 불러오기</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.txt,text/markdown,text/plain"
            aria-label="설정집 마크다운 또는 텍스트 파일 선택"
            data-testid="gemini-batch-file-input"
            className="sr-only"
            onChange={(event) => void handleStoryBibleFileChange(event)}
          />
          <button type="button" data-testid="gemini-batch-upload-bible-btn" onClick={() => fileInputRef.current?.click()} className={BTN_SECONDARY}>
            <FileUp className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>설정집 .md/.txt 불러오기</span>
          </button>
        </div>
      </div>

      {mode === "multilingual-localization" ? (
        <div role="group" aria-label="번역 대상 언어 다중 선택" data-testid="gemini-batch-language-picker" className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel/70 p-3">
          <span className="text-xs font-bold text-fg-2">대상 언어 (복수 선택 · 용어집·존댓말 유지):</span>
          {GEMINI_LOCALIZATION_LANGUAGES.map((lang) => {
            const active = targetLanguages.includes(lang.code);
            return (
              <button
                key={lang.code}
                type="button"
                data-testid={`gemini-batch-lang-${lang.keySlug}`}
                aria-pressed={active}
                onClick={() => toggleLanguage(lang.code)}
                className={cn("inline-flex min-h-11 items-center rounded-full px-3 text-xs font-bold transition-colors", active ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
              >
                {lang.labelKo}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-panel/70 p-3">
          <p className="text-xs font-bold text-fg-2">모델 선택</p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Gemini 모델 선택">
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

        <div className="rounded-2xl border border-line bg-panel/70 p-3">
          <p className="text-xs font-bold text-fg-2">Context Cache TTL</p>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="캐시 유지 시간 선택">
            {GEMINI_CACHE_TTL_OPTIONS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                data-testid={`gemini-batch-ttl-${minutes}`}
                aria-pressed={ttlMinutes === minutes}
                onClick={() => setTtlMinutes(minutes)}
                className={cn("min-h-11 rounded-lg px-3 text-xs font-bold tabular-nums transition-colors", ttlMinutes === minutes ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised")}
              >
                {minutes}분
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-panel/70 p-3">
          <label htmlFor={projectedInputId} className="block text-xs font-bold text-fg-2">
            배치 계획 회차 수 (1~{GEMINI_BATCH_MAX_EPISODES}화)
          </label>
          <div className="mt-2 flex items-center gap-2">
            <input
              id={projectedInputId}
              data-testid="gemini-batch-episode-count-input"
              type="number"
              min={1}
              max={GEMINI_BATCH_MAX_EPISODES}
              value={projectedEpisodeCount}
              onChange={(event) => setProjectedEpisodeCount(Math.min(GEMINI_BATCH_MAX_EPISODES, Math.max(1, Number(event.target.value) || 1)))}
              className="min-h-11 w-24 rounded-xl border border-line bg-card px-3 text-sm font-bold text-fg tabular-nums"
            />
            <span className="text-xs text-fg-2 tabular-nums">원고 {estimate.parsedEpisodeCount}화 · 예상 요청 {estimate.requestCount}건</span>
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-panel/70 p-3">
          <label htmlFor={cacheRefInputId} className="block text-xs font-bold text-fg-2">선택 cachedContent 이름 (비우면 인라인 포함)</label>
          <input
            id={cacheRefInputId}
            type="text"
            value={cachedContentRef}
            onChange={(event) => setCachedContentRef(event.target.value)}
            placeholder="cachedContents/your-cache-id"
            className="mt-2 min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3"
          />
        </div>
      </div>

      <div className="mt-4 grid gap-3.5 lg:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={bibleInputId} className="flex items-center justify-between text-xs font-bold text-fg">
            <span>공유 Story Bible · 캐릭터 말투 · 용어집</span>
            <span className="text-fg-2 tabular-nums">공유 접두사 {estimate.sharedPrefixTokens.toLocaleString("ko-KR")} 토큰</span>
          </label>
          <textarea
            id={bibleInputId}
            data-testid="gemini-batch-bible-textarea"
            rows={7}
            value={storyBible}
            onChange={(event) => setStoryBible(event.target.value)}
            className="w-full rounded-2xl border border-line bg-panel p-3 text-xs leading-5 text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor={episodesInputId} className="flex items-center justify-between text-xs font-bold text-fg">
            <span>회차 원고 (`=== N화`로 구분 · 최대 50화)</span>
            <span className="text-fg-2 tabular-nums">파싱됨 {estimate.parsedEpisodeCount}화 · .jsonl {batchOutput.entries.length}행</span>
          </label>
          <textarea
            id={episodesInputId}
            data-testid="gemini-batch-episodes-textarea"
            rows={7}
            value={episodesText}
            onChange={(event) => setEpisodesText(event.target.value)}
            className="w-full rounded-2xl border border-line bg-panel p-3 text-xs leading-5 text-fg focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>
      </div>

      <div data-testid="gemini-batch-estimate-card" className="mt-4 rounded-2xl border border-line bg-panel/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">토큰 추정 및 Context Cache + Batch 절감 비교</h3>
          <span
            data-testid="gemini-batch-cache-eligibility"
            className={cn("rounded-full px-2.5 py-1 text-xs font-bold tabular-nums", estimate.cacheEligible ? "bg-good/12 text-good" : "bg-warn/12 text-warn")}
          >
            {estimate.cacheEligible
              ? `Context Cache 조건 충족 (${estimate.sharedPrefixTokens.toLocaleString("ko-KR")} / ${GEMINI_CONTEXT_CACHE_MIN_TOKENS.toLocaleString("ko-KR")}+ 토큰)`
              : `Context Cache 최소 기준 미달 (${estimate.sharedPrefixTokens.toLocaleString("ko-KR")} / ${GEMINI_CONTEXT_CACHE_MIN_TOKENS.toLocaleString("ko-KR")} 토큰)`}
          </span>
        </div>

        <p className="mt-1.5 text-xs text-fg-2 tabular-nums">
          총 요청 {estimate.requestCount}건 ({estimate.effectiveEpisodeCount}화 × {estimate.languageCount}개 작업) · 예상 총 입력 {estimate.totalInputTokens.toLocaleString("ko-KR")}토큰 · 예상 총 출력 {estimate.totalOutputTokens.toLocaleString("ko-KR")}토큰 · TTL {estimate.ttlMinutes}분 ({estimate.ttlSeconds}초)
        </p>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {laneCards.map((lane) => (
            <div key={lane.id} data-testid={`gemini-batch-lane-${lane.id}`} className="rounded-xl border border-line bg-card p-3">
              <p className="text-xs font-bold text-fg">{lane.labelKo}</p>
              <p className="mt-1 text-lg font-extrabold text-accent tabular-nums">
                {lane.relativeInputMultiplier.toFixed(2)}x
                <span className="ml-1.5 text-xs font-bold text-good">
                  {lane.estimatedSavingsPercent > 0 ? `약 ${lane.estimatedSavingsPercent}% 절감` : "기준선"}
                </span>
              </p>
              <p className="mt-1 text-[11px] leading-4 text-fg-2">{lane.noteKo}</p>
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
          <span>개인 유료 청구 Gemini 키로 단일 회차 1건만 시험 실행하는 데 직접 동의합니다.</span>
        </label>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" data-testid="gemini-batch-download-jsonl-btn" onClick={handleDownloadJsonl} className={BTN_PRIMARY}>
          <Download className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Batch .jsonl 내려받기</span>
        </button>

        <button type="button" data-testid="gemini-batch-copy-cache-btn" onClick={() => void handleCopyCacheJson()} className={BTN_SECONDARY}>
          {copiedCache ? <Check className="size-3.5 shrink-0 text-good" aria-hidden="true" /> : <Copy className="size-3.5 shrink-0" aria-hidden="true" />}
          <span>Context Cache JSON 복사</span>
        </button>

        <button type="button" data-testid="gemini-batch-preview-dryrun-btn" aria-pressed={showDryRunPreview} onClick={() => setShowDryRunPreview((prev) => !prev)} className={BTN_SECONDARY}>
          <Eye className="size-3.5 shrink-0" aria-hidden="true" />
          <span>드라이런 요청 미리보기</span>
        </button>

        <button type="button" data-testid="gemini-batch-live-check-btn" disabled={runningLiveCheck} onClick={() => void handleRunSingleEpisodeCheck()} className={cn(BTN_SECONDARY, "bg-raised disabled:opacity-60")}>
          <Play className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>{runningLiveCheck ? "단일 회차 시험 중..." : "단일 회차 시험 실행"}</span>
        </button>

        {keyAccess.reason === "no-key" || keyAccess.reason === "unverified-policy" ? (
          <Link href="/settings/ai" data-testid="gemini-batch-settings-link" className="inline-flex min-h-11 items-center rounded-xl bg-accent-soft px-3 text-xs font-bold text-accent hover:opacity-90">
            /settings/ai에서 Gemini 키 연결 →
          </Link>
        ) : null}
      </div>

      {statusMessage ? (
        <p role="status" aria-live="polite" data-testid="gemini-batch-status" className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg">
          {statusMessage}
        </p>
      ) : null}

      {showDryRunPreview ? (
        <div data-testid="gemini-batch-dryrun-preview" className="mt-3 rounded-2xl border border-line bg-panel p-3">
          <p className="text-xs font-bold text-fg tabular-nums">
            드라이런 요청 JSON (네트워크 0건 · {dryRunPayload.episodeKey} · 예상 {dryRunPayload.estimatedInputTokens.toLocaleString("ko-KR")}토큰)
          </p>
          <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg-2">
            {JSON.stringify(dryRunPayload, null, 2)}
          </pre>
        </div>
      ) : null}

      {liveResult?.outputText ? (
        <div data-testid="gemini-batch-live-output" className="mt-3 rounded-2xl border border-good/40 bg-panel p-3">
          <p className="text-xs font-bold text-good">단일 회차 시험 응답 ({liveResult.model} · {liveResult.episodeKey})</p>
          <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg">{liveResult.outputText}</pre>
        </div>
      ) : null}
    </section>
  );
}

export default GeminiCacheBatchWorkbench;
