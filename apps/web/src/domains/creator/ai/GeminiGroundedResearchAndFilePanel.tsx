import { BookOpen, CheckCircle2, ExternalLink, Eye, FileCheck2, FileUp, Globe, Play, Search, ShieldCheck, Trash2 } from "lucide-react";
import { useId, useMemo, useRef, useState, type ChangeEvent } from "react";

import {
  auditManuscriptFileWithGemini,
  buildManuscriptAuditDryRunPayload,
  buildOfflineHistoricalPropChecklist,
  GEMINI_ERA_GENRE_OPTIONS,
  GEMINI_FILES_ALLOWED_MIME_TYPES,
  GEMINI_GROUNDING_FILES_ANCHOR,
  GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO,
  GEMINI_TOOLS_ALLOWED_MODELS,
  resolveGeminiToolsAccess,
  runGeminiGroundedFactCheck,
  validateGeminiUploadFile,
  type GeminiGroundedFactCheckResult,
  type GeminiManuscriptAuditResult,
  type GeminiResearchEraGenre,
  type GeminiToolsModelId,
} from "@/shared/ai/gemini-native-tools-files";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

type ActiveTab = "grounding" | "files";

const BTN_PRIMARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent transition-[background-color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:transform-none";
const BTN_SECONDARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg transition-colors hover:bg-raised enabled:active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:transform-none";

function formatBytesKo(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

/**
 * `/studio/ai-lab#gemini-grounding-files` — Gemini Search Grounding · URL Context · Resumable Files API(자동 삭제) 패널.
 * 마운트 시 네트워크 호출·브라우저 저장소 쓰기 0건으로 ₩0 오프라인 고증 체크리스트와 드라이런을 먼저 제공한다.
 */
export function GeminiGroundedResearchAndFilePanel() {
  const userAi = useUserAi();
  const topicInputId = useId();
  const focusNoteId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>("grounding");
  const [model, setModel] = useState<GeminiToolsModelId>("gemini-2.5-flash");
  const [allowUserFundedByok, setAllowUserFundedByok] = useState<boolean>(false);
  const [thumbHidden, setThumbHidden] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [topic, setTopic] = useState<string>("조선 후기 한양 포도청 관복과 호패 규격");
  const [eraOrGenre, setEraOrGenre] = useState<GeminiResearchEraGenre>("joseon-historical");
  const [referenceUrls, setReferenceUrls] = useState<readonly [string, string, string]>(["", "", ""]);
  const [showGroundingDryRun, setShowGroundingDryRun] = useState<boolean>(false);
  const [runningGrounding, setRunningGrounding] = useState<boolean>(false);
  const [groundingResult, setGroundingResult] = useState<GeminiGroundedFactCheckResult | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileValidationError, setFileValidationError] = useState<string | null>(null);
  const [focusNoteKo, setFocusNoteKo] = useState<string>("1화 도입부 훅 강도와 모바일 말풍선 가독성을 집중 점검해 주세요.");
  const [autoDeleteRemoteFile, setAutoDeleteRemoteFile] = useState<boolean>(true);
  const [showFilesDryRun, setShowFilesDryRun] = useState<boolean>(false);
  const [runningFileAudit, setRunningFileAudit] = useState<boolean>(false);
  const [fileAuditResult, setFileAuditResult] = useState<GeminiManuscriptAuditResult | null>(null);

  const keyAccess = useMemo(
    () => resolveGeminiToolsAccess(userAi.configuration, { allowUserFundedByok }),
    [userAi.configuration, allowUserFundedByok],
  );
  const checklist = useMemo(
    () => buildOfflineHistoricalPropChecklist(topic, eraOrGenre, { model, referenceUrls }),
    [topic, eraOrGenre, model, referenceUrls],
  );
  const fileDryRunPayload = useMemo(
    () => buildManuscriptAuditDryRunPayload(selectedFile ? { name: selectedFile.name, size: selectedFile.size, type: selectedFile.type } : null, model, focusNoteKo),
    [selectedFile, model, focusNoteKo],
  );

  const handleReferenceUrlChange = (index: 0 | 1 | 2, value: string) => {
    setReferenceUrls((prev) => {
      const next: [string, string, string] = [prev[0], prev[1], prev[2]];
      next[index] = value;
      return next;
    });
  };

  const handleRunGroundedFactCheck = async () => {
    setRunningGrounding(true);
    setStatusMessage(keyAccess.allowed ? "Google Search Grounding으로 고증 자료를 조회하고 있어요..." : null);
    try {
      const result = await runGeminiGroundedFactCheck({
        topic, eraOrGenre, referenceUrls, model, configuration: userAi.configuration, allowUserFundedByok,
      });
      setGroundingResult(result);
      setStatusMessage(result.ok ? `${result.model} 검색 그라운딩 고증 조회를 마쳤어요(출처 ${result.citations.length}건).` : result.errorKo);
    } finally {
      setRunningGrounding(false);
    }
  };

  const handleFileSelected = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    setFileAuditResult(null);
    if (!file) return;
    const checked = validateGeminiUploadFile(file);
    if (!checked.ok) {
      setSelectedFile(null);
      setFileValidationError(checked.errorKo);
      setStatusMessage(checked.errorKo);
      return;
    }
    setSelectedFile(file);
    setFileValidationError(null);
    setStatusMessage(`검수 대상 '${file.name}' (${formatBytesKo(file.size)})을 선택했어요. 실행 전까지 업로드하지 않아요.`);
  };

  const handleRunFileAudit = async () => {
    if (!selectedFile) {
      setStatusMessage("먼저 검수할 PDF, 이미지, 또는 예고편 영상 파일(최대 20MiB)을 선택해 주세요.");
      return;
    }
    setRunningFileAudit(true);
    setStatusMessage(keyAccess.allowed ? "원고 파일을 임시 업로드하고 검수 후 자동 삭제를 진행해요..." : null);
    try {
      const result = await auditManuscriptFileWithGemini({
        file: selectedFile, model, focusNoteKo, autoDeleteRemoteFile, configuration: userAi.configuration, allowUserFundedByok,
      });
      setFileAuditResult(result);
      setStatusMessage(result.ok ? `원고 검수를 마쳤어요.${result.remoteFileDeleted ? " 원격 임시 파일도 즉시 삭제했어요." : ""}` : result.errorKo);
    } finally {
      setRunningFileAudit(false);
    }
  };

  const keyStatusLabel =
    keyAccess.reason === "ready-free-tier"
      ? `Gemini 무료 키 연결됨 (남은 안전 요청 ${keyAccess.remainingRequests ?? "-"}건)`
      : keyAccess.reason === "ready-user-funded"
        ? "유료 Gemini 키 · 사용자 동의 확인됨"
        : keyAccess.reason === "paid-consent-required"
          ? "유료 Gemini 키 감지 · 동의 전 차단"
          : keyAccess.reason === "budget-blocked"
            ? "무료 일일 안전 한도 도달 · 차단됨"
            : "Gemini 키 미연결 · ₩0 오프라인·드라이런";

  return (
    <section
      id={GEMINI_GROUNDING_FILES_ANCHOR}
      data-testid="gemini-grounding-files-panel"
      aria-labelledby="gemini-grounding-files-title"
      className="scroll-mt-24 min-w-0 rounded-3xl border border-line bg-card/85 p-4 sm:p-6 [word-break:keep-all]"
    >
      <header className="flex flex-col gap-4 border-b border-line pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          {!thumbHidden ? (
            <img
              src="/brand/atelier-editorial/ai-grounded-archive-desk.webp"
              alt="웹툰 고증 자료와 원고 검수 작업대"
              width={88}
              height={64}
              loading="lazy"
              decoding="async"
              data-testid="gemini-grounding-thumb"
              onError={() => setThumbHidden(true)}
              className="hidden h-16 w-[88px] shrink-0 rounded-2xl object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 sm:block"
            />
          ) : null}
          <div className="min-w-0 max-w-2xl space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-accent">
              <Search className="size-3.5 shrink-0" aria-hidden="true" />
              <span>Gemini Search Grounding · URL Context · Files API</span>
            </p>
            <h2 id="gemini-grounding-files-title" className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl">
              웹툰 고증 출처 확인 · 원고 파일 자동 삭제 검수
            </h2>
            <p className="text-sm leading-6 text-fg-2">
              시대·전문직 고증은 공개 출처 링크와 함께 확인하고, PDF·이미지·예고편 파일은 임시 업로드 검수 직후 원격 파일을 자동으로 삭제해요.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg">
            <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            <span>Fail-Closed · 자동 삭제</span>
          </span>
          <span
            data-testid="gemini-grounding-key-status"
            className={cn("inline-flex items-center rounded-full px-3 py-1.5 text-xs font-semibold tabular-nums", keyAccess.allowed ? "bg-good/12 text-good" : "bg-warn/12 text-warn")}
          >
            {keyStatusLabel}
          </span>
        </div>
      </header>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div role="tablist" aria-label="Gemini 도구 및 파일 검수 탭" className="flex flex-wrap gap-2">
          <button type="button" role="tab" id="gemini-tab-grounding" aria-selected={activeTab === "grounding"} aria-controls="gemini-tabpanel-grounding" data-testid="gemini-tab-grounding" onClick={() => setActiveTab("grounding")} className={cn(activeTab === "grounding" ? BTN_PRIMARY : BTN_SECONDARY)}>
            <Globe className="size-3.5 shrink-0" aria-hidden="true" />
            <span>고증·출처 검색 그라운딩</span>
          </button>
          <button type="button" role="tab" id="gemini-tab-files" aria-selected={activeTab === "files"} aria-controls="gemini-tabpanel-files" data-testid="gemini-tab-files" onClick={() => setActiveTab("files")} className={cn(activeTab === "files" ? BTN_PRIMARY : BTN_SECONDARY)}>
            <FileCheck2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>원고 PDF·예고편 파일 검수 (자동 삭제)</span>
          </button>
        </div>

        <div role="group" aria-label="Gemini 모델 선택" className="flex flex-wrap gap-1.5">
          {GEMINI_TOOLS_ALLOWED_MODELS.map((modelId) => (
            <button key={modelId} type="button" aria-pressed={model === modelId} onClick={() => setModel(modelId)} className={cn("min-h-11 rounded-lg px-2.5 text-xs font-bold transition-colors", model === modelId ? "bg-accent text-on-accent" : "border border-line bg-panel text-fg-2 hover:bg-raised")}>
              {modelId}
            </button>
          ))}
        </div>
      </div>

      {keyAccess.reason === "paid-consent-required" || keyAccess.reason === "ready-user-funded" ? (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-warn/40 bg-warn/12 px-3 py-2 text-xs font-semibold text-fg">
          <input type="checkbox" data-testid="gemini-grounding-paid-consent-checkbox" checked={allowUserFundedByok} onChange={(event) => setAllowUserFundedByok(event.target.checked)} className="size-4 accent-accent" />
          <span>개인 유료 청구(BYOK) Gemini 키 호출 및 무료 한도 초과 시 Search Grounding 별도 쿼리 과금 가능성에 직접 동의합니다.</span>
        </label>
      ) : null}

      {activeTab === "grounding" ? (
        <div key="grounding" id="gemini-tabpanel-grounding" role="tabpanel" aria-labelledby="gemini-tab-grounding" className="mt-4 space-y-4">
          <div className="grid gap-3 lg:grid-cols-[1.2fr_1fr]">
            <div className="space-y-1.5">
              <label htmlFor={topicInputId} className="block text-xs font-bold text-fg">고증·사실 확인 주제</label>
              <input id={topicInputId} data-testid="gemini-grounding-topic-input" type="text" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="예: 조선 후기 포도청 관복과 호패, 서울 응급실 트리아지 절차" className="min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent" />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-fg">시대·장르 고증 분야</p>
              <div role="group" aria-label="시대 및 장르 선택" className="grid grid-cols-2 gap-1.5">
                {GEMINI_ERA_GENRE_OPTIONS.map((item) => (
                  <button key={item.id} type="button" data-testid={`gemini-era-${item.id}`} aria-pressed={eraOrGenre === item.id} onClick={() => setEraOrGenre(item.id)} className={cn("min-h-11 rounded-xl px-2.5 text-left text-xs font-bold transition-colors", eraOrGenre === item.id ? "bg-accent text-on-accent" : "border border-line bg-panel text-fg hover:bg-raised")}>
                    {item.labelKo}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-2xl border border-line bg-panel/70 p-3">
            <p className="text-xs font-bold text-fg">선택 참고 공개 URL Context (최대 3개 · 공개 https:// 만 허용)</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {([0, 1, 2] as const).map((idx) => (
                <input key={idx} type="url" aria-label={`참고 공개 HTTPS URL ${idx + 1}`} data-testid={`gemini-grounding-url-${idx + 1}`} value={referenceUrls[idx]} onChange={(event) => handleReferenceUrlChange(idx, event.target.value)} placeholder={`https://참고자료-${idx + 1}.example.org`} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent" />
              ))}
            </div>
            {checklist.sanitizedUrls.rejected.length > 0 ? (
              <ul data-testid="gemini-grounding-url-warnings" className="space-y-1 text-xs font-semibold text-warn">
                {checklist.sanitizedUrls.rejected.map((item, i) => <li key={`${item.input}-${i}`}>차단됨({item.input}): {item.reasonKo}</li>)}
              </ul>
            ) : null}
          </div>

          <p className="rounded-xl border border-line bg-panel px-3 py-2 text-xs leading-5 text-fg-2">{GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO}</p>

          <div data-testid="gemini-grounding-offline-checklist" className="rounded-2xl border border-line bg-panel/75 p-4">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
              <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />
              <span>₩0 오프라인 고증 체크리스트 ({checklist.eraLabelKo} · 네트워크 0건)</span>
            </p>
            <ol className="mt-2 space-y-1.5 text-xs leading-5 text-fg">
              {checklist.checkpointsKo.map((item) => <li key={item} className="rounded-xl border border-line bg-card px-3 py-2">{item}</li>)}
            </ol>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-testid="gemini-grounding-dryrun-btn" aria-pressed={showGroundingDryRun} onClick={() => setShowGroundingDryRun((p) => !p)} className={BTN_SECONDARY}>
              <Eye className="size-3.5 shrink-0" aria-hidden="true" />
              <span>드라이런 JSON 미리보기</span>
            </button>
            <button type="button" data-testid="gemini-grounding-run-btn" disabled={runningGrounding} onClick={() => void handleRunGroundedFactCheck()} className={BTN_PRIMARY}>
              <Play className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{runningGrounding ? "검색 그라운딩 조회 중..." : "실시간 검색 그라운딩 실행"}</span>
            </button>
            {keyAccess.reason === "no-key" || keyAccess.reason === "unverified-policy" ? (
              <Link href="/settings/ai" data-testid="gemini-grounding-settings-link" className="inline-flex min-h-11 items-center rounded-xl bg-accent-soft px-3 text-xs font-bold text-accent hover:opacity-90">
                /settings/ai에서 Gemini 키 연결 →
              </Link>
            ) : null}
          </div>

          {showGroundingDryRun ? (
            <div data-testid="gemini-grounding-dryrun-preview" className="rounded-2xl border border-line bg-panel p-3">
              <p className="text-xs font-bold text-fg">Search Grounding 드라이런 요청 JSON (네트워크 0건)</p>
              <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg-2">{JSON.stringify(checklist.dryRunPayload, null, 2)}</pre>
            </div>
          ) : null}

          {groundingResult?.ok ? (
            <div data-testid="gemini-grounding-live-result" className="space-y-3 rounded-2xl border border-good/40 bg-panel p-4">
              <p className="text-xs font-bold text-good">검색 그라운딩 고증 결과 ({groundingResult.model})</p>
              <p className="whitespace-pre-wrap text-xs leading-6 text-fg">{groundingResult.answerTextKo}</p>
              {groundingResult.webSearchQueries.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-fg-2">실행 검색어:</span>
                  {groundingResult.webSearchQueries.map((q) => <span key={q} className="rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-semibold text-fg">{q}</span>)}
                </div>
              ) : null}
              {groundingResult.citations.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-fg-2">검증된 HTTPS 출처 링크 ({groundingResult.citations.length}건)</p>
                  <div className="flex flex-wrap gap-2">
                    {groundingResult.citations.map((citation) => (
                      <a key={citation.uri} href={citation.uri} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" data-testid="gemini-grounding-citation-link" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-accent hover:bg-raised">
                        <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{citation.title}</span>
                      </a>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div key="files" id="gemini-tabpanel-files" role="tabpanel" aria-labelledby="gemini-tab-files" className="mt-4 space-y-4">
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="space-y-2 rounded-2xl border border-line bg-panel/70 p-3.5">
              <p className="text-xs font-bold text-fg">검수 파일 선택 (PDF·PNG·WebP·JPEG·MP4·WebM · 최대 20MiB)</p>
              <input ref={fileInputRef} type="file" accept={GEMINI_FILES_ALLOWED_MIME_TYPES.join(",")} aria-label="원고 PDF, 이미지 또는 예고편 영상 파일 선택" data-testid="gemini-files-input" className="sr-only" onChange={handleFileSelected} />
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" data-testid="gemini-files-pick-btn" onClick={() => fileInputRef.current?.click()} className={BTN_SECONDARY}>
                  <FileUp className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                  <span>파일 선택 (최대 20MiB)</span>
                </button>
                {selectedFile ? (
                  <span data-testid="gemini-files-selected-meta" className="text-xs font-semibold text-fg tabular-nums">{selectedFile.name} · {formatBytesKo(selectedFile.size)} ({selectedFile.type})</span>
                ) : (
                  <span className="text-xs text-fg-2">아직 선택된 파일이 없어요.</span>
                )}
              </div>
              {fileValidationError ? <p data-testid="gemini-files-validation-error" className="text-xs font-semibold text-warn">{fileValidationError}</p> : null}
            </div>

            <div className="space-y-2 rounded-2xl border border-line bg-panel/70 p-3.5">
              <label htmlFor={focusNoteId} className="block text-xs font-bold text-fg">검수 초점 메모 (선택)</label>
              <input id={focusNoteId} type="text" value={focusNoteKo} onChange={(event) => setFocusNoteKo(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent" />
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-good/35 bg-good/12 px-3 text-xs font-semibold text-fg">
                <input type="checkbox" data-testid="gemini-files-autodelete-checkbox" checked={autoDeleteRemoteFile} onChange={(event) => setAutoDeleteRemoteFile(event.target.checked)} className="size-4 accent-accent" />
                <Trash2 className="size-3.5 shrink-0 text-good" aria-hidden="true" />
                <span>검수 완료·실패 즉시 Gemini 원격 임시 파일 자동 삭제 (기본 권장)</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-testid="gemini-files-dryrun-btn" aria-pressed={showFilesDryRun} onClick={() => setShowFilesDryRun((p) => !p)} className={BTN_SECONDARY}>
              <Eye className="size-3.5 shrink-0" aria-hidden="true" />
              <span>드라이런 미리보기</span>
            </button>
            <button type="button" data-testid="gemini-files-run-btn" disabled={runningFileAudit || !selectedFile} onClick={() => void handleRunFileAudit()} className={BTN_PRIMARY}>
              <Play className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{runningFileAudit ? "임시 업로드 · 검수 중..." : "원고 검수 실행 (자동 삭제)"}</span>
            </button>
          </div>

          {showFilesDryRun ? (
            <div data-testid="gemini-files-dryrun-preview" className="rounded-2xl border border-line bg-panel p-3">
              <p className="text-xs font-bold text-fg">Resumable Files API + 자동 삭제 4단계 드라이런 (네트워크 0건)</p>
              <pre className="mt-2 max-h-60 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg-2">{JSON.stringify(fileDryRunPayload, null, 2)}</pre>
            </div>
          ) : null}

          {fileAuditResult ? (
            <div data-testid="gemini-files-audit-result" className="space-y-3 rounded-2xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-fg">원고 파일 검수 리포트 ({fileAuditResult.model})</p>
                {fileAuditResult.remoteFileDeleted ? (
                  <span data-testid="gemini-files-deleted-badge" className="inline-flex items-center gap-1 rounded-full bg-good/12 px-3 py-1 text-xs font-bold text-good">
                    <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>원격 임시 파일 삭제 완료</span>
                  </span>
                ) : fileAuditResult.remoteFileName ? (
                  <span className="inline-flex items-center rounded-full bg-warn/12 px-3 py-1 text-xs font-bold text-warn">원격 임시 파일 미삭제 ({fileAuditResult.remoteFileName})</span>
                ) : null}
              </div>
              {fileAuditResult.report ? (
                <div className="space-y-3 text-xs leading-5 text-fg">
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-3">
                    <span className="rounded-lg bg-accent-soft px-2.5 py-1 font-extrabold text-accent tabular-nums">도입 훅 강도 {fileAuditResult.report.hookStrengthScore} / 100</span>
                    <p className="min-w-0 flex-1 font-semibold text-fg">{fileAuditResult.report.summaryKo}</p>
                  </div>
                  <div className="grid gap-2.5 md:grid-cols-3">
                    {[
                      { title: "전개 호흡 메모", items: fileAuditResult.report.pacingNotesKo },
                      { title: "말풍선·자막 점검", items: fileAuditResult.report.balloonOrSubtitleIssuesKo },
                      { title: "우선 수정 제안", items: fileAuditResult.report.recommendedFixesKo },
                    ].map((group) => (
                      <div key={group.title} className="rounded-xl border border-line bg-card p-3">
                        <p className="font-bold text-fg">{group.title}</p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-fg-2">
                          {group.items.length > 0 ? group.items.map((item) => <li key={item}>{item}</li>) : <li>특이 사항 없음</li>}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {statusMessage ? (
        <p role="status" aria-live="polite" data-testid="gemini-grounding-status" className="mt-4 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg">
          {statusMessage}
        </p>
      ) : null}
    </section>
  );
}

export default GeminiGroundedResearchAndFilePanel;
