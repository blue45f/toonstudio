import { BookMarked, Check, Copy, Download, Gauge, Headphones, Layers, ShieldCheck } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n-core";
import { cn } from "@/shared/lib/utils";

import {
  AI_STUDIO_ALLOCATION_PRESETS,
  AI_STUDIO_BILLING_BASIS_LABEL_EN,
  DEFAULT_NOTEBOOK_LM_BIBLE_INPUT,
  EXPIRY_PRIORITY_WATERFALL,
  buildNotebookLmWorldBibleBundle,
  planAiStudioMonthlyAllocation,
  type AiStudioAllocationLaneId,
  type AiStudioAllocationPresetId,
  type ExpiryPriorityTierId,
  type NotebookLmAudioFocusId,
} from "./google-pro-credit-maximizer";
import {
  AI_STUDIO_LANE_COPY_EN,
  AI_STUDIO_PRESET_COPY_EN,
  AI_STUDIO_SETUP_CHECKLIST_EN,
  DEFAULT_NOTEBOOK_LM_BIBLE_INPUT_EN,
  EXPIRY_POOL_COPY_EN,
  EXPIRY_TIER_COPY_EN,
  describeWorkloadShareEn,
} from "./google-pro-credit-maximizer-copy";

export interface StudioCreditMaximizerPanelProps {
  readonly className?: string;
}

interface ActionStatusMessage {
  readonly ko: string;
  readonly en: string;
}

const TACTILE_BTN = "transition-colors enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const INPUT_CLASS = "min-h-11 w-full rounded-xl border border-line bg-card px-3 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent";
const TEXTAREA_CLASS = "w-full rounded-xl border border-line bg-card p-2.5 text-xs leading-5 text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent";
const AUDIO_FOCUS_ORDER: readonly NotebookLmAudioFocusId[] = Object.freeze(["editor-continuity-briefing", "reader-promo-podcast"]);

