import { BookMarked, Check, Copy, Download, Gauge, Headphones, Layers, ShieldCheck } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { cn } from "@/shared/lib/utils";

import {
  AI_STUDIO_ALLOCATION_PRESETS,
  DEFAULT_NOTEBOOK_LM_BIBLE_INPUT,
  EXPIRY_PRIORITY_WATERFALL,
  buildNotebookLmWorldBibleBundle,
  planAiStudioMonthlyAllocation,
  type AiStudioAllocationLaneId,
  type AiStudioAllocationPresetId,
  type ExpiryPriorityTierId,
  type NotebookLmAudioFocusId,
} from "./google-pro-credit-maximizer";

export interface StudioCreditMaximizerPanelProps {
  readonly className?: string;
}

const TACTILE_BTN = "transition-colors enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const INPUT_CLASS = "min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent";
const TEXTAREA_CLASS = "w-full rounded-xl border border-line bg-card p-2.5 text-xs leading-5 text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent";
const AUDIO_FOCUS_ORDER: readonly NotebookLmAudioFocusId[] = Object.freeze(["editor-continuity-briefing", "reader-promo-podcast"]);

const WATERFALL_SVG_NODES = Object.freeze([
  { x: 4, w: 166, tone: "text-accent", fillOp: 0.12, strokeOp: 0.55, title: "1. 일일 리셋", sub: "매일 00:00 UTC", hint: "CF · Gemini · Flow 50" },
  { x: 200, w: 166, tone: "text-warn", fillOp: 0.12, strokeOp: 0.55, title: "2. 매월 소멸", sub: "이월 없음 · 월내 소진", hint: "Flow · AI Studio · NLM" },
  { x: 396, w: 166, tone: "text-fg", fillOp: 0.06, strokeOp: 0.35, title: "3. 보유 잔액", sub: "잔액 0 슬롯 건너뜀", hint: "Claude · Meshy · MCP" },
  { x: 592, w: 164, tone: "text-good", fillOp: 0.12, strokeOp: 0.55, title: "4. ₩0 로컬", sub: "영구 오프라인 안전망", hint: "WASM64 · P2P · Ollama" },
]);

function tierAccentBadgeClass(tierId: ExpiryPriorityTierId): string {
  switch (tierId) {
    case "daily-reset": return "bg-accent-soft text-accent";
    case "monthly-expiring": return "bg-warn/12 text-warn";
    case "retained-balance": return "bg-raised text-fg";
    case "local-zero-cost": return "bg-good/12 text-good";
  }
}

function laneBarClass(laneId: AiStudioAllocationLaneId): string {
  if (laneId === "vision-qa") return "bg-accent";
  if (laneId === "tts-rehearsal") return "bg-good";
  return "bg-warn";
}

function triggerMarkdownDownload(fileName: string, content: string): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false;
  const objectUrl = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body?.appendChild(anchor);
  try {
    anchor.click();
    return true;
  } finally {
    anchor.remove();
    globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  }
}

/**
 * 구글 AI 프로 크레딧 소멸 주기 우선순위 워터폴, AI 스튜디오 95% 안전 배분기, 노트북LM 플러스 원고 바이블 번들 패널.
 */
