import { BatteryCharging, ChevronDown, ChevronUp, ClipboardCheck, Copy, MessageSquare, Send } from "lucide-react";
import { useMemo, useState, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";

import type { EnergyBandwidthState } from "../fresh-ideas/fresh-ideas-skill-chaining-engine";
import { publishPaceHandoffToFreshIdeas } from "../fresh-ideas/fresh-ideas-spark-pace-bridge";
import {
  buildVirtualSpaceHandoffEnergyAndBrief,
  type VirtualSpaceTriagedAction,
} from "../fresh-ideas/studio-handoff-compare-energy-brief";
import type { SpaceCutReviewPin } from "./crdt/studio-virtual-space-yjs-doc";
import type { SpaceCutHandoffItem, SpaceCutHandoffRoomId } from "./studio-virtual-space-cut-handoff";

export interface StudioVirtualSpaceEnergyAndBriefCardProps {
  readonly cutHandoffs: readonly SpaceCutHandoffItem[];
  readonly reviewPins: readonly SpaceCutReviewPin[];
  readonly selfDisplayName: string;
  readonly lang: "ko" | "en";
  readonly nowMs: number;
  readonly canEdit: boolean;
  readonly onAcceptHandoff: (id: string) => void;
  readonly onAdvanceHandoff: (id: string) => void;
  readonly onToggleReviewPin: (id: string) => void;
  readonly onMoveToRoom?: ((roomId: SpaceCutHandoffRoomId) => void) | undefined;
  readonly onShareToChat?: ((message: string) => void) | undefined;
}

const ENERGY_BANDS: ReadonlyArray<{
  readonly id: EnergyBandwidthState;
  readonly labelKo: string;
  readonly labelEn: string;
}> = [
  { id: "sharp", labelKo: "몰입 여유", labelEn: "Sharp" },
  { id: "steady", labelKo: "안정 리듬", labelEn: "Steady" },
  { id: "fried", labelKo: "방전 직전", labelEn: "Fried" },
];

export function StudioVirtualSpaceEnergyAndBriefCard(
  props: StudioVirtualSpaceEnergyAndBriefCardProps,
) {
  const {
    cutHandoffs,
    reviewPins,
    selfDisplayName,
    lang,
    nowMs,
    canEdit,
    onAcceptHandoff,
    onAdvanceHandoff,
    onToggleReviewPin,
    onMoveToRoom,
    onShareToChat,
  } = props;
  const en = lang === "en";

  const [expanded, setExpanded] = useState(false);
  const [energyState, setEnergyState] = useState<EnergyBandwidthState>("steady");
  const [hardDeadlineToday, setHardDeadlineToday] = useState(false);
  const [walkIn15m, setWalkIn15m] = useState(false);
  const [privacyMaskEnabled, setPrivacyMaskEnabled] = useState(false);
  const [draftCommitment, setDraftCommitment] = useState("");
  const [appliedCommitment, setAppliedCommitment] = useState("");
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const report = useMemo(
    () =>
      buildVirtualSpaceHandoffEnergyAndBrief({
        cutHandoffs,
        reviewPins,
        selfDisplayName,
        lang,
        nowMs,
        energyState,
        hardDeadlineToday,
        walkIn15m,
        customCommitment: appliedCommitment,
        privacyMaskEnabled,
      }),
    [
      cutHandoffs,
      reviewPins,
      selfDisplayName,
      lang,
      nowMs,
      energyState,
      hardDeadlineToday,
      walkIn15m,
      appliedCommitment,
      privacyMaskEnabled,
    ],
  );

  const handleCommitmentKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      setAppliedCommitment(draftCommitment.trim());
    }
  };

  const executeDoNow = (action: VirtualSpaceTriagedAction): void => {
    if (action.kind === "accept-handoff" && canEdit) {
      onAcceptHandoff(action.targetId);
      setStatusFeedback(en ? "Accepted top handoff." : "최우선 인계 컷을 수락했습니다.");
      return;
    }
    if (action.kind === "advance-handoff" && canEdit) {
      onAdvanceHandoff(action.targetId);
      setStatusFeedback(en ? "Advanced top handoff stage." : "최우선 컷을 다음 공정으로 넘겼습니다.");
      return;
    }
    if (action.kind === "resolve-pin" && canEdit) {
      onToggleReviewPin(action.targetId);
      setStatusFeedback(en ? "Marked pin resolved." : "검수 핀 해결 상태를 전환했습니다.");
      return;
    }
    if (action.roomId && onMoveToRoom) {
      onMoveToRoom(action.roomId);
      setStatusFeedback(en ? "Moved to target workstation." : "해당 공정 작업실로 이동했습니다.");
    }
  };

  const handleCopyBrief = (): void => {
    void copyText(report.clipboardText)
      .then((ok) => {
        if (ok) {
          setStatusFeedback(en ? "Copied 30s sync brief." : "30초 인계 브리프를 복사했습니다.");
        }
      })
      .catch(() => undefined);
  };

  const handleShareBriefToChat = (): void => {
    if (!onShareToChat) return;
    onShareToChat(report.clipboardText);
    setStatusFeedback(en ? "Shared 30s brief to space chat." : "30초 브리프를 스페이스 채팅방에 공유했습니다.");
  };

  const handleSendToFreshIdeas = (): void => {
    publishPaceHandoffToFreshIdeas(report.freshIdeasPaceSeed);
    setStatusFeedback(
      en
        ? "Sent bottleneck & pin brief to Fresh Ideas seed inbox."
        : "병목·검수 브리프를 Fresh Ideas 시드함으로 보냈습니다.",
    );
  };

  return (
    <div
      data-testid="space-cut-energy-brief-card"
      className="rounded-lg border border-line bg-raised p-2.5 text-xs text-fg [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BatteryCharging className="h-4 w-4 text-accent" aria-hidden="true" />
          <span className="font-semibold">
            {en ? "Energy Triage & 30s Sync Brief" : "에너지 맞춤 배정 · 30초 인계 브리프"}
          </span>
          <span className="rounded-full bg-card px-2 py-0.5 text-[11px] text-fg-2 tabular-nums">
            {en
              ? `Active ${report.activeHandoffCount} · Pins ${report.openPinCount}`
              : `진행 ${report.activeHandoffCount} · 핀 ${report.openPinCount}`}
          </span>
        </div>
        <button
          type="button"
          data-testid="space-energy-brief-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:border-accent"
        >
          <span>{expanded ? (en ? "Hide Triage" : "브리프 접기") : (en ? "Open Triage & Brief" : "맞춤 배정·30초 브리프 열기")}</span>
          {expanded ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
        </button>
      </div>

      {expanded ? (
        <div className="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {ENERGY_BANDS.map((band) => {
              const active = energyState === band.id;
              return (
                <button
                  key={band.id}
                  type="button"
                  data-testid={`space-energy-band-${band.id}`}
                  aria-pressed={active}
                  onClick={() => setEnergyState(band.id)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                    active
                      ? "border-accent bg-accent text-accent-contrast"
                      : "border-line bg-card text-fg hover:border-accent"
                  }`}
                >
                  {en ? band.labelEn : band.labelKo}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="space-energy-deadline-toggle"
              aria-pressed={hardDeadlineToday}
              onClick={() => setHardDeadlineToday((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                hardDeadlineToday
                  ? "border-warn bg-warn text-accent-contrast"
                  : "border-line bg-card text-fg hover:border-accent"
              }`}
            >
              {en ? "Deadline Today (10m Starter)" : "오늘 마감 긴급 (10분 첫 단계)"}
            </button>
            <button
              type="button"
              data-testid="space-brief-walkin-toggle"
              aria-pressed={walkIn15m}
              onClick={() => setWalkIn15m((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                walkIn15m
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg hover:border-accent"
              }`}
            >
              {en ? "<15m Walk-In" : "15분 전 압축"}
            </button>
            <button
              type="button"
              data-testid="space-brief-privacy-toggle"
              aria-pressed={privacyMaskEnabled}
              onClick={() => setPrivacyMaskEnabled((v) => !v)}
              className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold ${
                privacyMaskEnabled
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg hover:border-accent"
              }`}
            >
              {en ? "Privacy Mask" : "민감정보 마스킹"}
            </button>
          </div>

          <p className="text-[11px] text-fg-2" data-testid="space-energy-coaching">
            {report.energyCoachingLine}
          </p>

          {report.doNowAction ? (
            <div
              data-testid="space-energy-donow-card"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent bg-card p-2.5"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-accent-contrast">
                    DO NOW · {report.doNowAction.estimatedMinutes}m
                  </span>
                  <span className="font-semibold text-fg">{report.doNowAction.title}</span>
                </div>
                <p className="text-[11px] text-fg-2">{report.doNowAction.microStarterStep}</p>
              </div>
              <button
                type="button"
                data-testid="space-energy-donow-run"
                disabled={!canEdit && report.doNowAction.kind !== "move-room"}
                onClick={() => executeDoNow(report.doNowAction!)}
                className="min-h-11 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover disabled:opacity-50"
              >
                {en ? "Run DO NOW" : "지금 바로 실행"}
              </button>
            </div>
          ) : null}

          <div className="rounded-lg border border-line bg-card p-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-fg">
              <span>{report.headerLine}</span>
              <span className="text-fg-2">{report.glanceCard.yourCoreMove}</span>
            </div>
            <div className="grid gap-1.5 text-[11px] sm:grid-cols-2">
              <div>
                <p className="font-semibold text-accent">[01 Must Do]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.mustDoItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-fg">[02 Must Know]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.mustKnowItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-warn">[03 Watch Out]</p>
                <ul className="list-disc pl-4 text-fg-2">
                  {report.watchOutItems.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-good">[04 Opening Move]</p>
                <p className="text-fg-2">{report.openingMove}</p>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                data-testid="space-brief-commitment-input"
                value={draftCommitment}
                onChange={(e) => setDraftCommitment(e.target.value)}
                onKeyDown={handleCommitmentKeyDown}
                placeholder={
                  en
                    ? "Add pre-sync commitment (Enter to apply)"
                    : "회의 전 약속·메모 추가 (Enter로 반영)"
                }
                aria-label={en ? "Pre-sync commitment note" : "사전 약속 메모"}
                className="min-h-11 min-w-[180px] flex-1 rounded-lg border border-line bg-raised px-2.5 text-xs text-fg"
              />
              <button
                type="button"
                data-testid="space-brief-commitment-apply"
                onClick={() => setAppliedCommitment(draftCommitment.trim())}
                className="min-h-11 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                {en ? "Apply Note" : "약속 반영"}
              </button>
              <button
                type="button"
                data-testid="space-brief-copy-btn"
                onClick={handleCopyBrief}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{en ? "Copy 30s Brief" : "30초 브리프 복사"}</span>
              </button>
              {onShareToChat ? (
                <button
                  type="button"
                  data-testid="space-brief-chat-btn"
                  onClick={handleShareBriefToChat}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{en ? "Share to Chat" : "채팅방 공유"}</span>
                </button>
              ) : null}
              <button
                type="button"
                data-testid="space-brief-seed-btn"
                onClick={handleSendToFreshIdeas}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{en ? "Send to Fresh Ideas" : "Fresh Ideas 시드 전송"}</span>
              </button>
            </div>
            {statusFeedback ? (
              <p role="status" className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-good">
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{statusFeedback}</span>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
