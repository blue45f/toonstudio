import { useMemo, useState } from "react";
import { ArrowUpRight, CalendarClock, Check, Clock, Copy, Send, Shield, Sparkles } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { buildLivingSpecThirtySecBrief } from "../fresh-ideas/studio-surface-meeting-brief-bridge";
import { publishPaceHandoffToFreshIdeas } from "../fresh-ideas/fresh-ideas-spark-pace-bridge";
import type { MeetingDecisionItem, StoryLivingSpecState } from "./studio-story-living-spec-types";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const BTN_SM = `inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none ${FOCUS_RING}`;

export function StudioLivingSpecMeetingBriefPanel({
  state,
  seasonTitleKo,
  onJumpToNode,
  onSendDecisionsToProposalGate,
  onNotify,
}: {
  readonly state: StoryLivingSpecState;
  readonly seasonTitleKo?: string;
  readonly onJumpToNode: (nodeKey: string) => void;
  readonly onSendDecisionsToProposalGate: (decisions: readonly MeetingDecisionItem[]) => void;
  readonly onNotify?: (messageKo: string) => void;
}) {
  const [walkIn15m, setWalkIn15m] = useState(false);
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [commitmentDraft, setCommitmentDraft] = useState("");
  const [committedNote, setCommittedNote] = useState("");
  const [copied, setCopied] = useState(false);

  const brief = useMemo(
    () =>
      buildLivingSpecThirtySecBrief({
        state,
        seasonTitleKo,
        walkIn15m,
        customCommitmentKo: committedNote,
        privacyMaskEnabled,
      }),
    [state, seasonTitleKo, walkIn15m, committedNote, privacyMaskEnabled],
  );

  const applyCommitment = () => {
    setCommittedNote(commitmentDraft.trim());
  };

  const copyBrief = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(brief.clipboardTextKo);
      }
    } catch {
      // Clipboard API unavailable in sandboxed context
    }
    setCopied(true);
    onNotify?.("30초 리빙 스펙 회의 브리프를 복사했어요.");
  };

  return (
    <div data-testid="living-spec-meeting-brief-panel" className="space-y-3 rounded-xl border border-line bg-panel p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <CalendarClock className="h-4 w-4 shrink-0 text-accent" aria-hidden />
          <span className="font-bold text-fg">30초 리빙 스펙 기획·검수 회의 브리프</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={walkIn15m}
            data-testid="living-spec-brief-walkin-toggle"
            onClick={() => setWalkIn15m((prev) => !prev)}
            className={cn(
              BTN_SM,
              walkIn15m ? "border-warn bg-warn/10 text-warn" : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden />
            <span>15분 직전 입실 긴급</span>
          </button>
          <button
            type="button"
            aria-pressed={privacyMaskEnabled}
            data-testid="living-spec-brief-privacy-toggle"
            onClick={() => setPrivacyMaskEnabled((prev) => !prev)}
            className={cn(
              BTN_SM,
              privacyMaskEnabled ? "border-accent bg-raised text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
            )}
          >
            <Shield className="h-3.5 w-3.5" aria-hidden />
            <span>비식별 마스킹</span>
          </button>
          <button
            type="button"
            data-testid="living-spec-brief-copy-btn"
            onClick={() => void copyBrief()}
            className={cn(BTN_SM, "border-accent bg-raised text-fg")}
          >
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            <span>30초 브리프 복사</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          aria-label="리빙 스펙 회의 약속 항목 입력"
          data-testid="living-spec-brief-commitment-input"
          value={commitmentDraft}
          placeholder="지난 회의에서 약속한 컷·설정 변경이나 오늘 꼭 확정할 안건을 한 줄로 적어주세요"
          onChange={(e) => setCommitmentDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") {
              e.preventDefault();
              applyCommitment();
            }
          }}
          className={`min-h-11 min-w-[220px] flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg ${FOCUS_RING}`}
        />
        <button
          type="button"
          data-testid="living-spec-brief-commitment-apply-btn"
          onClick={applyCommitment}
          className={cn(BTN_SM, "border-line bg-card text-fg-2 hover:bg-raised")}
        >
          약속 반영
        </button>
      </div>

      <div data-testid="living-spec-brief-glance" className="space-y-1 rounded-lg border border-accent/50 bg-card p-3">
        <p className="font-mono text-[11px] text-fg-3">{brief.headerLineKo}</p>
        <p className="font-semibold text-fg">Context &amp; Goal: {brief.glanceCard.contextAndGoal}</p>
        <p className="text-fg-2">Your Core Move: {brief.glanceCard.yourCoreMove}</p>
        <p className="text-warn">Top Risk: {brief.glanceCard.topRisk}</p>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div data-testid="living-spec-brief-must-do" className="rounded-lg border border-line bg-card p-2.5">
          <span className="font-mono text-[11px] font-semibold text-accent">[01 Must Do]</span>
          <ul className="mt-1 space-y-1 text-fg">
            {brief.mustDoItemsKo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {brief.actionableNodeKeys.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1 border-t border-line pt-2">
              {brief.actionableNodeKeys.map((nodeKey) => (
                <button
                  key={nodeKey}
                  type="button"
                  data-testid={`living-spec-brief-jump-${nodeKey}`}
                  onClick={() => onJumpToNode(nodeKey)}
                  className="inline-flex min-h-8 items-center gap-1 rounded border border-accent/50 bg-panel px-2 py-0.5 font-mono text-[11px] text-fg hover:bg-raised"
                >
                  <span>{nodeKey} 열기</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden />
                </button>
              ))}
            </div>
          )}
        </div>

        <div data-testid="living-spec-brief-must-know" className="rounded-lg border border-line bg-card p-2.5">
          <span className="font-mono text-[11px] font-semibold text-good">[02 Must Know]</span>
          <ul className="mt-1 space-y-1 text-fg-2">
            {brief.mustKnowItemsKo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div data-testid="living-spec-brief-watch-out" className="rounded-lg border border-line bg-card p-2.5">
          <span className="font-mono text-[11px] font-semibold text-warn">[03 Watch Out]</span>
          <ul className="mt-1 space-y-1 text-fg-2">
            {brief.watchOutItemsKo.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div data-testid="living-spec-brief-opening-move" className="rounded-lg border border-line bg-card p-2.5">
          <span className="font-mono text-[11px] font-semibold text-fg">[04 Opening Move]</span>
          <p className="mt-1 font-medium leading-5 text-fg">{brief.openingMoveKo}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
        <button
          type="button"
          data-testid="living-spec-brief-send-proposal-btn"
          onClick={() => onSendDecisionsToProposalGate(brief.confirmedDecisionItems)}
          className={cn(BTN_SM, "border-accent bg-raised text-fg")}
        >
          <Send className="h-3.5 w-3.5 text-accent" aria-hidden />
          <span>확정 안건을 AI 제안 Diff 게이트로 전송</span>
        </button>
        <button
          type="button"
          data-testid="living-spec-brief-send-fresh-ideas-btn"
          onClick={() => {
            publishPaceHandoffToFreshIdeas(brief.freshIdeasPaceSeed);
            onNotify?.("회의 브리프 핵심 쟁점을 Fresh Ideas 5렌즈 시드함으로 전송했어요.");
          }}
          className={cn(BTN_SM, "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg")}
        >
          <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden />
          <span>Fresh Ideas 시드함으로 보내기</span>
        </button>
      </div>
    </div>
  );
}
