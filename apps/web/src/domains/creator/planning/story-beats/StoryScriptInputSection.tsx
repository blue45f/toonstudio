/**
 * 스토리 아틀리에 장르 샘플 빠른 시작 및 대본·손그림 콘티 통합 입력 섹션.
 *
 * - 1클릭 장르 샘플 4종, 빠른 제작 형식 6종, 손그림 콘티 분석 드로어, 대본 도우미를 묶는다.
 * - 컷이 아직 0개인 초기 상태에서는 후반 내보내기·립싱크·GPU 큐를 숨기고, 컷 생성 뒤에도 접이식으로 정돈한다.
 */
import {
  ChevronRight,
  Download,
  FileImage,
  Layers,
  Send,
  SlidersHorizontal,
  Wand2,
} from "lucide-react";
import { useState } from "react";
import type { EpisodePlanWithSynopsis } from "../studio-episode-synopsis";
import {
  PLOTR_GENRE_TEMPLATES,
  PLOTR_REWRITE_DIRECTIVES,
} from "./story-beat-genre-templates";
import {
  PLOTR_FORMAT_META,
  type PlotrDocumentState,
  type PlotrGenreTemplateId,
  type PlotrInputMode,
  type StoryScriptAnalysisDepth,
  type StoryWorkflowStageFilter,
} from "./story-beat-types";
import { PlotrScriptHelperDrawer } from "./StoryBeatScriptHelperDrawer";
import type { StoryAudienceQuickPreset } from "./story-atelier-presets-and-blocking";
import {
  StoryMotionHandoffControl,
  StoryVisualFormatCards,
} from "./StoryVisualFormatCards";
import { StoryImageExportControls } from "./StoryImageExportControls";
import { StoryLipSyncControls } from "./StoryLipSyncControls";
import { StoryDurableImageControls } from "./StoryDurableImageControls";
import { StoryNativeEditorHandoffControl } from "./StoryNativeEditorHandoffControl";
import { StoryHandDrawnContiDrawer } from "./StoryHandDrawnContiDrawer";
import { StoryScriptDramaturgyCard } from "./StoryScriptDramaturgyCard";
import type { SynthesizedContiResult } from "./story-hand-drawn-conti-analysis";

