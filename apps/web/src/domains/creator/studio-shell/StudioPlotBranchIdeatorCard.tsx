/**
 * StudioPlotBranchIdeatorCard.tsx
 *
 * 프로젝트 단계(/studio/p/:id/story 등)에서 서버 AI 키나 로그인 없이도 즉시 동작하는
 * 스토리 바이블 연동 3갈래 플롯 분기 · 예상 독자 댓글 · 4컷 콘티 비파괴 추가(Undo 지원) 카드.
 */
import { ArrowRight, GitBranch, ListPlus, MessageSquareHeart, Sparkles, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioStoryBeat } from "../studio-storyboard-planner";

import { resolveProjectStoryBibleContext } from "./studio-ai-story-bible-bridge";
import { buildThreeWayPlotBranches, type PlotBranchArchetypeId, type PlotBranchOption } from "./studio-plot-branch-ideator";

export interface StudioPlotBranchIdeatorCardProps {
  readonly projectId: string;
  readonly projectTitle?: string;
  readonly prompt: string;
  readonly locale: "ko" | "en";
  readonly onLoadBranchIntoPrompt: (compiledPrompt: string) => void;
  readonly onAppendStoryBeats: (beats: readonly StudioStoryBeat[]) => readonly string[] | null;
  readonly onUndoAppendedStoryBeats: (beatIds: readonly string[]) => boolean;
  readonly onOpenBranchInEditor: (compiledPrompt: string) => void;
}