export function StudioCreditMaximizerPanel({ className }: StudioCreditMaximizerPanelProps) {
  const idPrefix = useId();
  const [selectedPresetId, setSelectedPresetId] = useState<AiStudioAllocationPresetId>("balanced");
  const [title, setTitle] = useState<string>(DEFAULT_NOTEBOOK_LM_BIBLE_INPUT.title);
  const [genre, setGenre] = useState<string>(DEFAULT_NOTEBOOK_LM_BIBLE_INPUT.genre);
  const [characterNotes, setCharacterNotes] = useState<string>(DEFAULT_NOTEBOOK_LM_BIBLE_INPUT.characterNotes);
  const [episodeSynopsisOrScript, setEpisodeSynopsisOrScript] = useState<string>(DEFAULT_NOTEBOOK_LM_BIBLE_INPUT.episodeSynopsisOrScript);
  const [audioFocus, setAudioFocus] = useState<NotebookLmAudioFocusId>(DEFAULT_NOTEBOOK_LM_BIBLE_INPUT.audioFocus ?? "editor-continuity-briefing");
  const [actionStatusKo, setActionStatusKo] = useState<string>("");

  const activePreset = useMemo(
    () => AI_STUDIO_ALLOCATION_PRESETS.find((preset) => preset.id === selectedPresetId) ?? AI_STUDIO_ALLOCATION_PRESETS[0],
    [selectedPresetId],
  );
  const allocationPlan = useMemo(() => planAiStudioMonthlyAllocation(activePreset?.weights), [activePreset]);
  const bibleBundle = useMemo(
    () => buildNotebookLmWorldBibleBundle({ title, genre, characterNotes, episodeSynopsisOrScript, audioFocus }),
    [title, genre, characterNotes, episodeSynopsisOrScript, audioFocus],
  );

  async function handleCopy(text: string, successLabelKo: string): Promise<void> {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setActionStatusKo("이 브라우저에서는 클립보드 자동 복사가 지원되지 않아 미리보기에서 직접 복사해 주세요.");
        return;
      }
      await navigator.clipboard.writeText(text);
      setActionStatusKo(successLabelKo);
    } catch {
      setActionStatusKo("클립보드 복사 권한을 확인한 뒤 다시 시도해 주세요.");
    }
  }

  function handleDownloadMarkdown(): void {
    const ok = triggerMarkdownDownload(bibleBundle.fileName, bibleBundle.markdownContent);
    setActionStatusKo(ok ? `${bibleBundle.fileName} 파일을 내려받았어요.` : "현재 환경에서는 파일 내려받기를 시작할 수 없어 마크다운 복사를 이용해 주세요.");
  }

  return (
    <div
      data-testid="studio-credit-maximizer-panel"
      data-ink="panel"
      className={cn("atelier-surface-card ink-frame min-w-0 space-y-5 rounded-2xl p-4 sm:p-5 [word-break:keep-all]", className)}
    >
      <header className="flex flex-col gap-2.5 border-b border-line pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 max-w-2xl space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
            <Layers className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Google AI Pro 통합 소진 플래너 · NotebookLM Plus 원고 바이블</span>
          </p>
          <h3 className="text-balance text-lg font-bold tracking-[-0.02em] text-fg">
            소멸 주기가 짧은 무료·구독 풀부터 알뜰하게 쓰는 4단계 워터폴
          </h3>
          <p className="text-xs leading-5 text-fg-2">
            매일 초기화되는 풀을 먼저 쓰고, 매월 사라지는 Google AI Pro 혜택은 95% 안전 차단선 안에서 배분한 뒤 보유 잔액과 ₩0 로컬 엔진으로 이어가요.
          </p>
        </div>
        <span data-testid="maximizer-zero-overage-pill" className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg tabular-nums">
          <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
          <span>95% 안전 차단 · 초과 결제 ₩0</span>
        </span>
      </header>

      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-panel/75 p-3">
          <svg aria-hidden="true" viewBox="0 0 760 88" className="h-auto w-full overflow-visible" data-testid="expiry-waterfall-svg">
            {WATERFALL_SVG_NODES.map((node, index) => (
              <g key={node.title}>
                <g className={node.tone}>
                  <rect x={node.x} y="8" width={node.w} height="72" rx="12" fill="currentColor" fillOpacity={node.fillOp} stroke="currentColor" strokeOpacity={node.strokeOp} strokeWidth="1.5" />
                  <text x={node.x + 14} y="34" fill="currentColor" fontSize="12" fontWeight="700">{node.title}</text>
                  <text x={node.x + 14} y="54" className="fill-fg-2" fontSize="11">{node.sub}</text>
                  <text x={node.x + 14} y="69" className="fill-fg-3" fontSize="10">{node.hint}</text>
                </g>
                {index < WATERFALL_SVG_NODES.length - 1 ? (
                  <path
                    d={`M${node.x + node.w + 4} 44 H${node.x + node.w + 26} M${node.x + node.w + 20} 38 L${node.x + node.w + 26} 44 L${node.x + node.w + 20} 50`}
                    fill="none" stroke="currentColor" className="text-fg-3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"
                  />
                ) : null}
              </g>
            ))}
          </svg>
        </div>

        <ol aria-label="소멸 주기 우선순위 소진 워터폴 4계층" data-testid="expiry-waterfall-tier-list" className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {EXPIRY_PRIORITY_WATERFALL.map((tier) => (
            <li key={tier.id} data-testid={`expiry-tier-${tier.id}`} className="flex min-w-0 flex-col justify-between gap-2.5 rounded-xl border border-line bg-panel/70 p-3 text-xs">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums", tierAccentBadgeClass(tier.id))}>{tier.shortLabelKo}</span>
                  <span className="text-[11px] font-semibold text-fg-3 tabular-nums">{tier.resetCadenceKo}</span>
                </div>
                <p className="font-bold text-fg">{tier.labelKo}</p>
                <ul className="space-y-1.5">
                  {tier.pools.map((poolItem) => (
                    <li key={poolItem.id} className="rounded-lg border border-line/80 bg-card/85 px-2.5 py-1.5">
                      <p className="font-bold text-fg">{poolItem.nameKo} <span className="font-semibold text-accent tabular-nums">· {poolItem.quotaLabelKo}</span></p>
                      <p className="mt-0.5 text-[11px] leading-4 text-fg-2">{poolItem.webtoonRoleKo}</p>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="border-t border-line/70 pt-2 text-[11px] font-semibold leading-4 text-good">{tier.guardRuleKo}</p>
            </li>
          ))}
        </ol>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section aria-labelledby={`${idPrefix}-ai-studio-heading`} data-testid="ai-studio-allocator-card" className="flex min-w-0 flex-col justify-between gap-3.5 rounded-2xl border border-line bg-panel/75 p-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
                <Gauge className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{allocationPlan.billingBasisLabelKo}</span>
              </p>
              <h4 id={`${idPrefix}-ai-studio-heading`} className="text-sm font-bold text-fg">AI Studio 95% 안전 차단선 월간 배분 프리셋</h4>
              <p className="text-xs leading-5 text-fg-2">{activePreset?.descriptionKo}</p>
            </div>

            <div role="group" aria-label="AI Studio 95% 배분 프리셋" className="flex flex-wrap gap-2">
              {AI_STUDIO_ALLOCATION_PRESETS.map((preset) => {
                const active = preset.id === selectedPresetId;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`ai-studio-preset-${preset.id}`}
                    aria-pressed={active}
                    onClick={() => setSelectedPresetId(preset.id)}
                    className={cn("inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-bold", TACTILE_BTN, active ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                  >
                    {preset.labelKo}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 rounded-xl border border-line bg-card/90 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-bold tabular-nums">
                <span className="text-fg">안전 배분 한도 {allocationPlan.safeCutoffPct}%</span>
                <span className="text-fg-3">여유 버퍼 {allocationPlan.reserveBufferPct}% · 초과 결제 ₩0</span>
              </div>
              <div
                role="img"
                data-testid="ai-studio-allocation-gauge"
                aria-label={`AI Studio 월간 안전 배분: 비전 QA ${allocationPlan.effectiveBudgetShares.visionQaPct}%, 다국어 TTS ${allocationPlan.effectiveBudgetShares.ttsRehearsalPct}%, 장편 대본 ${allocationPlan.effectiveBudgetShares.longScriptPct}%, 안전 버퍼 ${allocationPlan.reserveBufferPct}%`}
                className="flex h-3.5 w-full overflow-hidden rounded-full border border-line bg-panel"
              >
                {allocationPlan.lanes.map((lane) => (
                  <span key={lane.id} style={{ width: `${lane.effectiveSafePct}%` }} className={cn("h-full transition-[width] duration-200 motion-reduce:transition-none", laneBarClass(lane.id))} />
                ))}
                <span style={{ width: `${allocationPlan.reserveBufferPct}%` }} className="h-full border-l border-line bg-raised" />
              </div>
              <ul className="space-y-2 pt-1 text-xs">
                {allocationPlan.lanes.map((lane) => (
                  <li key={lane.id} data-testid={`ai-studio-lane-${lane.id}`} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-bold text-fg">
                        <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-full", laneBarClass(lane.id))} />
                        <span>{lane.labelKo}</span>
                      </p>
                      <p className="mt-0.5 text-[11px] leading-4 text-fg-2">{lane.estimatedWorkloadKo}</p>
                    </div>
                    <span className="shrink-0 rounded-md bg-panel px-2 py-0.5 text-[11px] font-bold text-fg tabular-nums">
                      {lane.effectiveSafePct}% (비중 {lane.normalizedPct}%)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <ul className="space-y-1 border-t border-line/80 pt-2.5 text-[11px] leading-4 text-fg-2">
            {allocationPlan.setupChecklistKo.map((item) => (
              <li key={item} className="flex items-start gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby={`${idPrefix}-notebooklm-heading`} data-testid="notebooklm-bible-card" className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-line bg-panel/75 p-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
                <BookMarked className="size-3.5 shrink-0" aria-hidden="true" />
                <span>NotebookLM Plus 5배 한도 원클릭 번들</span>
              </p>
              <h4 id={`${idPrefix}-notebooklm-heading`} className="text-sm font-bold text-fg">원고 바이블 마크다운(.md) · 오디오 오버뷰 프롬프트 생성</h4>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-title`} className="block text-[11px] font-bold text-fg-2">작품 제목</label>
                <input id={`${idPrefix}-title`} data-testid="notebooklm-title-input" type="text" value={title} onChange={(event) => setTitle(event.target.value)} className={INPUT_CLASS} />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-genre`} className="block text-[11px] font-bold text-fg-2">장르</label>
                <input id={`${idPrefix}-genre`} data-testid="notebooklm-genre-input" type="text" value={genre} onChange={(event) => setGenre(event.target.value)} className={INPUT_CLASS} />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-characters`} className="block text-[11px] font-bold text-fg-2">인물 메모 · 말투 규칙</label>
                <textarea id={`${idPrefix}-characters`} data-testid="notebooklm-characters-input" rows={3} value={characterNotes} onChange={(event) => setCharacterNotes(event.target.value)} className={TEXTAREA_CLASS} />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-synopsis`} className="block text-[11px] font-bold text-fg-2">회차 줄거리 · 대본</label>
                <textarea id={`${idPrefix}-synopsis`} data-testid="notebooklm-synopsis-input" rows={3} value={episodeSynopsisOrScript} onChange={(event) => setEpisodeSynopsisOrScript(event.target.value)} className={TEXTAREA_CLASS} />
              </div>
            </div>

            <div role="group" aria-label="오디오 오버뷰 커스텀 프롬프트 모드" className="flex flex-wrap gap-2">
              {AUDIO_FOCUS_ORDER.map((focusId) => {
                const option = bibleBundle.audioOverviewPrompts[focusId];
                const active = audioFocus === focusId;
                return (
                  <button
                    key={focusId}
                    type="button"
                    data-testid={`notebooklm-audio-focus-${focusId}`}
                    aria-pressed={active}
                    onClick={() => setAudioFocus(focusId)}
                    className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-bold", TACTILE_BTN, active ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                  >
                    <Headphones className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{option.labelKo}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5 rounded-xl border border-line bg-card/90 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-fg-3 tabular-nums">
                <span>{bibleBundle.fileName}</span>
                <span>{bibleBundle.sourceCharCount.toLocaleString("ko-KR")}자</span>
              </div>
              <pre data-testid="notebooklm-markdown-preview" className="min-w-0 max-h-36 overflow-auto overscroll-contain whitespace-pre-wrap break-words rounded-lg bg-panel p-2.5 text-[11px] leading-5 text-fg">
                {bibleBundle.markdownContent}
              </pre>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="notebooklm-copy-markdown-btn"
                onClick={() => { void handleCopy(bibleBundle.markdownContent, "원고 바이블 마크다운을 클립보드에 복사했어요."); }}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg hover:bg-raised", TACTILE_BTN)}
              >
                <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                <span>마크다운 복사</span>
              </button>
              <button
                type="button"
                data-testid="notebooklm-copy-prompt-btn"
                onClick={() => { void handleCopy(bibleBundle.activeAudioPromptKo, "오디오 오버뷰 커스텀 프롬프트를 복사했어요."); }}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg hover:bg-raised", TACTILE_BTN)}
              >
                <Headphones className="size-3.5 shrink-0" aria-hidden="true" />
                <span>오디오 프롬프트 복사</span>
              </button>
              <button
                type="button"
                data-testid="notebooklm-download-md-btn"
                onClick={handleDownloadMarkdown}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent hover:bg-accent/90", TACTILE_BTN)}
              >
                <Download className="size-3.5 shrink-0" aria-hidden="true" />
                <span>.md 다운로드</span>
              </button>
            </div>
            {actionStatusKo ? (
              <p role="status" aria-live="polite" data-testid="notebooklm-action-status" className="text-[11px] font-semibold text-good">
                {actionStatusKo}
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