export interface StoryScriptInputSectionProps {
  readonly document: PlotrDocumentState;
  readonly readCurrent: () => PlotrDocumentState;
  readonly expertMode: boolean;
  readonly stageFilter?: StoryWorkflowStageFilter;
  readonly readOnlyOrBusy: boolean;
  readonly scriptAiBusy: boolean;
  readonly analysisDepth: StoryScriptAnalysisDepth;
  readonly onChangeAnalysisDepth: (depth: StoryScriptAnalysisDepth) => void;
  readonly showHandDrawnContiDrawer: boolean;
  readonly onToggleHandDrawnContiDrawer: (next?: boolean) => void;
  readonly activeEpisodePlan: EpisodePlanWithSynopsis | null;
  readonly canApplyToEpisodePlan: boolean;
  readonly storyboardHref: string | null;
  readonly motionHandoffBusy: boolean;
  readonly motionHandoffHref: string | null;
  readonly onPrepareMotionHandoff: () => Promise<string | null>;
  readonly onCommitDocument: (updater: (previous: PlotrDocumentState) => PlotrDocumentState, feedback?: string, guard?: () => boolean) => boolean | Promise<boolean>;
  readonly onProtectedChange: (next: PlotrDocumentState, guard?: () => boolean) => boolean | Promise<boolean>;
  readonly onApplyGenreTemplate: (templateId: PlotrGenreTemplateId) => void;
  readonly onApplyAudiencePreset: (preset: StoryAudienceQuickPreset) => void;
  readonly onApplySynthesizedHandDrawnConti: (synthesized: SynthesizedContiResult) => void;
  readonly onGenerateDraftFromHelper: () => void;
  readonly onExtractCharacters: () => void;
  readonly onSplitScriptToCuts: () => void;
  readonly onExportTextConti: () => void;
  readonly onExportLayeredBundle: () => void;
  readonly onApplyToEpisode: () => void;
  readonly onRunScriptAnalyze: () => void;
  readonly onApplyRewrite: (directive: string) => void;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function StoryScriptInputSection({
  document: doc,
  readCurrent,
  expertMode,
  stageFilter = "all",
  readOnlyOrBusy,
  scriptAiBusy,
  analysisDepth,
  onChangeAnalysisDepth,
  showHandDrawnContiDrawer,
  onToggleHandDrawnContiDrawer,
  activeEpisodePlan,
  canApplyToEpisodePlan,
  storyboardHref,
  motionHandoffBusy,
  motionHandoffHref,
  onPrepareMotionHandoff,
  onCommitDocument,
  onProtectedChange,
  onApplyGenreTemplate,
  onApplyAudiencePreset,
  onApplySynthesizedHandDrawnConti,
  onGenerateDraftFromHelper,
  onExtractCharacters,
  onSplitScriptToCuts,
  onExportTextConti,
  onExportLayeredBundle,
  onApplyToEpisode,
  onRunScriptAnalyze,
  onApplyRewrite,
}: StoryScriptInputSectionProps) {
  const [showScriptHelper, setShowScriptHelper] = useState(false);
  const [rewriteDirective, setRewriteDirective] = useState("");

  const showScriptStage = stageFilter === "all" || stageFilter === "script";
  const showPostOutputTools =
    stageFilter === "output" || (stageFilter === "all" && doc.cuts.length > 0);

  return (
    <>
      {showScriptStage ? (
        <>
          <section aria-label="장르 샘플로 바로 시작하기" className="space-y-2">
            <h3 className="text-xs font-bold text-fg-2">장르 샘플 1클릭 시작</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {PLOTR_GENRE_TEMPLATES.map((tpl) => {
                const active = doc.templateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    data-testid={`plotr-template-${tpl.id}`}
                    data-active={active ? "true" : "false"}
                    style={{ ["--tpl-accent" as string]: tpl.accentOklch }}
                    onClick={() => onApplyGenreTemplate(tpl.id)}
                    className="plotr-template-card flex min-h-11 items-center gap-2.5 rounded-xl p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <svg viewBox="0 0 24 28" width="24" height="28" aria-hidden="true" className="shrink-0">
                      <rect x="1.5" y="1.5" width="21" height="7" rx="2" fill="var(--tpl-accent, var(--color-accent))" fillOpacity="0.86" />
                      <rect x="1.5" y="10.5" width="11" height="7" rx="1.8" fill="var(--tpl-accent, var(--color-accent))" fillOpacity="0.48" />
                      <rect x="14" y="10.5" width="8.5" height="7" rx="1.8" fill="var(--tpl-accent, var(--color-accent))" fillOpacity="0.28" />
                      <rect x="1.5" y="19.5" width="21" height="7" rx="2" fill="var(--tpl-accent, var(--color-accent))" fillOpacity="0.66" />
                    </svg>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-bold text-fg">{tpl.labelKo}</span>
                        <span className="shrink-0 text-xs font-medium text-fg-3">{tpl.badgeKo}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-xs text-fg-2">{tpl.summaryKo}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section
            aria-label="대본 입력과 컷 나누기"
            className="space-y-3 rounded-xl border border-line bg-card p-3.5"
          >
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-fg">화면비 · 제작 형식</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="story-open-hand-drawn-conti-btn"
                    aria-expanded={showHandDrawnContiDrawer}
                    onClick={() => onToggleHandDrawnContiDrawer()}
                    className={`${BTN} ${
                      showHandDrawnContiDrawer
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg hover:bg-raised"
                    }`}
                  >
                    <FileImage className="size-3.5 text-accent" aria-hidden="true" />
                    <span>{showHandDrawnContiDrawer ? "손그림 콘티 닫기" : "손그림 콘티 분석"}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="plotr-open-script-helper"
                    onClick={() => setShowScriptHelper((v) => !v)}
                    className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
                  >
                    <Wand2 className="size-3.5 text-accent" aria-hidden="true" />
                    <span>{showScriptHelper ? "초안 도우미 닫기" : "대본 초안 만들기"}</span>
                  </button>
                </div>
              </div>
              <StoryVisualFormatCards
                activeFormat={doc.format}
                onSelectFormat={(fmt) =>
                  onCommitDocument((prev) => ({ ...prev, format: fmt }))
                }
                onSelectAudiencePreset={onApplyAudiencePreset}
              />
            </div>

            {showHandDrawnContiDrawer ? (
              <StoryHandDrawnContiDrawer
                document={doc}
                disabled={readOnlyOrBusy}
                onApplySynthesizedConti={onApplySynthesizedHandDrawnConti}
                onClose={() => onToggleHandDrawnContiDrawer(false)}
              />
            ) : null}

            {showScriptHelper ? (
              <PlotrScriptHelperDrawer
                document={doc}
                busy={scriptAiBusy}
                onUpdateDocument={onCommitDocument}
                onGenerateDraft={onGenerateDraftFromHelper}
                onExtractCharacters={onExtractCharacters}
              />
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
              <span className="truncate">{PLOTR_FORMAT_META[doc.format].hintKo}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <div role="group" aria-label="대본 분석 깊이" className="inline-flex gap-1">
                  {(
                    [
                      { id: "concise", label: "간결" },
                      { id: "detailed", label: "정밀 글콘티" },
                    ] as const
                  ).map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      data-testid={`story-analysis-depth-${tier.id}`}
                      aria-pressed={analysisDepth === tier.id}
                      onClick={() => onChangeAnalysisDepth(tier.id)}
                      className={`${BTN} ${
                        analysisDepth === tier.id
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-panel text-fg-2"
                      }`}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>

                <div role="group" aria-label="입력 글 형식" className="inline-flex gap-1">
                  {(["script", "webnovel-story"] as PlotrInputMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={doc.inputMode === mode}
                      onClick={() =>
                        onCommitDocument((prev) => ({ ...prev, inputMode: mode }))
                      }
                      className={`${BTN} ${
                        doc.inputMode === mode
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-panel text-fg-2"
                      }`}
                    >
                      {mode === "script" ? "대본([컷 1])" : "소설 문장"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <textarea
              rows={4}
              data-testid="plotr-script-textarea"
              aria-label="대본 또는 줄거리 원고 입력"
              value={doc.rawScript}
              onChange={(e) => onCommitDocument((prev) => ({ ...prev, rawScript: e.target.value }))}
              placeholder="[컷 1] 장면 설명과 대사를 적거나 소설 문장을 붙여 넣으세요."
              className="w-full rounded-xl border border-line bg-panel p-3 text-xs leading-relaxed text-fg placeholder:text-fg-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            />

            <StoryScriptDramaturgyCard
              rawScript={doc.rawScript}
              format={doc.format}
              disabled={readOnlyOrBusy}
              onApplyStructuredScript={(nextScript, noticeKo) => {
                void onCommitDocument((prev) => ({ ...prev, inputMode: "script", rawScript: nextScript }), noticeKo);
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="plotr-split-cuts-btn"
                  disabled={!doc.rawScript.trim()}
                  title={!doc.rawScript.trim() ? "대본을 입력하거나 위 샘플을 먼저 선택해 주세요" : undefined}
                  onClick={onSplitScriptToCuts}
                  className={`${BTN} border-accent bg-accent text-on-accent disabled:opacity-40`}
                >
                  대본을 컷으로 나누기
                </button>

                <button
                  type="button"
                  data-testid="story-analyze-manuscript-btn"
                  disabled={!doc.rawScript.trim() || scriptAiBusy}
                  title={!doc.rawScript.trim() ? "분석할 대본을 먼저 입력해 주세요" : undefined}
                  onClick={onRunScriptAnalyze}
                  className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
                >
                  <SlidersHorizontal className="size-3.5 text-accent" aria-hidden="true" />
                  <span>원고 AI 분석</span>
                </button>

                {activeEpisodePlan && canApplyToEpisodePlan ? (
                  <button
                    type="button"
                    data-testid="plotr-apply-episode-plan-btn"
                    disabled={doc.cuts.length === 0}
                    title={doc.cuts.length === 0 ? "먼저 컷을 나눠 주세요" : undefined}
                    onClick={onApplyToEpisode}
                    className={`${BTN} border-accent/50 bg-accent-soft text-accent disabled:opacity-40`}
                  >
                    <Send className="size-3.5" aria-hidden="true" />
                    <span>{activeEpisodePlan.episodeNumber}화 줄거리 반영</span>
                  </button>
                ) : null}

                {storyboardHref ? (
                  <StoryNativeEditorHandoffControl
                    document={doc}
                    href={storyboardHref}
                    disabled={readOnlyOrBusy}
                  />
                ) : null}
              </div>

              <details className="rounded-lg border border-line bg-panel">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-semibold text-fg-2 hover:text-fg">
                  <Download className="size-3.5 text-accent" aria-hidden="true" />
                  <span>글콘티 · 모션 내보내기</span>
                </summary>
                <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
                  <button
                    type="button"
                    data-testid="plotr-export-conti-btn"
                    disabled={doc.cuts.length === 0}
                    title={doc.cuts.length === 0 ? "먼저 컷을 나눠 주세요" : undefined}
                    onClick={onExportTextConti}
                    className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    <span>글콘티(.txt)</span>
                  </button>

                  <button
                    type="button"
                    data-testid="story-export-layered-btn"
                    disabled={doc.cuts.length === 0}
                    title={doc.cuts.length === 0 ? "먼저 컷을 나눠 주세요" : undefined}
                    onClick={onExportLayeredBundle}
                    className={`${BTN} border-line bg-card text-fg hover:bg-raised disabled:opacity-40`}
                  >
                    <Layers className="size-3.5 text-accent" aria-hidden="true" />
                    <span>제작 지시서(.json)</span>
                  </button>

                  <StoryMotionHandoffControl
                    disabled={doc.cuts.length === 0 || motionHandoffBusy}
                    handoffHref={motionHandoffHref}
                    btnClass={BTN}
                    onTrigger={onPrepareMotionHandoff}
                  />
                </div>
              </details>
            </div>

            {expertMode && doc.rawScript.trim() ? (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
                <input
                  type="text"
                  value={rewriteDirective}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter" && rewriteDirective.trim()) {
                      e.preventDefault();
                      onApplyRewrite(rewriteDirective);
                    }
                  }}
                  onChange={(e) => setRewriteDirective(e.target.value)}
                  placeholder="지시문으로 대본 다듬기 (예: 주인공을 더 냉소적으로)"
                  aria-label="대본 수정 지시문"
                  className="min-h-11 min-w-[14rem] flex-1 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg"
                />
                <button
                  type="button"
                  disabled={!rewriteDirective.trim()}
                  title={!rewriteDirective.trim() ? "수정 방향을 입력해 주세요" : undefined}
                  onClick={() => onApplyRewrite(rewriteDirective)}
                  className={`${BTN} border-line bg-panel text-fg hover:bg-raised disabled:opacity-40`}
                >
                  지시대로 다듬기
                </button>
                {PLOTR_REWRITE_DIRECTIVES.slice(0, 2).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onApplyRewrite(preset)}
                    className={`${BTN} border-line bg-panel text-fg-2 hover:text-fg`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            ) : null}
          </section>
        </>
      ) : null}

      {showPostOutputTools ? (
        <details
          data-testid="story-post-output-disclosure"
          open={stageFilter === "output"}
          className="rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-bold text-fg">
            <span className="inline-flex items-center gap-1.5">
              <ChevronRight className="size-4 text-accent" aria-hidden="true" />
              <span>고해상도 내보내기(4K · PSD · PDF) · 2D 립싱크 · 백그라운드 GPU 생성</span>
            </span>
            <span className="font-normal text-fg-2 tabular-nums">{doc.cuts.length}컷 준비</span>
          </summary>
          <div className="mt-3 space-y-3 border-t border-line pt-3">
            <StoryImageExportControls document={doc} />
            <StoryLipSyncControls document={doc} readOnly={readOnlyOrBusy} />
            <StoryDurableImageControls
              document={doc}
              readCurrent={readCurrent}
              onChange={onProtectedChange}
              readOnly={readOnlyOrBusy}
            />
          </div>
        </details>
      ) : null}
    </>
  );
}

export default StoryScriptInputSection;
