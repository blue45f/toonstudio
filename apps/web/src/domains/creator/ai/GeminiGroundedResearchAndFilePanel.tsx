import { BookOpen, CheckCircle2, ChevronDown, ExternalLink, FileCheck2, FileUp, Globe, Play, Search, ShieldCheck, SlidersHorizontal, Trash2 } from "lucide-react";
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
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

type ActiveTab = "grounding" | "files";

const BTN_PRIMARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent transition-[background-color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:transform-none";
const BTN_SECONDARY =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-bold text-fg transition-[background-color,border-color,color,transform] duration-150 hover:bg-raised enabled:active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:transform-none";
const DISCLOSURE_SUMMARY =
  "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden";

const ERA_LABELS_EN: Readonly<Record<GeminiResearchEraGenre, string>> = Object.freeze({
  "joseon-historical": "Joseon Historical",
  "modern-seoul-professions": "Modern Seoul",
  "fantasy-architecture": "Fantasy Architecture",
  "legal-medical-accuracy": "Legal & Medical",
});

const EN_CHECKPOINTS: Readonly<Record<GeminiResearchEraGenre, readonly string[]>> = Object.freeze({
  "joseon-historical": [
    "Verify collar, hat brim width, and rank badge by era.",
    "Check period accuracy of currency, tags, and props.",
    "Match titles, honorifics, and script style to rank.",
    "Validate housing layout and night lighting sources.",
    "Cross-check place names and measurements with records.",
  ],
  "modern-seoul-professions": [
    "Check org chart, badges, and masked document templates.",
    "Verify current Seoul transit signs and license plates.",
    "Match uniforms, gear, and safety steps to real practice.",
    "Keep briefing and handover flows believable.",
    "Use fictionalized names and emblems for real agencies.",
  ],
  "fantasy-architecture": [
    "Check load-bearing arches, buttresses, and column spans.",
    "Keep light sources and atmospheric depth consistent.",
    "Include practical water, drainage, and transit routes.",
    "Match roof pitch and stonework to local climate.",
    "Keep door height and stair risers proportional to actors.",
  ],
  "legal-medical-accuracy": [
    "Verify warrants, courtroom seating, and legal sequence.",
    "Check emergency triage and monitor readings for safety.",
    "Frame dialogue clearly as fiction, not professional advice.",
    "Keep technical terms readable inside mobile balloons.",
    "Re-check recent law or guideline revisions with sources.",
  ],
});

const COST_NOTICE_EN =
  "Free tier runs within included quota. Paid BYOK accounts may incur per-query Search Grounding charges past monthly limits.";

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

/**
 * `/studio/ai-lab#gemini-grounding-files` — Gemini Search Grounding · URL Context · Resumable Files API(자동 삭제) 패널.
 * 마운트 시 네트워크 호출·브라우저 저장소 쓰기 0건으로 ₩0 오프라인 고증 체크리스트와 드라이런을 먼저 제공한다.
 */
export function GeminiGroundedResearchAndFilePanel() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);

  const userAi = useUserAi();
  const titleId = useId();
  const tabGroundingId = useId();
  const tabFilesId = useId();
  const panelGroundingId = useId();
  const panelFilesId = useId();
  const topicInputId = useId();
  const focusNoteId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>("grounding");
  const [model, setModel] = useState<GeminiToolsModelId>("gemini-2.5-flash");
  const [allowUserFundedByok, setAllowUserFundedByok] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [topicOverride, setTopicOverride] = useState<string | null>(null);
  const [eraOrGenre, setEraOrGenre] = useState<GeminiResearchEraGenre>("joseon-historical");
  const [referenceUrls, setReferenceUrls] = useState<readonly [string, string, string]>(["", "", ""]);
  const [runningGrounding, setRunningGrounding] = useState<boolean>(false);
  const [groundingResult, setGroundingResult] = useState<GeminiGroundedFactCheckResult | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileValidationError, setFileValidationError] = useState<string | null>(null);
  const [focusNoteOverride, setFocusNoteOverride] = useState<string | null>(null);
  const [autoDeleteRemoteFile, setAutoDeleteRemoteFile] = useState<boolean>(true);
  const [runningFileAudit, setRunningFileAudit] = useState<boolean>(false);
  const [fileAuditResult, setFileAuditResult] = useState<GeminiManuscriptAuditResult | null>(null);

  const topic = topicOverride ?? (ko ? "조선 후기 한양 포도청 관복과 호패 규격" : "Late Joseon Hanyang uniform and hopae tag specs");
  const focusNote = focusNoteOverride ?? (ko ? "1화 도입부 훅 강도와 말풍선 가독성 점검" : "Check Episode 1 hook strength and balloon legibility");

  const keyAccess = useMemo(
    () => resolveGeminiToolsAccess(userAi.configuration, { allowUserFundedByok }),
    [userAi.configuration, allowUserFundedByok],
  );
  const checklist = useMemo(
    () => buildOfflineHistoricalPropChecklist(topic, eraOrGenre, { model, referenceUrls }),
    [topic, eraOrGenre, model, referenceUrls],
  );
  const fileDryRunPayload = useMemo(
    () => buildManuscriptAuditDryRunPayload(selectedFile ? { name: selectedFile.name, size: selectedFile.size, type: selectedFile.type } : null, model, focusNote),
    [selectedFile, model, focusNote],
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
    setStatusMessage(keyAccess.allowed ? t("검색 그라운딩으로 고증 자료를 조회해요...", "Running Search Grounding...") : null);
    try {
      const result = await runGeminiGroundedFactCheck({
        topic, eraOrGenre, referenceUrls, model, configuration: userAi.configuration, allowUserFundedByok,
      });
      setGroundingResult(result);
      setStatusMessage(
        result.ok
          ? t(`고증 조회 완료 (출처 ${result.citations.length}건).`, `Grounding complete (${result.citations.length} citations).`)
          : ko ? result.errorKo : "Grounded search blocked or failed.",
      );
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
      setFileValidationError(ko ? checked.errorKo : "Unsupported file type or size (> 20 MiB).");
      setStatusMessage(ko ? checked.errorKo : "Unsupported file type or size (> 20 MiB).");
      return;
    }
    setSelectedFile(file);
    setFileValidationError(null);
    setStatusMessage(
      t(`'${file.name}' (${formatBytes(file.size)}) 준비됨 · 실행 전 미업로드`, `Ready: '${file.name}' (${formatBytes(file.size)}) · not uploaded yet`),
    );
  };

  const handleRunFileAudit = async () => {
    if (!selectedFile) {
      setStatusMessage(t("PDF·이미지·영상 파일(최대 20MiB)을 먼저 선택하세요.", "Select a PDF, image, or video file (<= 20 MiB) first."));
      return;
    }
    setRunningFileAudit(true);
    setStatusMessage(keyAccess.allowed ? t("임시 업로드 후 검수·자동 삭제를 진행해요...", "Uploading, auditing, and auto-deleting...") : null);
    try {
      const result = await auditManuscriptFileWithGemini({
        file: selectedFile, model, focusNoteKo: focusNote, autoDeleteRemoteFile, configuration: userAi.configuration, allowUserFundedByok,
      });
      setFileAuditResult(result);
      setStatusMessage(
        result.ok
          ? t(
              `원고 검수 완료.${result.remoteFileDeleted ? " 원격 파일 삭제됨." : ""}`,
              `Audit complete.${result.remoteFileDeleted ? " Remote file deleted." : ""}`,
            )
          : ko ? result.errorKo : "File audit blocked or failed.",
      );
    } finally {
      setRunningFileAudit(false);
    }
  };

  const keyStatusLabel =
    keyAccess.reason === "ready-free-tier"
      ? t(`무료 키 (${keyAccess.remainingRequests ?? "-"}건)`, `Free Key (${keyAccess.remainingRequests ?? "-"})`)
      : keyAccess.reason === "ready-user-funded"
        ? t("유료 키 · 동의 확인됨", "Paid Key · Consented")
        : keyAccess.reason === "paid-consent-required"
          ? t("유료 키 · 동의 전 차단", "Paid Key · Blocked")
          : keyAccess.reason === "budget-blocked"
            ? t("일일 한도 차단", "Daily Limit")
            : t("키 미연결 · ₩0 오프라인", "No Key · ₩0 Offline");

  const visibleGroundingDryRun = useMemo(
    () => (ko
      ? checklist.dryRunPayload
      : {
          ...checklist.dryRunPayload,
          body: {
            ...checklist.dryRunPayload.body,
            contents: [{ role: "user", parts: [{ text: `Fact-check (${ERA_LABELS_EN[eraOrGenre]}): ${topic.trim() || "webtoon historical props"}` }] }],
          },
        }),
    [ko, checklist.dryRunPayload, eraOrGenre, topic],
  );
  const visibleFileDryRun = useMemo(
    () => (ko
      ? fileDryRunPayload
      : {
          steps: fileDryRunPayload.steps.map((step) =>
            "noteKo" in step
              ? { step: step.step, method: step.method, endpoint: step.endpoint, note: "Auto-deleted in finally after audit" }
              : step,
          ),
        }),
    [ko, fileDryRunPayload],
  );
  const visibleCheckpoints = ko ? checklist.checkpointsKo : EN_CHECKPOINTS[eraOrGenre];

  const modelSelector = (
    <div role="group" aria-label={t("Gemini 모델 선택", "Select Gemini model")} className="flex flex-wrap gap-1.5">
      {GEMINI_TOOLS_ALLOWED_MODELS.map((modelId) => (
        <button
          key={modelId}
          type="button"
          aria-pressed={model === modelId}
          onClick={() => setModel(modelId)}
          className={cn("min-h-11 rounded-lg px-2.5 text-xs font-bold transition-colors", model === modelId ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised")}
        >
          {modelId}
        </button>
      ))}
    </div>
  );

  return (
    <section
      id={GEMINI_GROUNDING_FILES_ANCHOR}
      data-testid="gemini-grounding-files-panel"
      aria-labelledby={titleId}
      className="scroll-mt-24 min-w-0 rounded-3xl border border-line bg-card/85 p-4 sm:p-6 [word-break:keep-all]"
    >
      <span
        aria-hidden="true"
        data-testid="gemini-grounding-banner"
        className="mb-3 block h-28 w-full rounded-2xl bg-raised bg-cover bg-center sm:h-32"
        style={{ backgroundImage: "url('/brand/atelier-editorial/ai-grounded-archive-desk.webp')" }}
      />

      <header className="flex flex-col gap-3 border-b border-line pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 id={titleId} className="text-balance text-xl font-bold tracking-[-0.025em] text-fg sm:text-2xl">
            {t("고증 출처 확인 · 원고 파일 검수", "Grounded Fact-Check & File Audit")}
          </h2>
          <p className="text-sm text-fg-2">
            {t("출처 링크로 고증하고, 원고 파일은 검수 후 즉시 삭제해요.", "Verify sources with links and auto-delete temp files.")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1 text-xs font-bold text-accent">
            <Search className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("검색·파일 자동 삭제", "Search & Auto-Delete")}</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-line bg-panel px-3 py-1 text-xs font-bold text-fg">
            <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            <span>Fail-Closed</span>
          </span>
          <span
            data-testid="gemini-grounding-key-status"
            className={cn("inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold tabular-nums", keyAccess.allowed ? "bg-good/12 text-good" : "bg-warn/12 text-warn")}
          >
            {keyStatusLabel}
          </span>
        </div>
      </header>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label={t("고증 및 파일 검수 탭", "Grounding and file audit tabs")} className="flex flex-wrap gap-2">
          <button type="button" role="tab" id={tabGroundingId} aria-selected={activeTab === "grounding"} aria-controls={panelGroundingId} data-testid="gemini-tab-grounding" onClick={() => setActiveTab("grounding")} className={cn(activeTab === "grounding" ? BTN_PRIMARY : BTN_SECONDARY)}>
            <Globe className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("고증 검색", "Fact-Check")}</span>
          </button>
          <button type="button" role="tab" id={tabFilesId} aria-selected={activeTab === "files"} aria-controls={panelFilesId} data-testid="gemini-tab-files" onClick={() => setActiveTab("files")} className={cn(activeTab === "files" ? BTN_PRIMARY : BTN_SECONDARY)}>
            <FileCheck2 className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("원고 파일 검수", "File Audit")}</span>
          </button>
        </div>
        <span className="rounded-full bg-panel px-2.5 py-1 font-mono text-[11px] font-semibold text-fg-2">{model}</span>
      </div>

      {keyAccess.reason === "paid-consent-required" || keyAccess.reason === "ready-user-funded" ? (
        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-warn/40 bg-warn/12 px-3 py-2 text-xs font-semibold text-fg">
          <input type="checkbox" data-testid="gemini-grounding-paid-consent-checkbox" checked={allowUserFundedByok} onChange={(event) => setAllowUserFundedByok(event.target.checked)} className="size-4 accent-accent" />
          <span>{t("유료 BYOK 키 호출 및 검색 쿼리 과금 가능성에 동의해요.", "Consent to paid BYOK calls and possible Search Grounding charges.")}</span>
        </label>
      ) : null}

      {activeTab === "grounding" ? (
        <div key="grounding" id={panelGroundingId} role="tabpanel" aria-labelledby={tabGroundingId} className="mt-4 space-y-3">
          <div className="grid gap-3 lg:grid-cols-[1.2fr_1fr]">
            <div className="space-y-1">
              <label htmlFor={topicInputId} className="block text-xs font-bold text-fg">{t("고증 주제", "Research Topic")}</label>
              <input id={topicInputId} data-testid="gemini-grounding-topic-input" type="text" value={topic} onChange={(event) => setTopicOverride(event.target.value)} placeholder={t("예: 조선 후기 포도청 관복과 호패", "e.g., Late Joseon uniform specs")} className="min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold text-fg">{t("분야", "Category")}</p>
              <div role="group" aria-label={t("시대 및 장르 선택", "Select era or genre")} className="grid grid-cols-2 gap-1.5">
                {GEMINI_ERA_GENRE_OPTIONS.map((item) => (
                  <button key={item.id} type="button" data-testid={`gemini-era-${item.id}`} aria-pressed={eraOrGenre === item.id} onClick={() => setEraOrGenre(item.id)} className={cn("min-h-11 rounded-xl px-2.5 text-left text-xs font-bold transition-colors", eraOrGenre === item.id ? "bg-accent text-on-accent" : "border border-line bg-panel text-fg hover:bg-raised")}>
                    {ko ? item.labelKo : ERA_LABELS_EN[item.id]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-testid="gemini-grounding-run-btn" disabled={runningGrounding} onClick={() => void handleRunGroundedFactCheck()} className={BTN_PRIMARY}>
              <Play className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{runningGrounding ? t("조회 중...", "Searching...") : t("검색 그라운딩 실행", "Run Search Grounding")}</span>
            </button>
            {keyAccess.reason === "no-key" || keyAccess.reason === "unverified-policy" ? (
              <Link href="/settings/ai" data-testid="gemini-grounding-settings-link" className="inline-flex min-h-11 items-center rounded-xl bg-accent-soft px-3 text-xs font-bold text-accent hover:opacity-90">
                {t("Gemini 키 연결 →", "Connect Gemini Key →")}
              </Link>
            ) : null}
          </div>

          <div className="space-y-2">
            <details data-testid="gemini-grounding-checklist-details" className="group/chk rounded-2xl border border-line bg-panel/70">
              <summary className={DISCLOSURE_SUMMARY}>
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                  <span>{t(`₩0 오프라인 체크리스트 (${checklist.eraLabelKo} · 5항목)`, `₩0 Offline Checklist (${ERA_LABELS_EN[eraOrGenre]} · 5 items)`)}</span>
                </span>
                <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/chk:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <div data-testid="gemini-grounding-offline-checklist" className="border-t border-line p-3">
                <ol className="space-y-1.5 text-xs leading-5 text-fg">
                  {visibleCheckpoints.map((item) => <li key={item} className="rounded-xl border border-line bg-card px-3 py-2">{item}</li>)}
                </ol>
              </div>
            </details>

            <details data-testid="gemini-grounding-advanced-details" className="group/adv rounded-2xl border border-line bg-panel/70">
              <summary data-testid="gemini-grounding-dryrun-btn" className={DISCLOSURE_SUMMARY}>
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                  <span>{t("참고 URL · 모델 · 요금 · 드라이런 JSON", "URLs · Model · Pricing · Dry-Run JSON")}</span>
                </span>
                <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/adv:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <div className="space-y-3 border-t border-line p-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-fg">{t("공개 HTTPS URL (최대 3개)", "Public HTTPS URLs (max 3)")}</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {([0, 1, 2] as const).map((idx) => (
                      <input key={idx} type="url" aria-label={t(`참고 공개 HTTPS URL ${idx + 1}`, `Reference HTTPS URL ${idx + 1}`)} data-testid={`gemini-grounding-url-${idx + 1}`} value={referenceUrls[idx]} onChange={(event) => handleReferenceUrlChange(idx, event.target.value)} placeholder={`https://ref-${idx + 1}.example.org`} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent" />
                    ))}
                  </div>
                  {checklist.sanitizedUrls.rejected.length > 0 ? (
                    <ul data-testid="gemini-grounding-url-warnings" className="space-y-1 text-xs font-semibold text-warn">
                      {checklist.sanitizedUrls.rejected.map((item, i) => (
                        <li key={`${item.input}-${i}`}>{t(`차단됨(${item.input}): ${item.reasonKo}`, `Blocked (${item.input}): public https:// only.`)}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {modelSelector}
                <p className="rounded-xl border border-line bg-card px-3 py-2 text-xs leading-5 text-fg-2">
                  {ko ? GEMINI_SEARCH_GROUNDING_COST_NOTICE_KO : COST_NOTICE_EN}
                </p>
                <div data-testid="gemini-grounding-dryrun-preview">
                  <p className="text-xs font-bold text-fg">{t("드라이런 요청 JSON (네트워크 0건)", "Dry-Run Request JSON (0 network)")}</p>
                  <pre className="mt-1.5 max-h-52 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg-2">{JSON.stringify(visibleGroundingDryRun, null, 2)}</pre>
                </div>
              </div>
            </details>
          </div>

          {groundingResult?.ok ? (
            <div data-testid="gemini-grounding-live-result" className="space-y-3 rounded-2xl border border-good/40 bg-panel p-4">
              <p className="text-xs font-bold text-good">{t(`고증 결과 (${groundingResult.model})`, `Grounded Result (${groundingResult.model})`)}</p>
              <p className="whitespace-pre-wrap text-xs leading-6 text-fg">{groundingResult.answerTextKo}</p>
              {groundingResult.webSearchQueries.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {groundingResult.webSearchQueries.map((q) => <span key={q} className="rounded-full border border-line bg-card px-2.5 py-1 text-[11px] font-semibold text-fg">{q}</span>)}
                </div>
              ) : null}
              {groundingResult.citations.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {groundingResult.citations.map((citation) => (
                    <a key={citation.uri} href={citation.uri} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" data-testid="gemini-grounding-citation-link" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-accent hover:bg-raised">
                      <ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{citation.title}</span>
                    </a>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div key="files" id={panelFilesId} role="tabpanel" aria-labelledby={tabFilesId} className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel/70 p-3">
            <input ref={fileInputRef} type="file" accept={GEMINI_FILES_ALLOWED_MIME_TYPES.join(",")} aria-label={t("원고 PDF, 이미지 또는 영상 파일 선택", "Select PDF, image, or video file")} data-testid="gemini-files-input" className="sr-only" onChange={handleFileSelected} />
            <button type="button" data-testid="gemini-files-pick-btn" onClick={() => fileInputRef.current?.click()} className={BTN_SECONDARY}>
              <FileUp className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>{t("파일 선택 (최대 20MiB)", "Select File (<= 20 MiB)")}</span>
            </button>
            <button type="button" data-testid="gemini-files-run-btn" disabled={runningFileAudit || !selectedFile} onClick={() => void handleRunFileAudit()} className={BTN_PRIMARY}>
              <Play className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{runningFileAudit ? t("검수 중...", "Auditing...") : t("원고 검수 실행", "Run File Audit")}</span>
            </button>
            {selectedFile ? (
              <span data-testid="gemini-files-selected-meta" className="text-xs font-semibold text-fg tabular-nums">{selectedFile.name} · {formatBytes(selectedFile.size)}</span>
            ) : (
              <span className="text-xs text-fg-2">{t("PDF·이미지·영상 (미선택)", "PDF, image, or video")}</span>
            )}
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-good/35 bg-good/12 px-3 text-xs font-semibold text-fg">
            <input type="checkbox" data-testid="gemini-files-autodelete-checkbox" checked={autoDeleteRemoteFile} onChange={(event) => setAutoDeleteRemoteFile(event.target.checked)} className="size-4 accent-accent" />
            <Trash2 className="size-3.5 shrink-0 text-good" aria-hidden="true" />
            <span>{t("검수 직후 원격 임시 파일 자동 삭제", "Auto-delete remote temp file after audit")}</span>
          </label>

          {fileValidationError ? <p data-testid="gemini-files-validation-error" className="text-xs font-semibold text-warn">{fileValidationError}</p> : null}

          <details data-testid="gemini-files-advanced-details" className="group/fadv rounded-2xl border border-line bg-panel/70">
            <summary data-testid="gemini-files-dryrun-btn" className={DISCLOSURE_SUMMARY}>
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span>{t("검수 초점 · 모델 · 4단계 드라이런 JSON", "Focus Note · Model · 4-Step Dry-Run JSON")}</span>
              </span>
              <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform group-open/fadv:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <div className="space-y-3 border-t border-line p-3">
              <div className="space-y-1">
                <label htmlFor={focusNoteId} className="block text-xs font-bold text-fg">{t("검수 초점 메모", "Audit Focus Note")}</label>
                <input id={focusNoteId} type="text" value={focusNote} onChange={(event) => setFocusNoteOverride(event.target.value)} className="min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent" />
              </div>
              {modelSelector}
              <div data-testid="gemini-files-dryrun-preview">
                <p className="text-xs font-bold text-fg">{t("Resumable Files API + DELETE 드라이런 (네트워크 0건)", "Resumable Files API + DELETE Dry-Run (0 network)")}</p>
                <pre className="mt-1.5 max-h-52 overflow-auto rounded-xl bg-card p-3 text-[11px] leading-5 text-fg-2">{JSON.stringify(visibleFileDryRun, null, 2)}</pre>
              </div>
            </div>
          </details>

          {fileAuditResult ? (
            <div data-testid="gemini-files-audit-result" className="space-y-3 rounded-2xl border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-fg">{t(`검수 리포트 (${fileAuditResult.model})`, `Audit Report (${fileAuditResult.model})`)}</p>
                {fileAuditResult.remoteFileDeleted ? (
                  <span data-testid="gemini-files-deleted-badge" className="inline-flex items-center gap-1 rounded-full bg-good/12 px-3 py-1 text-xs font-bold text-good">
                    <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t("원격 임시 파일 삭제 완료", "Remote Temp File Deleted")}</span>
                  </span>
                ) : fileAuditResult.remoteFileName ? (
                  <span className="inline-flex items-center rounded-full bg-warn/12 px-3 py-1 text-xs font-bold text-warn">
                    {t(`미삭제 (${fileAuditResult.remoteFileName})`, `Not deleted (${fileAuditResult.remoteFileName})`)}
                  </span>
                ) : null}
              </div>
              {fileAuditResult.report ? (
                <div className="space-y-3 text-xs leading-5 text-fg">
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-card p-3">
                    <span className="rounded-lg bg-accent-soft px-2.5 py-1 font-extrabold text-accent tabular-nums">
                      {t(`도입 훅 ${fileAuditResult.report.hookStrengthScore} / 100`, `Hook ${fileAuditResult.report.hookStrengthScore} / 100`)}
                    </span>
                    <p className="min-w-0 flex-1 font-semibold text-fg">{fileAuditResult.report.summaryKo}</p>
                  </div>
                  <div className="grid gap-2.5 md:grid-cols-3">
                    {[
                      { title: t("전개 호흡", "Pacing"), items: fileAuditResult.report.pacingNotesKo },
                      { title: t("말풍선·자막", "Balloons & Subtitles"), items: fileAuditResult.report.balloonOrSubtitleIssuesKo },
                      { title: t("우선 수정", "Priority Fixes"), items: fileAuditResult.report.recommendedFixesKo },
                    ].map((group) => (
                      <div key={group.title} className="rounded-xl border border-line bg-card p-3">
                        <p className="font-bold text-fg">{group.title}</p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-fg-2">
                          {group.items.length > 0 ? group.items.map((item) => <li key={item}>{item}</li>) : <li>{t("없음", "None")}</li>}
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
        <p role="status" aria-live="polite" data-testid="gemini-grounding-status" className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg">
          {statusMessage}
        </p>
      ) : null}
    </section>
  );
}

export default GeminiGroundedResearchAndFilePanel;
