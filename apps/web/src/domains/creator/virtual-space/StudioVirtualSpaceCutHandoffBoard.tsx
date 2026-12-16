import { AlertCircle, ArrowRight, Check, ClipboardCheck, Clock, Copy, Flame, MapPin, MessageSquare, Pin, Search, Send, Compass, Trash2 } from "lucide-react";
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from "react";

import { copyText } from "@/shared/lib/copy-text";

import { StudioVirtualSpaceEnergyAndBriefCard } from "./StudioVirtualSpaceEnergyAndBriefCard";
import type { SpaceCutReviewPin } from "./crdt/studio-virtual-space-yjs-doc";
import {
  SPACE_CUT_BOTTLENECK_THRESHOLD,
  SPACE_CUT_HANDOFF_PRESETS,
  SPACE_CUT_HANDOFF_STAGES,
  SPACE_CUT_STALE_THRESHOLD_MS,
  countStaleSpaceCutHandoffs,
  filterSpaceCutHandoffsByQuery,
  formatSpaceCutElapsedBadge,
  findBottleneckCutStage,
  formatSpaceCutEpisodeBriefMarkdown,
  formatSpaceCutHandoffSummary,
  isSpaceCutAssignedToMember,
  nextSpaceCutHandoffStage,
  spaceCutHandoffRoomId,
  spaceCutHandoffStageLabel,
  summarizeSpaceCutStageCounts,
  type SpaceCutHandoffItem,
  type SpaceCutHandoffPreset,
  type SpaceCutHandoffRoomId,
  type SpaceCutHandoffStage,
  type SpaceCutHandoffStatus,
} from "./studio-virtual-space-cut-handoff";
import { navigateStudioSpaceTab } from "./studio-space-tab-navigation";

interface StudioVirtualSpaceCutHandoffBoardProps {
  readonly cutHandoffs: readonly SpaceCutHandoffItem[];
  readonly reviewPins: readonly SpaceCutReviewPin[];
  readonly canEdit: boolean;
  readonly selfDisplayName: string;
  readonly onCreateHandoff: (draft: {
    readonly episodeLabel: string;
    readonly cutLabel: string;
    readonly fromStage: SpaceCutHandoffStage;
    readonly toStage?: SpaceCutHandoffStage | undefined;
    readonly assigneeName?: string | undefined;
    readonly note?: string | undefined;
    readonly urgent?: boolean | undefined;
  }) => void;
  readonly onAcceptHandoff: (id: string) => void;
  readonly onAdvanceHandoff: (id: string) => void;
  readonly onRemoveHandoff: (id: string) => void;
  readonly onToggleReviewPin: (id: string) => void;
  readonly onAddReviewPin?: ((draft: { readonly cutId: string; readonly x: number; readonly y: number; readonly comment: string }) => void) | undefined;
  readonly nowMs?: number | undefined;
  readonly onClearCompleted?: (() => void) | undefined;
  readonly onMoveToRoom?: ((roomId: SpaceCutHandoffRoomId) => void) | undefined;
  readonly onShareToChat?: ((message: string) => void) | undefined;
}

type BoardFilterTab = "all" | "mine" | "active" | "urgent" | "pins";

function isEnglishDoc(): boolean {
  return typeof document !== "undefined" && Boolean(document.documentElement.lang?.toLowerCase().startsWith("en"));
}

function formatStatusBadgeText(status: SpaceCutHandoffStatus, en: boolean): string {
  if (status === "waiting") return en ? "Waiting" : "대기";
  if (status === "done") return en ? "Done" : "완료";
  return en ? "In Progress" : "진행 중";
}