export function StudioPlotBranchIdeatorCard({
  projectId,
  projectTitle,
  prompt,
  locale,
  onLoadBranchIntoPrompt,
  onAppendStoryBeats,
  onUndoAppendedStoryBeats,
  onOpenBranchInEditor,
}: StudioPlotBranchIdeatorCardProps) {
  const bt = useBilingual("StudioPlotBranchIdeatorCard");
  const [expanded, setExpanded] = useState(true);
  const [selectedBranchId, setSelectedBranchId] = useState<PlotBranchArchetypeId>("twist-reframe");
  const [lastUndoState, setLastUndoState] = useState<{
    readonly branchId: PlotBranchArchetypeId;
    readonly beatIds: readonly string[];
  } | null>(null);

  const bibleSnapshot = useMemo(() => {
    if (typeof window === "undefined") {
      return { availableCount: 0, matchedItems: [] };
    }
    try {
      return resolveProjectStoryBibleContext(window.localStorage, projectId, prompt);
    } catch {
      return { availableCount: 0, matchedItems: [] };
    }
  }, [projectId, prompt]);

  const branches = useMemo(
    () =>
      buildThreeWayPlotBranches({
        prompt,
        projectTitle,
        contextItems: bibleSnapshot.matchedItems,
      }),
    [prompt, projectTitle, bibleSnapshot.matchedItems],
  );

  const selectedBranch: PlotBranchOption =
    branches.find((b) => b.id === selectedBranchId) ?? branches[0]!;

  return (
    <div
      data-testid="studio-plot-branch-ideator-card"
      className="mt-4 rounded-2xl border border-line bg-card/85 p-3.5 sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-fg [word-break:keep-all]">
            <GitBranch size={14} className="shrink-0 text-accent" aria-hidden="true" />
            {bt(
              "3갈래 플롯 분기 · 독자 반응 비교 설계기",
              "3-Way Plot Branching & Reader Reaction Matrix",
            )}
          </span>
          <span className="rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent">
            {bibleSnapshot.matchedItems.length > 0
              ? bt(
                  `스토리 바이블 ${bibleSnapshot.matchedItems.length}건 자동 반영`,
                  `${bibleSnapshot.matchedItems.length} Story Bible item(s) linked`,
                )
              : bt("₩0 로컬 즉시 설계", "Instant Local Matrix")}
          </span>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          data-testid="toggle-plot-branch-ideator-btn"
          onClick={() => setExpanded((prev) => !prev)}
          className={buttonClass({
            variant: "outline",
            size: "sm",
            className: "min-h-11 text-xs",
          })}
        >
          {expanded
            ? bt("분기 비교 접기", "Hide branches")
            : bt("3갈래 분기 비교 열기", "Compare 3 branches")}
        </button>
      </div>

      {expanded ? (
        <div className="mt-3 space-y-3">
          <div
            className="grid gap-2 lg:grid-cols-3"
            role="group"
            aria-label={bt("3갈래 전개 노선 선택", "Choose narrative branch")}
          >
            {branches.map((branch) => {
              const active = branch.id === selectedBranch.id;
              return (
                <button
                  key={branch.id}
                  type="button"
                  data-testid={`plot-branch-option-${branch.id}`}
                  aria-pressed={active}
                  onClick={() => setSelectedBranchId(branch.id)}
                  className={cn(
                    "flex min-h-11 flex-col justify-between rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                    active
                      ? "border-accent bg-accent-soft/45 shadow-xs"
                      : "border-line bg-panel/65 hover:border-accent/45 hover:bg-raised/60",
                  )}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="rounded bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent">
                        {locale === "ko" ? branch.badgeKo : branch.badgeEn}
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums text-fg-2">
                        {bt(`몰입도 ${branch.scrollTensionScore}점`, `Tension ${branch.scrollTensionScore}`)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-bold leading-5 text-fg [word-break:keep-all]">
                      {locale === "ko" ? branch.titleKo : branch.titleEn}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                      <strong className="font-semibold text-fg">{bt("오프닝:", "Hook:")}</strong>{" "}
                      {locale === "ko" ? branch.openingHookKo : branch.openingHookEn}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                      <strong className="font-semibold text-fg">{bt("반전:", "Turn:")}</strong>{" "}
                      {locale === "ko" ? branch.midpointTurnKo : branch.midpointTurnEn}
                    </p>
                  </div>
                  <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                    <MessageSquareHeart size={13} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                    <span>{locale === "ko" ? branch.readerCommentKo : branch.readerCommentEn}</span>
                  </p>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-line bg-panel/70 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="font-bold text-fg [word-break:keep-all]">
                {bt(
                  `선택한 노선 4컷 비트 프리뷰 · ${selectedBranch.badgeKo}`,
                  `Selected 4-Panel Beat Preview · ${selectedBranch.badgeEn}`,
                )}
              </strong>
              <span className="text-fg-3 [word-break:keep-all]">
                {bt("엔딩 훅:", "Closing hook:")}{" "}
                {locale === "ko" ? selectedBranch.cliffhangerKo : selectedBranch.cliffhangerEn}
              </span>
            </div>
            <ol className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {selectedBranch.beats.map((beat, index) => (
                <li
                  key={beat.id}
                  className="rounded-lg border border-line bg-card px-2.5 py-2 leading-5 text-fg-2 [word-break:keep-all]"
                >
                  <span className="font-mono font-bold tabular-nums text-accent">#{index + 1}</span>{" "}
                  {beat.summary}
                  {beat.dialogue ? (
                    <span className="mt-0.5 block font-semibold text-fg">{beat.dialogue}</span>
                  ) : null}
                </li>
              ))}
            </ol>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="plot-branch-append-beats-btn"
                onClick={() => {
                  const inserted = onAppendStoryBeats(selectedBranch.beats);
                  if (inserted && inserted.length > 0) {
                    setLastUndoState({ branchId: selectedBranch.id, beatIds: inserted });
                  }
                }}
                className={buttonClass({
                  variant: "solid",
                  size: "sm",
                  className: "min-h-11 gap-1.5 text-xs",
                })}
              >
                <ListPlus size={14} aria-hidden="true" />
                {bt("기획 컷 목록에 4컷 사본 추가", "Append 4 beats to story plan")}
              </button>

              {lastUndoState ? (
                <button
                  type="button"
                  data-testid="plot-branch-undo-beats-btn"
                  onClick={() => {
                    if (onUndoAppendedStoryBeats(lastUndoState.beatIds)) {
                      setLastUndoState(null);
                    }
                  }}
                  className={buttonClass({
                    variant: "outline",
                    size: "sm",
                    className: "min-h-11 gap-1.5 text-xs",
                  })}
                >
                  <Undo2 size={14} aria-hidden="true" />
                  {bt(
                    `방금 추가한 ${lastUndoState.beatIds.length}컷 되돌리기`,
                    `Undo ${lastUndoState.beatIds.length} added beats`,
                  )}
                </button>
              ) : null}

              <button
                type="button"
                data-testid="plot-branch-load-prompt-btn"
                onClick={() =>
                  onLoadBranchIntoPrompt(
                    locale === "ko"
                      ? selectedBranch.compiledPromptKo
                      : selectedBranch.compiledPromptEn,
                  )
                }
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 gap-1.5 text-xs",
                })}
              >
                <Sparkles size={14} aria-hidden="true" />
                {bt("요청 입력창으로 불러오기", "Load into prompt input")}
              </button>

              <button
                type="button"
                data-testid="plot-branch-open-editor-btn"
                onClick={() =>
                  onOpenBranchInEditor(
                    locale === "ko"
                      ? selectedBranch.compiledPromptKo
                      : selectedBranch.compiledPromptEn,
                  )
                }
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 gap-1.5 text-xs",
                })}
              >
                {bt("이 분기로 편집기 콘티 열기", "Open branch in editor")}
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