const WATERFALL_SVG_NODES: readonly {
  readonly id: ExpiryPriorityTierId;
  readonly x: number;
  readonly w: number;
  readonly tone: string;
  readonly fillOp: number;
  readonly strokeOp: number;
  readonly titleKo: string;
  readonly subKo: string;
  readonly hintKo: string;
}[] = Object.freeze([
  { id: "daily-reset", x: 4, w: 166, tone: "text-accent", fillOp: 0.12, strokeOp: 0.55, titleKo: "1. 일일 리셋", subKo: "매일 00:00 UTC", hintKo: "CF · Gemini · Flow 50" },
  { id: "monthly-expiring", x: 200, w: 166, tone: "text-warn", fillOp: 0.12, strokeOp: 0.55, titleKo: "2. 매월 소멸", subKo: "이월 없음 · 월내 소진", hintKo: "Flow · AI Studio · NLM" },
  { id: "retained-balance", x: 396, w: 166, tone: "text-fg", fillOp: 0.06, strokeOp: 0.35, titleKo: "3. 보유 잔액", subKo: "잔액 0 슬롯 건너뜀", hintKo: "Claude · Meshy · MCP" },
  { id: "local-zero-cost", x: 592, w: 164, tone: "text-good", fillOp: 0.12, strokeOp: 0.55, titleKo: "4. ₩0 로컬", subKo: "영구 오프라인 안전망", hintKo: "WASM64 · P2P · Ollama" },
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
  const bi = useBilingual("studio-credit-maximizer");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.toLowerCase().startsWith("ko");
  const bundleLocale = isKo ? "ko" : "en";
  const defaultBibleInput = isKo ? DEFAULT_NOTEBOOK_LM_BIBLE_INPUT : DEFAULT_NOTEBOOK_LM_BIBLE_INPUT_EN;

  const [selectedPresetId, setSelectedPresetId] = useState<AiStudioAllocationPresetId>("balanced");
  const [titleOverride, setTitleOverride] = useState<string | null>(null);
  const [genreOverride, setGenreOverride] = useState<string | null>(null);
  const [characterNotesOverride, setCharacterNotesOverride] = useState<string | null>(null);
  const [synopsisOverride, setSynopsisOverride] = useState<string | null>(null);
  const [audioFocus, setAudioFocus] = useState<NotebookLmAudioFocusId>(DEFAULT_NOTEBOOK_LM_BIBLE_INPUT.audioFocus ?? "editor-continuity-briefing");
  const [actionStatus, setActionStatus] = useState<ActionStatusMessage | null>(null);

  const title = titleOverride ?? defaultBibleInput.title;
  const genre = genreOverride ?? defaultBibleInput.genre;
  const characterNotes = characterNotesOverride ?? defaultBibleInput.characterNotes;
  const episodeSynopsisOrScript = synopsisOverride ?? defaultBibleInput.episodeSynopsisOrScript;

  const activePreset = useMemo(
    () => AI_STUDIO_ALLOCATION_PRESETS.find((preset) => preset.id === selectedPresetId) ?? AI_STUDIO_ALLOCATION_PRESETS[0],
    [selectedPresetId],
  );
  const allocationPlan = useMemo(() => planAiStudioMonthlyAllocation(activePreset?.weights), [activePreset]);
  const bibleBundle = useMemo(
    () => buildNotebookLmWorldBibleBundle({ title, genre, characterNotes, episodeSynopsisOrScript, audioFocus, locale: bundleLocale }),
    [title, genre, characterNotes, episodeSynopsisOrScript, audioFocus, bundleLocale],
  );

  async function handleCopy(text: string, successLabel: ActionStatusMessage): Promise<void> {
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
        setActionStatus({
          ko: "이 브라우저에서는 클립보드 자동 복사가 지원되지 않아 미리보기에서 직접 복사해 주세요.",
          en: "Automatic clipboard copy is unavailable in this browser. Copy directly from the preview.",
        });
        return;
      }
      await navigator.clipboard.writeText(text);
      setActionStatus(successLabel);
    } catch {
      setActionStatus({
        ko: "클립보드 복사 권한을 확인한 뒤 다시 시도해 주세요.",
        en: "Check clipboard permissions and try copying again.",
      });
    }
  }

  function handleDownloadMarkdown(): void {
    const ok = triggerMarkdownDownload(bibleBundle.fileName, bibleBundle.markdownContent);
    setActionStatus(
      ok
        ? {
          ko: `${bibleBundle.fileName} 파일을 내려받았어요.`,
          en: `Downloaded ${bibleBundle.fileName}.`,
        }
        : {
          ko: "현재 환경에서는 파일 내려받기를 시작할 수 없어 마크다운 복사를 이용해 주세요.",
          en: "File download is unavailable in this environment. Use Copy Markdown instead.",
        },
    );
  }

  const activePresetEn = activePreset ? AI_STUDIO_PRESET_COPY_EN[activePreset.id] : AI_STUDIO_PRESET_COPY_EN.balanced;
  const gaugeAriaLabel = bi(
    `AI Studio 월간 안전 배분: 비전 QA ${allocationPlan.effectiveBudgetShares.visionQaPct}%, 다국어 TTS ${allocationPlan.effectiveBudgetShares.ttsRehearsalPct}%, 장편 대본 ${allocationPlan.effectiveBudgetShares.longScriptPct}%, 안전 버퍼 ${allocationPlan.reserveBufferPct}%`,
    `AI Studio monthly safe split: Vision QA ${allocationPlan.effectiveBudgetShares.visionQaPct}%, Multilingual TTS ${allocationPlan.effectiveBudgetShares.ttsRehearsalPct}%, Long-Arc Script ${allocationPlan.effectiveBudgetShares.longScriptPct}%, Safety Buffer ${allocationPlan.reserveBufferPct}%`,
  );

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
            <span>{bi("Google AI Pro 통합 소진 플래너 · NotebookLM Plus 원고 바이블", "Google AI Pro Credit Planner · NotebookLM Plus World Bible")}</span>
          </p>
          <h3 className="text-balance text-lg font-bold tracking-[-0.02em] text-fg">
            {bi(
              "소멸 주기가 짧은 무료·구독 풀부터 알뜰하게 쓰는 4단계 워터폴",
              "4-Tier Waterfall Spending Shortest-Expiry Free & Plan Pools First",
            )}
          </h3>
          <p className="text-xs leading-5 text-fg-2">
            {bi(
              "매일 초기화되는 풀을 먼저 쓰고, 매월 사라지는 Google AI Pro 혜택은 95% 안전 차단선 안에서 배분한 뒤 보유 잔액과 ₩0 로컬 엔진으로 이어가요.",
              "Spend daily-reset quotas first, allocate monthly Google AI Pro perks inside the 95% safety cutoff, then fall back to retained balances and the KRW 0 local engine.",
            )}
          </p>
        </div>
        <span data-testid="maximizer-zero-overage-pill" className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-line bg-panel px-3 py-1.5 text-xs font-bold text-fg tabular-nums">
          <ShieldCheck className="size-3.5 shrink-0 text-good" aria-hidden="true" />
          <span>{bi("95% 안전 차단 · 초과 결제 ₩0", "95% Safety Cutoff · KRW 0 Extra Billing")}</span>
        </span>
      </header>

      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-panel/75 p-3">
          <svg aria-hidden="true" viewBox="0 0 760 88" className="h-auto w-full overflow-visible" data-testid="expiry-waterfall-svg">
            {WATERFALL_SVG_NODES.map((node, index) => {
              const tierEn = EXPIRY_TIER_COPY_EN[node.id];
              return (
                <g key={node.id}>
                  <g className={node.tone}>
                    <rect x={node.x} y="8" width={node.w} height="72" rx="12" fill="currentColor" fillOpacity={node.fillOp} stroke="currentColor" strokeOpacity={node.strokeOp} strokeWidth="1.5" />
                    <text x={node.x + 14} y="34" fill="currentColor" fontSize="12" fontWeight="700">{bi(node.titleKo, tierEn.shortLabelEn)}</text>
                    <text x={node.x + 14} y="54" className="fill-fg-2" fontSize="11">{bi(node.subKo, tierEn.svgSubEn)}</text>
                    <text x={node.x + 14} y="69" className="fill-fg-3" fontSize="10">{bi(node.hintKo, tierEn.svgHintEn)}</text>
                  </g>
                  {index < WATERFALL_SVG_NODES.length - 1 ? (
                    <path
                      d={`M${node.x + node.w + 4} 44 H${node.x + node.w + 26} M${node.x + node.w + 20} 38 L${node.x + node.w + 26} 44 L${node.x + node.w + 20} 50`}
                      fill="none" stroke="currentColor" className="text-fg-3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"
                    />
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>

        <ol aria-label={bi("소멸 주기 우선순위 소진 워터폴 4계층", "4-tier expiry-priority credit waterfall")} data-testid="expiry-waterfall-tier-list" className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {EXPIRY_PRIORITY_WATERFALL.map((tier) => {
            const tierEn = EXPIRY_TIER_COPY_EN[tier.id];
            return (
              <li key={tier.id} data-testid={`expiry-tier-${tier.id}`} className="flex min-w-0 flex-col justify-between gap-2.5 rounded-xl border border-line bg-panel/70 p-3 text-xs">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums", tierAccentBadgeClass(tier.id))}>{bi(tier.shortLabelKo, tierEn.shortLabelEn)}</span>
                    <span className="text-[11px] font-semibold text-fg-3 tabular-nums">{bi(tier.resetCadenceKo, tierEn.resetCadenceEn)}</span>
                  </div>
                  <p className="font-bold text-fg">{bi(tier.labelKo, tierEn.labelEn)}</p>
                  <ul className="space-y-1.5">
                    {tier.pools.map((poolItem) => {
                      const poolEn = EXPIRY_POOL_COPY_EN[poolItem.id];
                      return (
                        <li key={poolItem.id} className="rounded-lg border border-line/80 bg-card/85 px-2.5 py-1.5">
                          <p className="font-bold text-fg">
                            {bi(poolItem.nameKo, poolEn?.nameEn ?? poolItem.nameKo)}{" "}
                            <span className="font-semibold text-accent tabular-nums">· {bi(poolItem.quotaLabelKo, poolEn?.quotaLabelEn ?? poolItem.quotaLabelKo)}</span>
                          </p>
                          <p className="mt-0.5 text-[11px] leading-4 text-fg-2">{bi(poolItem.webtoonRoleKo, poolEn?.webtoonRoleEn ?? poolItem.webtoonRoleKo)}</p>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <p className="border-t border-line/70 pt-2 text-[11px] font-semibold leading-4 text-good">{bi(tier.guardRuleKo, tierEn.guardRuleEn)}</p>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section aria-labelledby={`${idPrefix}-ai-studio-heading`} data-testid="ai-studio-allocator-card" className="flex min-w-0 flex-col justify-between gap-3.5 rounded-2xl border border-line bg-panel/75 p-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
                <Gauge className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{bi(allocationPlan.billingBasisLabelKo, AI_STUDIO_BILLING_BASIS_LABEL_EN)}</span>
              </p>
              <h4 id={`${idPrefix}-ai-studio-heading`} className="text-sm font-bold text-fg">
                {bi("AI Studio 95% 안전 차단선 월간 배분 프리셋", "AI Studio 95% Safety-Cutoff Monthly Presets")}
              </h4>
              <p className="text-xs leading-5 text-fg-2">{bi(activePreset?.descriptionKo ?? "", activePresetEn.descriptionEn)}</p>
            </div>

            <div role="group" aria-label={bi("AI Studio 95% 배분 프리셋", "AI Studio 95% allocation presets")} className="flex flex-wrap gap-2">
              {AI_STUDIO_ALLOCATION_PRESETS.map((preset) => {
                const active = preset.id === selectedPresetId;
                const presetEn = AI_STUDIO_PRESET_COPY_EN[preset.id];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`ai-studio-preset-${preset.id}`}
                    aria-pressed={active}
                    onClick={() => setSelectedPresetId(preset.id)}
                    className={cn("inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-bold", TACTILE_BTN, active ? "bg-accent text-on-accent" : "border border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
                  >
                    {bi(preset.labelKo, presetEn.labelEn)}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 rounded-xl border border-line bg-card/90 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-bold tabular-nums">
                <span className="text-fg">{bi(`안전 배분 한도 ${allocationPlan.safeCutoffPct}%`, `Safe Allocation Cap ${allocationPlan.safeCutoffPct}%`)}</span>
                <span className="text-fg-3">{bi(`여유 버퍼 ${allocationPlan.reserveBufferPct}% · 초과 결제 ₩0`, `Reserve Buffer ${allocationPlan.reserveBufferPct}% · KRW 0 Extra`)}</span>
              </div>
              <div
                role="img"
                data-testid="ai-studio-allocation-gauge"
                aria-label={gaugeAriaLabel}
                className="flex h-3.5 w-full overflow-hidden rounded-full border border-line bg-panel"
              >
                {allocationPlan.lanes.map((lane) => (
                  <span key={lane.id} style={{ width: `${lane.effectiveSafePct}%` }} className={cn("h-full transition-[width] duration-200 motion-reduce:transition-none", laneBarClass(lane.id))} />
                ))}
                <span style={{ width: `${allocationPlan.reserveBufferPct}%` }} className="h-full border-l border-line bg-raised" />
              </div>
              <ul className="space-y-2 pt-1 text-xs">
                {allocationPlan.lanes.map((lane) => {
                  const laneEn = AI_STUDIO_LANE_COPY_EN[lane.id];
                  return (
                    <li key={lane.id} data-testid={`ai-studio-lane-${lane.id}`} className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-bold text-fg">
                          <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-full", laneBarClass(lane.id))} />
                          <span>{bi(lane.labelKo, laneEn.labelEn)}</span>
                        </p>
                        <p className="mt-0.5 text-[11px] leading-4 text-fg-2">
                          {bi(lane.estimatedWorkloadKo, describeWorkloadShareEn(lane.id, lane.effectiveSafePct))}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md bg-panel px-2 py-0.5 text-[11px] font-bold text-fg tabular-nums">
                        {bi(`${lane.effectiveSafePct}% (비중 ${lane.normalizedPct}%)`, `${lane.effectiveSafePct}% (${lane.normalizedPct}% share)`)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <ul className="space-y-1 border-t border-line/80 pt-2.5 text-[11px] leading-4 text-fg-2">
            {allocationPlan.setupChecklistKo.map((item, idx) => (
              <li key={item} className="flex items-start gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-good" aria-hidden="true" />
                <span>{bi(item, AI_STUDIO_SETUP_CHECKLIST_EN[idx] ?? item)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby={`${idPrefix}-notebooklm-heading`} data-testid="notebooklm-bible-card" className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-line bg-panel/75 p-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
                <BookMarked className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{bi("NotebookLM Plus 5배 한도 원클릭 번들", "NotebookLM Plus 5x Limit One-Click Bundle")}</span>
              </p>
              <h4 id={`${idPrefix}-notebooklm-heading`} className="text-sm font-bold text-fg">
                {bi("원고 바이블 마크다운(.md) · 오디오 오버뷰 프롬프트 생성", "Build World-Bible Markdown (.md) & Audio Overview Prompts")}
              </h4>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-title`} className="block text-[11px] font-bold text-fg-2">{bi("작품 제목", "Series Title")}</label>
                <input id={`${idPrefix}-title`} data-testid="notebooklm-title-input" type="text" value={title} onChange={(event) => setTitleOverride(event.target.value)} className={INPUT_CLASS} />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-genre`} className="block text-[11px] font-bold text-fg-2">{bi("장르", "Genre")}</label>
                <input id={`${idPrefix}-genre`} data-testid="notebooklm-genre-input" type="text" value={genre} onChange={(event) => setGenreOverride(event.target.value)} className={INPUT_CLASS} />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-characters`} className="block text-[11px] font-bold text-fg-2">{bi("인물 메모 · 말투 규칙", "Character Notes & Speech Rules")}</label>
                <textarea id={`${idPrefix}-characters`} data-testid="notebooklm-characters-input" rows={3} value={characterNotes} onChange={(event) => setCharacterNotesOverride(event.target.value)} className={TEXTAREA_CLASS} />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-synopsis`} className="block text-[11px] font-bold text-fg-2">{bi("회차 줄거리 · 대본", "Episode Synopsis & Script")}</label>
                <textarea id={`${idPrefix}-synopsis`} data-testid="notebooklm-synopsis-input" rows={3} value={episodeSynopsisOrScript} onChange={(event) => setSynopsisOverride(event.target.value)} className={TEXTAREA_CLASS} />
              </div>
            </div>

            <div role="group" aria-label={bi("오디오 오버뷰 커스텀 프롬프트 모드", "Audio Overview custom prompt mode")} className="flex flex-wrap gap-2">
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
                    <span>{bi(option.labelKo, option.labelEn)}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5 rounded-xl border border-line bg-card/90 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-fg-3 tabular-nums">
                <span>{bibleBundle.fileName}</span>
                <span>
                  {isKo
                    ? `${bibleBundle.sourceCharCount.toLocaleString("ko-KR")}자`
                    : `${bibleBundle.sourceCharCount.toLocaleString("en-US")} chars`}
                </span>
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
                onClick={() => {
                  void handleCopy(bibleBundle.markdownContent, {
                    ko: "원고 바이블 마크다운을 클립보드에 복사했어요.",
                    en: "Copied world-bible Markdown to clipboard.",
                  });
                }}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg hover:bg-raised", TACTILE_BTN)}
              >
                <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{bi("마크다운 복사", "Copy Markdown")}</span>
              </button>
              <button
                type="button"
                data-testid="notebooklm-copy-prompt-btn"
                onClick={() => {
                  void handleCopy(bibleBundle.activeAudioPrompt, {
                    ko: "오디오 오버뷰 커스텀 프롬프트를 복사했어요.",
                    en: "Copied Audio Overview custom prompt.",
                  });
                }}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-bold text-fg hover:bg-raised", TACTILE_BTN)}
              >
                <Headphones className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{bi("오디오 프롬프트 복사", "Copy Audio Prompt")}</span>
              </button>
              <button
                type="button"
                data-testid="notebooklm-download-md-btn"
                onClick={handleDownloadMarkdown}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent hover:bg-accent/90", TACTILE_BTN)}
              >
                <Download className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{bi(".md 다운로드", "Download .md")}</span>
              </button>
            </div>
            {actionStatus ? (
              <p role="status" aria-live="polite" data-testid="notebooklm-action-status" className="text-[11px] font-semibold text-good">
                {bi(actionStatus.ko, actionStatus.en)}
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