export function StudioVirtualSpaceCutHandoffBoard(props: StudioVirtualSpaceCutHandoffBoardProps) {
  const {
    cutHandoffs,
    reviewPins,
    canEdit,
    selfDisplayName,
    onCreateHandoff,
    onAcceptHandoff,
    onAdvanceHandoff,
    onRemoveHandoff,
    onToggleReviewPin,
    onAddReviewPin,
    nowMs,
    onClearCompleted,
    onMoveToRoom,
    onShareToChat,
  } = props;
  const en = isEnglishDoc();
  const lang = en ? "en" : "ko";
  const [selectedStage, setSelectedStage] = useState<SpaceCutHandoffStage | null>(null);
  const filterTabsId = useId();
  const [activeTab, setActiveTab] = useState<BoardFilterTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [episodeLabel, setEpisodeLabel] = useState("EP.01");
  const [cutLabel, setCutLabel] = useState("");
  const [fromStage, setFromStage] = useState<SpaceCutHandoffStage>("storyboard");
  const [assigneeName, setAssigneeName] = useState("");
  const [note, setNote] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [briefCopied, setBriefCopied] = useState(false);
  const [pinCutId, setPinCutId] = useState("");
  const [pinComment, setPinComment] = useState("");
  const [mountedNow, setMountedNow] = useState(() => Date.now());
  useEffect(() => {
    if (nowMs !== undefined) return undefined;
    const timer = globalThis.setInterval(() => setMountedNow(Date.now()), 60_000);
    return () => globalThis.clearInterval(timer);
  }, [nowMs]);
  const resolvedNow = nowMs ?? mountedNow;

  const activeStages = SPACE_CUT_HANDOFF_STAGES.filter((stage) => stage !== "done");
  const stageCounts = summarizeSpaceCutStageCounts(cutHandoffs);
  const bottleneckStage = findBottleneckCutStage(stageCounts);
  const computedToStage = nextSpaceCutHandoffStage(fromStage);
  const openPinCount = reviewPins.filter((pin) => pin.status === "open").length;
  const doneCount = cutHandoffs.filter((item) => item.status === "done").length;
  const staleCount = countStaleSpaceCutHandoffs(cutHandoffs, resolvedNow);
  const myActiveCount = cutHandoffs.filter(
    (item) => item.status !== "done" && isSpaceCutAssignedToMember(item, selfDisplayName),
  ).length;
  const targetRoomStage = selectedStage ?? bottleneckStage ?? activeStages.reduce<SpaceCutHandoffStage>(
    (best, stage) => (stageCounts[stage] > stageCounts[best] ? stage : best),
    "storyboard",
  );

  const applyPreset = (preset: SpaceCutHandoffPreset): void => {
    if (!canEdit) return;
    setFromStage(preset.fromStage);
    setNote(en ? preset.noteEn : preset.noteKo);
  };

  const submitHandoff = (): void => {
    const trimmedCut = cutLabel.trim();
    if (!canEdit || !trimmedCut) return;
    onCreateHandoff({
      episodeLabel: episodeLabel.trim() || "EP.01",
      cutLabel: trimmedCut,
      fromStage,
      toStage: computedToStage,
      assigneeName: assigneeName.trim() || undefined,
      note: note.trim() || undefined,
      urgent,
    });
    setCutLabel("");
    setNote("");
    setUrgent(false);
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    submitHandoff();
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      submitHandoff();
    }
  };

  const handleCopyBrief = (): void => {
    const markdown = formatSpaceCutEpisodeBriefMarkdown(cutHandoffs, openPinCount, lang, resolvedNow);
    void copyText(markdown)
      .then((ok) => {
        if (ok) setBriefCopied(true);
      })
      .catch(() => undefined);
  };

  const handleShareOrCopy = (item: SpaceCutHandoffItem): void => {
    const summary = formatSpaceCutHandoffSummary(item);
    if (onShareToChat) {
      onShareToChat(summary);
      setCopiedId(item.id);
      void copyText(summary).catch(() => false);
      return;
    }
    void copyText(summary)
      .then((ok) => {
        if (ok) setCopiedId(item.id);
      })
      .catch(() => undefined);
  };

  const queryFiltered = filterSpaceCutHandoffsByQuery(cutHandoffs, searchQuery);
  const filteredHandoffs = queryFiltered.filter((item) => {
    if (selectedStage !== null && item.toStage !== selectedStage) return false;
    if (activeTab === "mine") return item.status !== "done" && isSpaceCutAssignedToMember(item, selfDisplayName);
    if (activeTab === "active") return item.status !== "done";
    if (activeTab === "urgent") return item.urgent;
    return true;
  });
  const sortedPins = [...reviewPins].sort((a, b) =>
    a.status !== b.status ? (a.status === "open" ? -1 : 1) : b.createdAt - a.createdAt,
  );

  return (
    <section
      aria-label={en ? "Cut Handoff and Review Pin Board" : "컷 인계 및 검수 핀 보드"}
      data-testid="space-cut-handoff-board"
      className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-3 text-fg shadow-sm [word-break:keep-all]"
    >
      {bottleneckStage ? (
        <div
          role="status"
          data-testid="space-cut-bottleneck-alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn bg-raised px-3 py-2 text-xs font-medium text-fg"
        >
          <span className="inline-flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-warn" aria-hidden="true" />
            <span>
              {en
                ? `Bottleneck alert: ${spaceCutHandoffStageLabel(bottleneckStage, "en")} (${stageCounts[bottleneckStage]} cuts waiting)`
                : `공정 병목 주의: ${spaceCutHandoffStageLabel(bottleneckStage, "ko")} 대기 ${stageCounts[bottleneckStage]}건`}
            </span>
          </span>
          {onMoveToRoom ? (
            <button
              type="button"
              onClick={() => onMoveToRoom(spaceCutHandoffRoomId(bottleneckStage))}
              aria-label={en ? "Jump to bottleneck room" : "병목 작업실 바로 이동"}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-2.5 text-xs font-semibold text-accent-contrast hover:bg-accent-hover"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{en ? "Go Support" : "지원 이동"}</span>
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-raised p-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={en ? "Stage bottleneck status" : "공정 병목 현황"}>
          {activeStages.map((stage) => {
            const count = stageCounts[stage];
            const selected = selectedStage === stage;
            const isHot = count >= SPACE_CUT_BOTTLENECK_THRESHOLD;
            const label = spaceCutHandoffStageLabel(stage, lang);
            return (
              <button
                key={stage}
                type="button"
                onClick={() => setSelectedStage((prev) => (prev === stage ? null : stage))}
                aria-pressed={selected}
                aria-label={`${label} ${count}`}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors [word-break:keep-all] ${selected ? "border-accent bg-accent text-accent-contrast" : isHot ? "border-warn bg-card text-fg" : "border-line bg-card text-fg-2 hover:text-fg"}`}
              >
                <span>{label}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${selected ? "bg-accent-hover text-accent-contrast" : "bg-raised text-fg"}`}>{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {staleCount > 0 ? (
            <span
              data-testid="space-cut-stale-summary"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-warn bg-card px-2.5 text-xs font-semibold text-warn tabular-nums"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{en ? `2h+ idle ${staleCount}` : `2시간+ 체류 ${staleCount}건`}</span>
            </span>
          ) : null}
          <button
            type="button"
            data-testid="space-cut-copy-brief-btn"
            onClick={handleCopyBrief}
            aria-label={en ? "Copy episode handoff brief" : "전체 공정 브리핑 복사"}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised [word-break:keep-all]"
          >
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span aria-live="polite">{briefCopied ? (en ? "Brief Copied" : "브리핑 복사됨") : (en ? "Copy Brief" : "브리핑 복사")}</span>
          </button>
          <button
            type="button"
            disabled={!onMoveToRoom}
            onClick={() => onMoveToRoom?.(spaceCutHandoffRoomId(targetRoomStage))}
            aria-label={en ? "Move to studio room" : "작업실 이동"}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-50 [word-break:keep-all]"
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{en ? "Move to Room" : "작업실 이동"}</span>
          </button>
        </div>
      </div>

      <StudioVirtualSpaceEnergyAndBriefCard
        cutHandoffs={cutHandoffs}
        reviewPins={reviewPins}
        selfDisplayName={selfDisplayName}
        lang={lang}
        nowMs={resolvedNow}
        canEdit={canEdit}
        onAcceptHandoff={onAcceptHandoff}
        onAdvanceHandoff={onAdvanceHandoff}
        onToggleReviewPin={onToggleReviewPin}
        onMoveToRoom={onMoveToRoom}
        onShareToChat={onShareToChat}
      />

      <form onSubmit={handleFormSubmit} aria-label={en ? "Quick cut handoff form" : "빠른 컷 인계 등록 폼"} className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-raised p-2.5 sm:grid-cols-6">
        <div className="flex flex-wrap items-center gap-1.5 sm:col-span-6" role="group" aria-label={en ? "Quick handoff presets" : "빠른 인계 프리셋"}>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg-2">
            <Compass className="h-3 w-3" aria-hidden="true" />
            <span>{en ? "Presets" : "원클릭 문구"}</span>
          </span>
          {SPACE_CUT_HANDOFF_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={!canEdit}
              data-testid={`handoff-preset-${preset.id}`}
              onClick={() => applyPreset(preset)}
              aria-label={en ? preset.labelEn : preset.labelKo}
              className="min-h-11 rounded-full border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:border-accent hover:text-fg disabled:opacity-50"
            >
              {en ? preset.labelEn : preset.labelKo}
            </button>
          ))}
        </div>

        <input type="text" value={episodeLabel} disabled={!canEdit} onChange={(e) => setEpisodeLabel(e.target.value)} onKeyDown={handleInputKeyDown} placeholder="EP.01" aria-label={en ? "Episode label" : "회차 입력"} className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg" />
        <input type="text" value={cutLabel} disabled={!canEdit} onChange={(e) => setCutLabel(e.target.value)} onKeyDown={handleInputKeyDown} placeholder="#18컷" aria-label={en ? "Cut number" : "컷 번호 입력"} className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg" />
        <div className="flex items-center gap-1.5 sm:col-span-2">
          <select value={fromStage} disabled={!canEdit} onChange={(e) => setFromStage(e.target.value as SpaceCutHandoffStage)} aria-label={en ? "Current stage" : "현재 공정 선택"} className="min-h-11 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg">
            {activeStages.map((stage) => (
              <option key={stage} value={stage}>{spaceCutHandoffStageLabel(stage, lang)}</option>
            ))}
          </select>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{en ? `Next: ${spaceCutHandoffStageLabel(computedToStage, "en")}` : `다음: ${spaceCutHandoffStageLabel(computedToStage, "ko")}`}</span>
          </span>
        </div>
        <input type="text" value={assigneeName} disabled={!canEdit} onChange={(e) => setAssigneeName(e.target.value)} onKeyDown={handleInputKeyDown} placeholder={en ? "Assignee (optional)" : "담당자 (선택)"} aria-label={en ? "Assignee name" : "담당자 입력"} className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg sm:col-span-2" />
        <input type="text" value={note} disabled={!canEdit} onChange={(e) => setNote(e.target.value)} onKeyDown={handleInputKeyDown} placeholder={en ? `Handoff note from ${selfDisplayName}` : `${selfDisplayName} 인계 한 줄 메모`} aria-label={en ? "Handoff note" : "한 줄 인계 메모"} className="min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg sm:col-span-4" />
        <div className="flex items-center gap-1.5 sm:col-span-2">
          <button type="button" disabled={!canEdit} onClick={() => setUrgent((prev) => !prev)} aria-pressed={urgent} aria-label={en ? "Toggle urgent handoff" : "긴급 여부 토글"} className={`inline-flex min-h-11 items-center gap-1 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] ${urgent ? "border-bad bg-bad text-accent-contrast" : "border-line bg-card text-fg-2"}`}>
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{en ? "Urgent" : "긴급"}</span>
          </button>
          <button type="submit" disabled={!canEdit || !cutLabel.trim()} aria-label={en ? "Register cut handoff" : "컷 인계 등록"} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover disabled:opacity-50 [word-break:keep-all]">
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{en ? "Register Handoff" : "컷 인계 등록"}</span>
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div role="tablist" aria-label={en ? "Handoff status filter tabs" : "상태 필터 탭"} className="flex flex-wrap gap-1.5">
          {([
            ["all", en ? "All" : "전체"],
            ["mine", en ? `My Cuts (${myActiveCount})` : `내 작업 (${myActiveCount})`],
            ["active", en ? "Active" : "대기·진행"],
            ["urgent", en ? "Urgent" : "긴급"],
            ["pins", en ? `Review Pins (${openPinCount})` : `검수 핀 (${openPinCount})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              id={`${filterTabsId}-${key}`}
              type="button"
              role="tab"
              aria-controls={`${filterTabsId}-panel`}
              aria-selected={activeTab === key}
              tabIndex={activeTab === key ? 0 : -1}
              onKeyDown={navigateStudioSpaceTab}
              onClick={() => setActiveTab(key)}
              className={`min-h-11 rounded-lg px-3 text-xs font-semibold transition-colors tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${activeTab === key ? "bg-accent text-accent-contrast" : "bg-raised text-fg-2 hover:text-fg"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5">
          <label className="relative flex min-w-36 flex-1 items-center sm:max-w-52">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-fg-3" aria-hidden="true" />
            <input
              type="search"
              data-testid="space-cut-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape" && searchQuery) {
                  e.preventDefault();
                  e.stopPropagation();
                  setSearchQuery("");
                }
              }}
              placeholder={en ? "Filter cuts or notes…" : "컷·담당자·메모 검색"}
              aria-label={en ? "Filter cut handoffs" : "컷 인계 검색"}
              className="min-h-11 w-full rounded-lg border border-line bg-card pl-8 pr-2.5 text-xs text-fg"
            />
          </label>
          {doneCount > 0 && onClearCompleted ? (
            <button
              type="button"
              disabled={!canEdit}
              data-testid="space-cut-clear-done-btn"
              onClick={onClearCompleted}
              aria-label={en ? `Clear ${doneCount} completed cuts` : `완료 ${doneCount}건 일괄 정리`}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-2.5 text-xs font-semibold text-fg-2 hover:text-fg disabled:opacity-50 [word-break:keep-all]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{en ? `Clear Done (${doneCount})` : `완료 정리 (${doneCount})`}</span>
            </button>
          ) : null}
        </div>
      </div>

      <div id={`${filterTabsId}-panel`} role="tabpanel" aria-labelledby={`${filterTabsId}-${activeTab}`} tabIndex={0} className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
      {activeTab === "pins" ? (
        <div className="flex flex-col gap-2.5">
          {onAddReviewPin ? (
            <form
              data-testid="space-review-pin-form"
              onSubmit={(event) => {
                event.preventDefault();
                const cut = pinCutId.trim();
                const commentText = pinComment.trim();
                if (!canEdit || !cut || !commentText) return;
                onAddReviewPin({ cutId: cut, x: 0.5, y: 0.5, comment: commentText });
                setPinCutId("");
                setPinComment("");
              }}
              className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-raised p-2"
            >
              <input
                type="text"
                disabled={!canEdit}
                value={pinCutId}
                onChange={(e) => setPinCutId(e.target.value)}
                onKeyDown={(e) => { if (e.nativeEvent.isComposing) e.stopPropagation(); }}
                placeholder={en ? "Cut ID (#18)" : "컷 ID (#18컷)"}
                aria-label={en ? "Review pin cut ID" : "검수 핀 컷 번호"}
                className="min-h-11 w-28 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              />
              <input
                type="text"
                disabled={!canEdit}
                value={pinComment}
                onChange={(e) => setPinComment(e.target.value)}
                onKeyDown={(e) => { if (e.nativeEvent.isComposing) e.stopPropagation(); }}
                placeholder={en ? "Feedback note on cut…" : "수정이 필요한 검수 코멘트 입력"}
                aria-label={en ? "Review pin comment" : "검수 핀 코멘트"}
                className="min-h-11 min-w-44 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg"
              />
              <button
                type="submit"
                disabled={!canEdit || !pinCutId.trim() || !pinComment.trim()}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover disabled:opacity-50"
              >
                <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{en ? "Add Pin" : "검수 핀 등록"}</span>
              </button>
            </form>
          ) : null}
          {sortedPins.length === 0 ? (
            <p className="py-6 text-center text-xs text-fg-3 [word-break:keep-all]">{en ? "No review pins have been placed on cuts yet." : "등록된 컷 검수 핀이 아직 없습니다."}</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label={en ? "Review pin list" : "검수 핀 목록"}>
              {sortedPins.map((pin) => (
                <li key={pin.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card p-2.5 text-xs">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-2 font-semibold">
                      <span className={`rounded px-1.5 py-0.5 text-xs ${pin.status === "open" ? "bg-raised text-warn" : "bg-raised text-good"}`}>{pin.status === "open" ? (en ? "Open" : "미해결") : (en ? "Resolved" : "해결됨")}</span>
                      <span>{pin.cutId}</span>
                      <span className="text-fg-3 tabular-nums">({Math.round(pin.x * 100)}%, {Math.round(pin.y * 100)}%) · {pin.authorName}</span>
                    </div>
                    <p className="text-fg-2">{pin.comment}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pin.status === "open" ? (
                      <button
                        type="button"
                        disabled={!canEdit}
                        data-testid={`review-pin-to-handoff-${pin.id}`}
                        onClick={() => {
                          onCreateHandoff({
                            episodeLabel: episodeLabel.trim() || "EP.01",
                            cutLabel: pin.cutId,
                            fromStage: "review",
                            toStage: "line",
                            note: pin.comment,
                            urgent: true,
                          });
                          setActiveTab("all");
                        }}
                        aria-label={en ? `Create handoff from ${pin.cutId}` : `${pin.cutId} 인계 생성`}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-2.5 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
                      >
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{en ? "To Handoff" : "인계 생성"}</span>
                      </button>
                    ) : null}
                    <button type="button" disabled={!canEdit} onClick={() => onToggleReviewPin(pin.id)} aria-label={pin.status === "open" ? (en ? `Mark pin ${pin.cutId} resolved` : `${pin.cutId} 해결 완료`) : (en ? `Reopen pin ${pin.cutId}` : `${pin.cutId} 다시 열기`)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent disabled:opacity-50 [word-break:keep-all]">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{pin.status === "open" ? (en ? "Mark Resolved" : "해결 완료") : (en ? "Reopen" : "다시 열기")}</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : filteredHandoffs.length === 0 ? (
        <p className="py-6 text-center text-xs text-fg-3 [word-break:keep-all]">{en ? "No cut handoffs match the selected filter. Register a cut above to pass the baton." : "현재 조건에 해당하는 컷 인계 내역이 없습니다. 위 입력창에서 완료한 컷을 등록해 다음 공정으로 바통을 넘겨 보세요."}</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={en ? "Cut handoff list" : "컷 인계 목록"}>
          {filteredHandoffs.map((item) => {
            const statusText = formatStatusBadgeText(item.status, en);
            const shared = copiedId === item.id;
            return (
              <li key={item.id} className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                    {item.urgent ? <span className="rounded bg-bad-soft px-1.5 py-0.5 text-xs font-bold text-bad">{en ? "URGENT" : "긴급"}</span> : null}
                    <span>{item.episodeLabel} · {item.cutLabel}</span>
                    <span className="text-accent">{spaceCutHandoffStageLabel(item.fromStage, lang)} → {spaceCutHandoffStageLabel(item.toStage, lang)}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.status !== "done" ? (
                      <span
                        data-testid={`cut-elapsed-${item.id}`}
                        className={`rounded-full bg-raised px-2 py-0.5 text-xs tabular-nums ${resolvedNow - item.updatedAt >= SPACE_CUT_STALE_THRESHOLD_MS ? "font-semibold text-warn" : "text-fg-3"}`}
                      >
                        {formatSpaceCutElapsedBadge(item.updatedAt, resolvedNow, lang)}
                      </span>
                    ) : null}
                    <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2">{statusText}</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-fg-3">
                  <span>{en ? "Author" : "작성자"}: {item.authorName}</span>
                  <span>{en ? "Assignee" : "담당자"}: {item.assigneeName.trim() ? item.assigneeName : (en ? "Unassigned" : "미지정")}</span>
                </div>
                {item.note.trim() ? <p className="text-fg-2">{item.note}</p> : null}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {item.status === "waiting" ? (
                    <button type="button" disabled={!canEdit} onClick={() => onAcceptHandoff(item.id)} aria-label={en ? `Accept ${item.cutLabel}` : `${item.cutLabel} 수락`} className="min-h-11 rounded-lg bg-good px-3 text-xs font-semibold text-accent-contrast disabled:opacity-50 [word-break:keep-all]">{en ? "Accept" : "수락"}</button>
                  ) : null}
                  {item.status !== "done" ? (
                    <button type="button" disabled={!canEdit} onClick={() => onAdvanceHandoff(item.id)} aria-label={en ? `Advance ${item.cutLabel} to next stage` : `${item.cutLabel} 다음 공정 넘기기`} className="min-h-11 rounded-lg bg-accent px-3 text-xs font-semibold text-accent-contrast hover:bg-accent-hover disabled:opacity-50 [word-break:keep-all]">{en ? "Next Stage" : "다음 공정 넘기기"}</button>
                  ) : null}
                  {onMoveToRoom ? (
                    <button type="button" onClick={() => onMoveToRoom(spaceCutHandoffRoomId(item.toStage))} aria-label={en ? `Move to room for ${item.cutLabel}` : `${item.cutLabel} 방 이동`} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent [word-break:keep-all]">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{en ? "Room" : "방 이동"}</span>
                    </button>
                  ) : null}
                  <button type="button" onClick={() => handleShareOrCopy(item)} aria-label={onShareToChat ? (en ? `Share ${item.cutLabel} to chat` : `${item.cutLabel} 채팅 호출`) : (en ? `Copy ${item.cutLabel} summary` : `${item.cutLabel} 요약 복사`)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-raised px-3 text-xs font-semibold text-fg hover:border-accent [word-break:keep-all]">
                    {onShareToChat ? <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span aria-live="polite">{shared ? (en ? "Shared" : "전달됨") : onShareToChat ? (en ? "Ping Chat" : "채팅 호출") : (en ? "Copy" : "요약 복사")}</span>
                  </button>
                  <button type="button" disabled={!canEdit} onClick={() => onRemoveHandoff(item.id)} aria-label={en ? `Delete ${item.cutLabel} handoff` : `${item.cutLabel} 삭제`} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs text-bad hover:border-bad disabled:opacity-50 [word-break:keep-all]">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{en ? "Delete" : "삭제"}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </section>
  );
}
