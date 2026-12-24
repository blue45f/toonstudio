import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Link2,
  Link2Off,
  Pin,
  Pipette,
  RotateCcw,
  ScanSearch,
  SlidersHorizontal,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  addStudioCommentReply,
  addStudioCommentThread,
  assignStudioCommentThread,
  createStudioCommentMessageId,
  reopenStudioCommentThread,
  resolveStudioCommentThread,
  type StudioCommentActor,
  type StudioCommentsDocument,
} from "../review/comments";
import {
  COMPARE_PRESET_IDS,
  COMPARE_PRESET_LABELS,
  clampCompareScale,
  commentsDocumentToComparePins,
  comparePanesAligned,
  comparePinsForPoolItem,
  comparePointFromPaneLocal,
  compareSourceKey,
  resizeComparePanes,
  resolvePaneTransform,
  setCompareDiffOn,
  setCompareFlipBoth,
  setCompareFlipVertical,
  setCompareMode,
  setCompareOverlayOpacity,
  setComparePaneSource,
  setCompareSyncView,
  stepComparePinSelection,
  swapCompareLeadPanes,
  type ComparePin,
  type ComparePoolItem,
  type ComparePresetId,
  type CompareReviewMode,
  type CompareSession,
} from "./compare-review-model";
import {
  ComparePaneStage,
  LayeredCompareStage,
  OffsetEditor,
  type CompareDraftPin as DraftPin, type CompareStagePointEvent,
} from "./CompareReviewStageViews";
import { MANUSCRIPT_PIN_URGENT_PREFIX, type ManuscriptPinAssigneeOption } from "./manuscript-pin-feedback-model";
import { resolveMentionActors, useMentionAutocomplete } from "./manuscript-pin-mention-autocomplete";
import { processComparePlaceholderArt } from "./process-compare-model";
import { ProcessCompareNoDataArt } from "./process-compare-empty-art";
import { useCompareReviewDiffRegions } from "./use-compare-review-diff";
import { useCompareReviewEyedropper } from "./use-compare-review-eyedropper";
import { useCompareReviewViewport } from "./use-compare-review-viewport";
import { useProcessCompareBlink } from "./use-process-compare-blink";
import { useProcessCompareSliderDrag } from "./use-process-compare-slider-drag";
import { useVoiceCompareController } from "./use-voice-compare-controller";
import type { VoiceCompareController } from "./voice-compare-view";
import "./compare-review.css";

const MODE_ICONS: Record<CompareReviewMode, typeof Columns2> = {
  panes: Columns2,
  slider: SlidersHorizontal,
  blink: Zap,
  overlay: Layers,
};

const MODE_COPY: Record<CompareReviewMode, { ko: string; en: string }> = {
  panes: { ko: "나란히", en: "Side by side" },
  slider: { ko: "슬라이더", en: "Slider" },
  blink: { ko: "깜빡", en: "Blink" },
  overlay: { ko: "오버레이", en: "Overlay" },
};

export interface CompareReviewViewerProps {
  readonly session: CompareSession;
  readonly onSessionChange: (next: CompareSession) => void;
  readonly comments: StudioCommentsDocument;
  readonly onCommentsChange: (next: StudioCommentsDocument) => void;
  readonly currentActor: StudioCommentActor;
  readonly assigneeOptions?: readonly ManuscriptPinAssigneeOption[];
  /** false면 핀 작성·해결 등 편집 동작을 숨긴다(외부 검수 읽기 전용 등). */
  readonly canEdit?: boolean;
  /** 핀 모드는 소스 풀 띠와 공유한다. */
  readonly pinMode: boolean;
  readonly onPinModeChange: (next: boolean) => void;
  /** 스포이드로 찍은 색을 팔레트에 등록할 때 호출된다. 없으면 색 정보만 보여 준다. */
  readonly onPickColor?: (hex: string) => void;
  /** 프리셋은 소스 해석이 필요해 룸이 소유하고, 뷰어는 버튼만 올린다. */
  readonly onApplyPreset?: (preset: ComparePresetId) => void;
  readonly presetStatus?: string | null;
  readonly onVoiceCompareControllerChange?: (controller: VoiceCompareController | null) => void;
}

/**
 * 비교 검수 뷰어: 소스 풀의 이미지를 나란히/슬라이더/깜빡/오버레이로 비교하고,
 * 배율·이동을 동기화하며, 어느 이미지 위에든 검수 핀을 꽂는다.
 * 상태 계산은 compare-review-model, 댓글 연산은 studio-comments가 소유한다.
 */
export function CompareReviewViewer({
  session,
  onSessionChange,
  comments,
  onCommentsChange,
  currentActor,
  assigneeOptions = [],
  canEdit = true,
  pinMode,
  onPinModeChange,
  onPickColor,
  onApplyPreset,
  presetStatus,
  onVoiceCompareControllerChange,
}: CompareReviewViewerProps) {
  const bt = useBilingual("CompareReview");
  const viewport = useCompareReviewViewport();
  const eyedropper = useCompareReviewEyedropper();
  const slider = useProcessCompareSliderDrag();
  const [blinkMs, setBlinkMs] = useState(800);
  const [blinkOn, setBlinkOn] = useState(true);
  const blink = useProcessCompareBlink(
    session.mode === "blink",
    blinkOn,
    blinkMs,
  );
  const { phase: blinkPhase, togglePhase: toggleBlinkPhase } = blink;

  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [picked, setPicked] = useState<{ readonly hex: string; readonly r: number; readonly g: number; readonly b: number; readonly h: number; readonly s: number; readonly v: number; readonly fromLabel: string } | null>(null);
  const [colorError, setColorError] = useState<string | null>(null);
  const [focusedPane, setFocusedPane] = useState(0);
  const [draftPin, setDraftPin] = useState<DraftPin | null>(null);
  const [composerBody, setComposerBody] = useState("");
  const [composerUrgent, setComposerUrgent] = useState(false);
  const [composerAssigneeId, setComposerAssigneeId] = useState("");
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [holdOriginal, setHoldOriginal] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [naturalSizes, setNaturalSizes] = useState<Readonly<Record<string, { w: number; h: number }>>>({});
  const composerMention = useMentionAutocomplete({
    value: composerBody,
    onChange: setComposerBody,
    candidates: assigneeOptions,
  });
  const replyMention = useMentionAutocomplete({
    value: replyBody,
    onChange: setReplyBody,
    candidates: assigneeOptions,
  });

  const imgRefs = useRef<(HTMLImageElement | null)[]>([]);
  const paneStageRefs = useRef<(HTMLDivElement | null)[]>([]);
  // 차이 계산 훅은 안정적인 ref 객체를 요구한다(렌더마다 새 객체면 효과가 재실행된다).
  const imgARef = useRef<HTMLImageElement | null>(null);
  const imgBRef = useRef<HTMLImageElement | null>(null);
  const registerPaneImg = useCallback((index: number, el: HTMLImageElement | null) => {
    imgRefs.current[index] = el;
    if (index === 0) imgARef.current = el;
    if (index === 1) imgBRef.current = el;
  }, [imgARef, imgBRef]);

  const poolByKey = useMemo(
    () => new Map(session.pool.map((item) => [compareSourceKey(item.source), item])),
    [session.pool],
  );
  const paneItems = useMemo(
    () => session.panes.map((source) => poolByKey.get(compareSourceKey(source)) ?? null),
    [session.panes, poolByKey],
  );
  const pins = useMemo(() => commentsDocumentToComparePins(comments, session.pool), [comments, session.pool]);
  const openPinCount = useMemo(() => pins.filter((pin) => pin.status !== "resolved").length, [pins]);
  const urgentPinCount = useMemo(() => pins.filter((pin) => pin.status === "urgent").length, [pins]);
  const selectedPin = useMemo(() => pins.find((pin) => pin.id === selectedPinId) ?? null, [pins, selectedPinId]);
  const focusedItem = paneItems[Math.min(focusedPane, Math.max(0, paneItems.length - 1))] ?? null;
  const focusedPins = useMemo(
    () => (focusedItem ? comparePinsForPoolItem(pins, focusedItem.id) : []),
    [pins, focusedItem],
  );

  const compareA = paneItems[0] ?? null;
  const compareB = paneItems[1] ?? null;
  const artOf = useCallback(
    (item: ComparePoolItem | null) => (item ? (item.imageUrl ?? processComparePlaceholderArt("image", item.label, 0)) : null),
    [],
  );
  const artA = artOf(compareA);
  const artB = artOf(compareB);
  const aligned = comparePanesAligned(session);
  const diffRegions = useCompareReviewDiffRegions(
    session.diffOn,
    artA,
    artB,
    imgARef,
    imgBRef,
  );

  const announce = useCallback((message: string) => setLiveMessage(message), []);
  const voiceReplayError = useVoiceCompareController({ session, onSessionChange, viewport, slider, blink, blinkMs, blinkOn,
    setBlinkMs, setBlinkOn, focusedPane, setFocusedPane, selectedPinId, setSelectedPinId, comments, announce,
    onControllerChange: onVoiceCompareControllerChange });

  // 핀 작성 폼은 사용자가 이미지를 눌러 연 직후이므로 내용 입력란으로 포커스를 옮긴다.
  // autoFocus 속성 대신 폼이 열린 시점에만 명시적으로 옮긴다(열려 있는 동안 핀 위치만 바뀔 때는 건드리지 않는다).
  const composerOpen = draftPin !== null;
  useEffect(() => {
    if (composerOpen) composerMention.textareaRef.current?.focus();
  }, [composerOpen, composerMention.textareaRef]);

  useEffect(() => {
    if (session.mode === "panes" && holdOriginal) setHoldOriginal(false);
  }, [session.mode, holdOriginal]);

  const handleModeChange = useCallback((next: CompareReviewMode) => {
    onSessionChange(setCompareMode(session, next));
    announce(bt(MODE_COPY[next].ko, MODE_COPY[next].en));
  }, [session, onSessionChange, announce, bt]);

  const handleSwapPanes = useCallback(() => {
    onSessionChange(swapCompareLeadPanes(session));
    announce(bt("1·2번 비교 소스를 맞바꿨어요.", "Swapped panes 1 and 2."));
  }, [session, onSessionChange, announce, bt]);

  const handleStepPin = useCallback((direction: -1 | 1) => {
    const nextPin = stepComparePinSelection(focusedPins, selectedPinId, direction);
    if (nextPin) setSelectedPinId(nextPin.id);
  }, [focusedPins, selectedPinId]);

  useEffect(() => {
    const rootEl = rootRef.current;
    if (!rootEl) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }
      const modeByKey: Partial<Record<string, CompareReviewMode>> = {
        "1": "panes",
        "2": "slider",
        "3": "blink",
        "4": "overlay",
      };
      const mappedMode = modeByKey[event.key];
      if (mappedMode) {
        event.preventDefault();
        handleModeChange(mappedMode);
        return;
      }
      if (event.key === "x" || event.key === "X") {
        event.preventDefault();
        handleSwapPanes();
      } else if (event.key === "d" || event.key === "D") {
        event.preventDefault();
        onSessionChange(setCompareDiffOn(session, !session.diffOn));
      } else if (event.key === "l" || event.key === "L") {
        event.preventDefault();
        onSessionChange(setCompareSyncView(session, !session.syncView));
      } else if (event.key === "[" && focusedPins.length > 0) {
        event.preventDefault();
        handleStepPin(-1);
      } else if (event.key === "]" && focusedPins.length > 0) {
        event.preventDefault();
        handleStepPin(1);
      } else if ((event.key === "o" || event.key === "O") && session.mode !== "panes") {
        event.preventDefault();
        if (!holdOriginal) setHoldOriginal(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if ((event.key === "o" || event.key === "O") && holdOriginal) {
        setHoldOriginal(false);
      }
    };
    const onFocusOut = (event: FocusEvent) => {
      if (holdOriginal && !rootEl.contains(event.relatedTarget as Node | null)) {
        setHoldOriginal(false);
      }
    };
    rootEl.addEventListener("keydown", onKeyDown);
    rootEl.addEventListener("keyup", onKeyUp);
    rootEl.addEventListener("focusout", onFocusOut);
    return () => {
      rootEl.removeEventListener("keydown", onKeyDown);
      rootEl.removeEventListener("keyup", onKeyUp);
      rootEl.removeEventListener("focusout", onFocusOut);
    };
  }, [handleModeChange, handleSwapPanes, onSessionChange, session, focusedPins.length, handleStepPin, holdOriginal]);

  const noteNaturalSize = useCallback((src: string, img: HTMLImageElement) => {
    if (!img.naturalWidth) return;
    setNaturalSizes((prev) => (prev[src] ? prev : { ...prev, [src]: { w: img.naturalWidth, h: img.naturalHeight } }));
  }, []);

  /** 스테이지 안 콘텐츠 박스 클릭 → 이미지 정규화 좌표. pin/스포이드 공용. */
  const pointFromEvent = useCallback(
    (event: CompareStagePointEvent) => {
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const local = {
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height,
      };
      return comparePointFromPaneLocal(local, session.flipBoth, session.flipVertical);
    },
    [session.flipBoth, session.flipVertical],
  );

  const pairedIdFor = useCallback(
    (poolItemId: string): string | undefined => {
      const other = paneItems.find((item) => item && item.id !== poolItemId);
      return other?.id;
    },
    [paneItems],
  );

  const handleImageClick = useCallback(
    (item: ComparePoolItem, imgEl: HTMLImageElement | null) => (event: CompareStagePointEvent) => {
      if (pinMode && canEdit) {
        const point = pointFromEvent(event);
        if (!point) return;
        setDraftPin({ poolItemId: item.id, pairedPoolItemId: pairedIdFor(item.id), x: point.x, y: point.y });
        setComposerBody("");
        setComposerUrgent(false);
        setComposerAssigneeId("");
        setSelectedPinId(null);
        return;
      }
      if (eyedropperActive) {
        const point = pointFromEvent(event);
        if (!point || !imgEl) return;
        const color = eyedropper.sample(imgEl, point);
        if (color) {
          setPicked({ ...color, fromLabel: item.label });
          setColorError(null);
        } else {
          setPicked(null);
          setColorError(bt(
            "이 이미지는 색을 찍을 수 없어요. (외부 이미지 보안 제한)",
            "This image can't be sampled (external image security limit).",
          ));
        }
      }
    },
    [pinMode, canEdit, eyedropperActive, eyedropper, pointFromEvent, pairedIdFor, bt],
  );

  const submitDraftPin = useCallback(() => {
    if (!draftPin || !composerBody.trim()) return;
    const threadId = createStudioCommentMessageId("comment");
    const mentions = resolveMentionActors(composerBody, assigneeOptions);
    let next = addStudioCommentThread(
      comments,
      {
        id: threadId,
        anchor: {
          type: "compare-image",
          poolItemId: draftPin.poolItemId,
          x: draftPin.x,
          y: draftPin.y,
          ...(draftPin.pairedPoolItemId ? { pairedPoolItemId: draftPin.pairedPoolItemId } : {}),
        },
        author: currentActor,
        body: composerUrgent ? `${MANUSCRIPT_PIN_URGENT_PREFIX}${composerBody.trim()}` : composerBody.trim(),
        mentions,
      },
      new Date(),
    );
    if (composerAssigneeId) {
      const option = assigneeOptions.find((candidate) => candidate.id === composerAssigneeId);
      if (option) {
        next = assignStudioCommentThread(next, threadId, { id: option.id, displayName: option.displayName }, new Date());
      }
    }
    onCommentsChange(next);
    setDraftPin(null);
    setSelectedPinId(`pin-${threadId}`);
    announce(bt("핀을 꽂았어요.", "Pin added."));
  }, [draftPin, composerBody, composerUrgent, composerAssigneeId, comments, currentActor, assigneeOptions, onCommentsChange, announce, bt]);

  const submitReply = useCallback(() => {
    if (!selectedPin || !replyBody.trim()) return;
    const mentions = resolveMentionActors(replyBody, assigneeOptions);
    const next = addStudioCommentReply(
      comments,
      selectedPin.threadId,
      { id: createStudioCommentMessageId("reply"), author: currentActor, body: replyBody.trim(), mentions },
      new Date(),
    );
    onCommentsChange(next);
    setReplyBody("");
  }, [selectedPin, replyBody, comments, currentActor, assigneeOptions, onCommentsChange]);

  const toggleResolvePin = useCallback((pin: ComparePin) => {
    const thread = comments.threads.find((candidate) => candidate.id === pin.threadId);
    if (!thread) return;
    const next = thread.resolved
      ? reopenStudioCommentThread(comments, thread.id, new Date())
      : resolveStudioCommentThread(comments, thread.id, currentActor, new Date());
    onCommentsChange(next);
  }, [comments, currentActor, onCommentsChange]);

  const assignPin = useCallback((pin: ComparePin, assigneeId: string | null) => {
    const option = assigneeId ? assigneeOptions.find((candidate) => candidate.id === assigneeId) : undefined;
    if (assigneeId && !option) return;
    const assignee = option ? { id: option.id, displayName: option.displayName } : null;
    onCommentsChange(assignStudioCommentThread(comments, pin.threadId, assignee, new Date()));
  }, [comments, assigneeOptions, onCommentsChange]);

  const selectedThread = useMemo(
    () => (selectedPin ? comments.threads.find((thread) => thread.id === selectedPin.threadId) ?? null : null),
    [comments, selectedPin],
  );

  if (session.pool.length < 2 || paneItems.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-panel p-6 text-center" data-testid="crv-empty">
        {voiceReplayError ? <p role="alert" className="mb-3 rounded-xl border border-warn/35 bg-warn/10 p-3 text-sm text-fg">{voiceReplayError}</p> : null}
        <ProcessCompareNoDataArt />
        <p className="mt-2 text-sm font-bold text-fg">{bt("비교할 이미지가 아직 모자라요", "Not enough images to compare yet")}</p>
        <p className="mx-auto mt-1 max-w-lg text-xs leading-5 text-fg-2">
          {bt(
            "위 소스 풀에 버전, 외부 이미지, 지난 회차 중 2개 이상을 모아 페인에 배치하세요.",
            "Collect at least 2 sources (versions, external images, past episodes) in the pool above and place them in panes.",
          )}
        </p>
        <div className="crv-live" aria-live="polite">{liveMessage}</div>
      </div>
    );
  }

  const zoomPercent = Math.round(
    clampCompareScale(session.syncView ? viewport.shared.scale : viewport.localFor(Math.max(0, focusedPane)).scale) * 100,
  );

  return (
    <div
      ref={rootRef}
      data-testid="crv-root"
      tabIndex={-1}
      className="space-y-3 outline-none"
    >
      {voiceReplayError ? <p role="alert" className="rounded-xl border border-warn/35 bg-warn/10 p-3 text-sm text-fg">{voiceReplayError}</p> : null}
      {/* ── 툴바 ── */}
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={bt("비교 검수 도구", "Compare review tools")}>
        <div className="inline-flex rounded-xl border border-line bg-panel p-1" role="group" aria-label={bt("비교 방식", "Compare mode")}>
          {(Object.keys(MODE_ICONS) as CompareReviewMode[]).map((mode) => {
            const Icon = MODE_ICONS[mode];
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={session.mode === mode}
                onClick={() => handleModeChange(mode)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-bold",
                  session.mode === mode ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg",
                )}
              >
                <Icon size={15} aria-hidden="true" />
                {bt(MODE_COPY[mode].ko, MODE_COPY[mode].en)}
              </button>
            );
          })}
        </div>

        {onApplyPreset ? (
          <div className="inline-flex flex-wrap gap-1.5" role="group" aria-label={bt("검수 프리셋", "Review presets")}>
            {COMPARE_PRESET_IDS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2.5 text-xs font-bold text-fg-2 hover:bg-raised"
              >
                {bt(COMPARE_PRESET_LABELS[preset].ko, COMPARE_PRESET_LABELS[preset].en)}
              </button>
            ))}
          </div>
        ) : null}

        <span className="ml-auto inline-flex flex-wrap gap-1.5">
          <button
            type="button"
            data-testid="crv-swap-panes"
            disabled={session.panes.length < 2}
            onClick={handleSwapPanes}
            title={bt("1번·2번 페인 소스를 맞바꿔요 (단축키 X)", "Swap pane 1 and pane 2 sources (shortcut X)")}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-50"
          >
            <ArrowLeftRight size={15} aria-hidden="true" />
            {bt("A↔B 맞바꾸기", "Swap A↔B")}
          </button>
          {session.mode !== "panes" ? (
            <button
              type="button"
              data-testid="crv-hold-original"
              aria-pressed={holdOriginal}
              onPointerDown={() => setHoldOriginal(true)}
              onPointerUp={() => setHoldOriginal(false)}
              onPointerLeave={() => setHoldOriginal(false)}
              onPointerCancel={() => setHoldOriginal(false)}
              onKeyDown={(event) => {
                if (event.key === " " || event.key === "Enter") {
                  event.preventDefault();
                  setHoldOriginal(true);
                }
              }}
              onKeyUp={(event) => {
                if (event.key === " " || event.key === "Enter") {
                  setHoldOriginal(false);
                }
              }}
              onBlur={() => setHoldOriginal(false)}
              title={bt("누르고 있는 동안 기준 원본(A)만 전체로 비춰 비교해요 (단축키 O 유지)", "Hold to inspect base original (A) full-frame (hold O)")}
              className={cn("inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold", holdOriginal ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}
            >
              <Eye size={15} aria-hidden="true" />
              {bt("원본 대조", "Hold original")}
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={session.syncView}
            onClick={() => onSessionChange(setCompareSyncView(session, !session.syncView))}
            title={bt("한 페인을 확대·이동하면 모든 페인이 같은 배율·위치로 움직여요", "Zoom and pan together across all panes")}
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold", session.syncView ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2")}
          >
            {session.syncView ? <Link2 size={15} aria-hidden="true" /> : <Link2Off size={15} aria-hidden="true" />}
            {bt("배율·이동 잠금", "Lock zoom & pan")}
          </button>
          <button
            type="button"
            aria-pressed={session.flipBoth}
            onClick={() => onSessionChange(setCompareFlipBoth(session, !session.flipBoth))}
            title={bt("모든 페인을 동시에 좌우 반전해 구도를 확인해요", "Flip all panes horizontally to check composition")}
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold", session.flipBoth ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2")}
          >
            <FlipHorizontal2 size={15} aria-hidden="true" />
            {bt("양쪽 반전", "Flip both")}
          </button>
          <button
            type="button"
            aria-pressed={session.diffOn}
            onClick={() => onSessionChange(setCompareDiffOn(session, !session.diffOn))}
            title={bt("두 이미지의 차이가 큰 영역을 표시해요", "Highlight areas with big differences")}
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold", session.diffOn ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2")}
          >
            <ScanSearch size={15} aria-hidden="true" />
            {bt("차이 영역", "Differences")}
          </button>
          <button
            type="button"
            aria-pressed={eyedropperActive}
            onClick={() => { setEyedropperActive((v) => !v); if (pinMode) onPinModeChange(false); }}
            title={bt("이미지를 눌러 색을 찍고 팔레트에 등록해요", "Click the image to sample a color")}
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold", eyedropperActive ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2")}
          >
            <Pipette size={15} aria-hidden="true" />
            {bt("스포이드", "Eyedropper")}
          </button>
          <button
            type="button"
            aria-pressed={pinMode}
            onClick={() => { onPinModeChange(!pinMode); setEyedropperActive(false); }}
            className={cn("inline-flex min-h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold", pinMode ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2")}
          >
            <Pin size={15} aria-hidden="true" />
            {bt("핀 꽂기", "Add pins")}
          </button>
        </span>
      </div>

      {presetStatus ? <p role="status" className="text-xs font-bold text-accent">{presetStatus}</p> : null}
      {session.diffOn && !aligned && session.mode !== "panes" ? (
        <p role="status" className="text-xs text-fg-2">
          {bt("정렬 오프셋이 걸려 있어 차이 표시가 어긋날 수 있어요. 고급 설정에서 오프셋을 0으로 맞추면 정확해져요.", "Alignment offsets are set, so differences may be off. Zero the offsets in Advanced for exact results.")}
        </p>
      ) : null}

      {/* ── 스테이지 ── */}
      {session.mode === "panes" ? (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, paneItems.length)}, minmax(0, 1fr))` }}
          data-testid="crv-panes"
        >
          {paneItems.map((item, index) => {
            const source = session.panes[index];
            if (!source) return null;
            return (
              <ComparePaneStage
                key={compareSourceKey(source)}
                item={item}
                badge={String(index + 1)}
                pool={session.pool}
                onSelectSource={(next) => onSessionChange(setComparePaneSource(session, index, next))}
                transform={resolvePaneTransform(session, viewport.shared, source, viewport.localFor(index))}
                pins={item ? comparePinsForPoolItem(pins, item.id) : []}
                draftPin={draftPin && item && draftPin.poolItemId === item.id ? draftPin : null}
                selectedPinId={selectedPinId}
                onPinSelect={setSelectedPinId}
                interactive={pinMode || eyedropperActive}
                diffRegions={index === 0 && session.diffOn ? diffRegions : []}
                panHandlers={pinMode || eyedropperActive ? null : viewport.panHandlers(index, session.syncView)}
                onWheelZoom={(factor, center) => viewport.zoomAt(index, session.syncView, factor, center)}
                onImageClick={handleImageClick}
                onFocusPane={() => setFocusedPane(index)}
                noteNaturalSize={noteNaturalSize}
                naturalSizes={naturalSizes}
                registerImg={(el) => registerPaneImg(index, el)}
                registerStage={(el) => { paneStageRefs.current[index] = el; }}
                bt={bt}
              />
            );
          })}
        </div>
      ) : (
        <LayeredCompareStage
          mode={session.mode}
          itemA={compareA}
          itemB={compareB}
          transform={resolvePaneTransform(session, viewport.shared, session.panes[0] ?? session.pool[0].source, viewport.localFor(0))}
          opacity={session.overlayOpacity}
          slider={slider}
          blinkPhase={blinkPhase}
          holdOriginal={holdOriginal}
          diffRegions={session.diffOn ? diffRegions : []}
          pinsA={compareA ? comparePinsForPoolItem(pins, compareA.id) : []}
          pinsB={compareB ? comparePinsForPoolItem(pins, compareB.id) : []}
          draftPin={draftPin}
          selectedPinId={selectedPinId}
          onPinSelect={setSelectedPinId}
          interactive={pinMode || eyedropperActive}
          panHandlers={pinMode || eyedropperActive ? null : viewport.panHandlers(0, session.syncView)}
          onWheelZoom={(factor, center) => viewport.zoomAt(0, session.syncView, factor, center)}
          onImageClick={handleImageClick}
          noteNaturalSize={noteNaturalSize}
          naturalSizes={naturalSizes}
          registerImg={(index, el) => registerPaneImg(index, el)}
          bt={bt}
        />
      )}

      {/* ── 하단 바: 모드별 조절 ── */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-fg-2">
        {session.mode === "panes" ? (
          <div className="inline-flex items-center gap-1.5" role="group" aria-label={bt("페인 개수", "Pane count")}>
            <span className="font-bold">{bt("페인", "Panes")}</span>
            {[2, 3, 4].map((count) => (
              <button
                key={count}
                type="button"
                aria-pressed={paneItems.length === count}
                onClick={() => onSessionChange(resizeComparePanes(session, count))}
                className={cn("min-h-11 rounded-lg border px-2.5 font-bold", paneItems.length === count ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2")}
              >
                {count}
              </button>
            ))}
          </div>
        ) : null}

        {session.mode === "overlay" ? (
          <label className="inline-flex min-w-56 flex-1 items-center gap-2">
            <span className="shrink-0 font-bold">{bt("위 이미지 투명도", "Top image opacity")}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(session.overlayOpacity * 100)}
              onChange={(event) => onSessionChange(setCompareOverlayOpacity(session, Number(event.target.value) / 100))}
              aria-label={bt("오버레이 불투명도", "Overlay opacity")}
              className="flex-1"
            />
            <span>{Math.round(session.overlayOpacity * 100)}%</span>
          </label>
        ) : null}

        {session.mode === "blink" ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <label className="min-h-11 inline-flex items-center gap-1.5">
              <input type="checkbox" checked={blinkOn} onChange={(e) => setBlinkOn(e.target.checked)} />
              {bt("자동 전환", "Auto toggle")}
            </label>
            <button type="button" className="min-h-11 rounded-lg border border-line bg-card px-2.5 font-bold text-fg-2" onClick={toggleBlinkPhase}>
              {bt("수동 전환", "Toggle manually")}
            </button>
          </span>
        ) : null}

        <span className="ml-auto inline-flex items-center gap-1.5" role="group" aria-label={bt("확대/축소", "Zoom")}>
          <button
            type="button"
            className="inline-grid size-11 place-items-center rounded-lg border border-line bg-card text-fg-2"
            onClick={() => viewport.setScale(focusedPane, session.syncView, (session.syncView ? viewport.shared.scale : viewport.localFor(focusedPane).scale) / 1.25)}
            aria-label={bt("축소", "Zoom out")}
          >
            <ZoomOut size={15} aria-hidden="true" />
          </button>
          <span className="min-w-12 text-center font-bold" data-testid="crv-zoomval">{zoomPercent}%</span>
          <button
            type="button"
            className="inline-grid size-11 place-items-center rounded-lg border border-line bg-card text-fg-2"
            onClick={() => viewport.setScale(focusedPane, session.syncView, (session.syncView ? viewport.shared.scale : viewport.localFor(focusedPane).scale) * 1.25)}
            aria-label={bt("확대", "Zoom in")}
          >
            <ZoomIn size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="inline-grid size-11 place-items-center rounded-lg border border-line bg-card text-fg-2"
            onClick={viewport.reset}
            aria-label={bt("배율·위치 초기화", "Reset zoom and position")}
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
        </span>
      </div>

      {/* ── 고급: 정렬 오프셋·상하 반전·깜빡 주기 ── */}
      <details className="rounded-xl border border-line bg-panel px-3 py-2">
        <summary className="min-h-11 content-center cursor-pointer text-xs font-bold text-fg-2">{bt("고급 설정", "Advanced settings")}</summary>
        <div className="mt-2 flex flex-wrap items-start gap-4 pb-1">
          <fieldset className="min-w-64">
            <legend className="text-xs font-bold text-fg-3">
              {bt("정렬 오프셋", "Alignment offset")} — {focusedItem ? focusedItem.label : bt("페인 없음", "No pane")}
            </legend>
            {focusedItem ? (
              <OffsetEditor
                session={session}
                item={focusedItem}
                onSessionChange={onSessionChange}
                bt={bt}
              />
            ) : null}
          </fieldset>
          <label className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-fg-2">
            <input
              type="checkbox"
              checked={session.flipVertical}
              onChange={(event) => onSessionChange(setCompareFlipVertical(session, event.target.checked))}
            />
            <FlipVertical2 size={14} aria-hidden="true" />
            {bt("상하 반전", "Flip vertically")}
          </label>
          {session.mode === "blink" ? (
            <label className="inline-flex items-center gap-2 text-xs font-bold text-fg-2">
              {bt("깜빡 주기", "Blink interval")}
              <input
                type="range"
                min={250}
                max={2000}
                step={50}
                value={blinkMs}
                onChange={(event) => setBlinkMs(Number(event.target.value))}
                aria-label={bt("깜빡 주기", "Blink interval")}
              />
              <span>{blinkMs}ms</span>
            </label>
          ) : null}
          <p className="max-w-md text-xs leading-5 text-fg-3">
            {bt(
              "여백 차이로 기준점이 어긋난 이미지는 오프셋을 한 번 맞춰 두면, 잠금을 켠 채 확대·이동해도 그 기준으로 함께 움직여요.",
              "If margins shift the anchor point, set the offset once — with lock on, zoom and pan keep that alignment.",
            )}
          </p>
        </div>
      </details>

      {/* ── 스포이드 결과 ── */}
      {picked ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-3" data-testid="crv-picked-color">
          <span className="size-10 rounded-lg border border-line" style={{ backgroundColor: picked.hex }} aria-hidden="true" />
          <span className="text-xs leading-5 text-fg-2">
            <strong className="text-sm text-fg">{picked.hex}</strong>
            {` · RGB ${picked.r} ${picked.g} ${picked.b} · HSV ${picked.h}° ${picked.s}% ${picked.v}%`}
            <span className="block text-fg-3">{picked.fromLabel}</span>
          </span>
          {onPickColor ? (
            <button
              type="button"
              className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-lg bg-accent px-3 text-xs font-bold text-on-accent"
              onClick={() => { onPickColor(picked.hex); announce(bt("팔레트에 등록했어요.", "Added to palette.")); }}
            >
              <Check size={14} aria-hidden="true" /> {bt("팔레트에 등록", "Add to palette")}
            </button>
          ) : null}
          <button type="button" className="inline-grid size-11 place-items-center rounded-lg border border-line bg-card text-fg-2" onClick={() => setPicked(null)} aria-label={bt("색 정보 닫기", "Dismiss color")}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {colorError ? <p role="alert" className="text-xs font-bold text-bad">{colorError}</p> : null}

      {/* ── 핀 작성 폼 ── */}
      {draftPin ? (
        <form
          className="space-y-2 rounded-xl border border-accent/40 bg-accent-soft/30 p-3"
          data-testid="crv-pin-composer"
          onSubmit={(event) => { event.preventDefault(); submitDraftPin(); }}
        >
          <p className="text-xs font-semibold text-fg">
            {bt("핀 내용", "Pin note")} — {session.pool.find((item) => item.id === draftPin.poolItemId)?.label ?? ""}
          </p>
          <label className="sr-only" htmlFor="crv-pin-body">{bt("핀 내용", "Pin note")}</label>
          <div className="relative">
            <textarea
              id="crv-pin-body"
              ref={composerMention.textareaRef}
              value={composerBody}
              onChange={composerMention.handleChange}
              onSelect={composerMention.handleSelect}
              onKeyDown={(event) => {
                composerMention.handleKeyDown(event);
                if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  submitDraftPin();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  setDraftPin(null);
                }
              }}
              rows={2}
              placeholder={bt("무엇을 어떻게 고치면 되는지 적어 주세요 (@이름 멘션 · ⌘/Ctrl+Enter 등록)", "Describe what to change and how (@name mention · ⌘/Ctrl+Enter to add)")}
              className="w-full rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-fg"
            />
            {composerMention.open ? (
              <ul
                role="listbox"
                data-testid="crv-pin-mention-listbox"
                aria-label={bt("멘션할 참여자", "Collaborators to mention")}
                className="mt-1 max-h-36 overflow-y-auto rounded-lg border border-line bg-panel p-1 shadow-md"
              >
                {composerMention.suggestions.map((candidate, index) => (
                  <li key={candidate.id} role="option" aria-selected={index === composerMention.activeIndex}>
                    <button
                      type="button"
                      onMouseEnter={() => composerMention.setActiveIndex(index)}
                      onMouseDown={(event) => {
                        event.preventDefault();
                        composerMention.select(candidate);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs",
                        index === composerMention.activeIndex ? "bg-accent text-on-accent font-bold" : "text-fg hover:bg-raised",
                      )}
                    >
                      <span>@{candidate.displayName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-fg-2">
              <input type="checkbox" checked={composerUrgent} onChange={(event) => setComposerUrgent(event.target.checked)} />
              {bt("긴급 (필수 수정: 승인 잠금)", "Urgent (required fix — locks approval)")}
            </label>
            {assigneeOptions.length ? (
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-fg-2">
                {bt("담당자", "Assignee")}
                <select
                  value={composerAssigneeId}
                  onChange={(event) => setComposerAssigneeId(event.target.value)}
                  className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs text-fg"
                >
                  <option value="">{bt("지정 안 함", "Unassigned")}</option>
                  {assigneeOptions.map((option) => (
                    <option key={option.id} value={option.id}>{option.displayName}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <span className="ml-auto inline-flex gap-1.5">
              <button type="button" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-bold text-fg-2" onClick={() => setDraftPin(null)}>
                {bt("취소", "Cancel")}
              </button>
              <button type="submit" disabled={!composerBody.trim()} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-3 text-xs font-bold text-on-accent disabled:opacity-50">
                {bt("핀 꽂기", "Add pin")}
              </button>
            </span>
          </div>
        </form>
      ) : null}

      {/* ── 핀 목록 + 스레드 ── */}
      <div className="rounded-xl border border-line bg-panel p-3" data-testid="crv-pin-list">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-semibold text-fg">{bt("비교 핀", "Compare pins")}</h3>
          <span className="text-xs text-fg-3">
            {focusedItem
              ? formatI18nTemplate(bt("{v0} 기준 · 미해결 {v1} · 긴급 {v2}", "{v0} · {v1} open · {v2} urgent"), { v0: focusedItem.label, v1: openPinCount, v2: urgentPinCount })
              : formatI18nTemplate(bt("미해결 {v0} · 긴급 {v1}", "{v0} open · {v1} urgent"), { v0: openPinCount, v1: urgentPinCount })}
          </span>
          {focusedPins.length > 0 ? (
            <span className="inline-flex items-center gap-1" role="group" aria-label={bt("핀 순서 이동", "Step through pins")}>
              <button
                type="button"
                data-testid="crv-pin-prev"
                onClick={() => handleStepPin(-1)}
                aria-label={bt("이전 핀 ([)", "Previous pin ([)")}
                title={bt("이전 핀 ([)", "Previous pin ([)")}
                className="inline-grid size-7 place-items-center rounded border border-line bg-card text-fg-2 hover:bg-raised"
              >
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="crv-pin-next"
                onClick={() => handleStepPin(1)}
                aria-label={bt("다음 핀 (])", "Next pin (])")}
                title={bt("다음 핀 (])", "Next pin (])")}
                className="inline-grid size-7 place-items-center rounded border border-line bg-card text-fg-2 hover:bg-raised"
              >
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </span>
          ) : null}
          {pinMode ? (
            <span className="ml-auto text-xs font-bold text-accent">{bt("이미지를 누르면 핀이 꽂혀요", "Click an image to drop a pin")}</span>
          ) : null}
        </div>
        {focusedPins.length ? (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {focusedPins.map((pin) => (
              <li key={pin.id}>
                <button
                  type="button"
                  aria-pressed={selectedPinId === pin.id}
                  onClick={() => setSelectedPinId(selectedPinId === pin.id ? null : pin.id)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold",
                    selectedPinId === pin.id ? "border-accent bg-accent-soft text-accent" : "border-line bg-card text-fg-2",
                  )}
                >
                  <span className={cn("grid size-5 place-items-center rounded-full text-xs text-on-accent", pin.status === "urgent" ? "bg-bad" : pin.status === "resolved" ? "bg-good" : "bg-accent")}>
                    {pin.number}
                  </span>
                  <span className="max-w-44 truncate">{pin.body}</span>
                  {pin.status === "urgent" ? <span className="text-bad">{bt("긴급", "Urgent")}</span> : null}
                  {pin.status === "resolved" ? <span className="text-good">{bt("해결됨", "Resolved")}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-xs text-fg-3">
            {bt("이 이미지에는 아직 핀이 없어요. '핀 꽂기'를 켜고 이미지를 누르세요.", "No pins on this image yet. Turn on 'Add pins' and click the image.")}
          </p>
        )}

        {selectedPin ? (
          <div className="mt-3 rounded-xl border border-line bg-card p-3" data-testid="crv-pin-thread">
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold leading-6 text-fg">{selectedPin.body}</p>
                <p className="mt-0.5 text-xs text-fg-3">
                  {selectedPin.authorName} · {selectedPin.createdAt.slice(0, 10)}
                  {selectedPin.pairedLabel ? formatI18nTemplate(bt(" · {v0}과(와) 비교 중", " · compared with {v0}"), { v0: selectedPin.pairedLabel }) : ""}
                  {selectedPin.assigneeName ? formatI18nTemplate(bt(" · 담당 {v0}", " · Assignee {v0}"), { v0: selectedPin.assigneeName }) : ""}
                </p>
              </div>
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => toggleResolvePin(selectedPin)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-bold text-fg-2"
                >
                  <Check size={14} aria-hidden="true" />
                  {selectedPin.status === "resolved" ? bt("다시 열기", "Reopen") : bt("해결됨으로 표시", "Mark resolved")}
                </button>
              ) : null}
            </div>
            {selectedThread && selectedThread.replies.length ? (
              <ul className="mt-2 space-y-1.5">
                {selectedThread.replies.map((reply) => (
                  <li key={reply.id} className="rounded-lg bg-panel px-2.5 py-2 text-xs leading-5 text-fg-2">
                    <strong className="text-fg">{reply.author.displayName}</strong> · {reply.body}
                  </li>
                ))}
              </ul>
            ) : null}
            {canEdit ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {assigneeOptions.length ? (
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-fg-2">
                    {bt("담당자", "Assignee")}
                    <select
                      value={selectedPin.assigneeId ?? ""}
                      onChange={(event) => assignPin(selectedPin, event.target.value || null)}
                      className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                    >
                      <option value="">{bt("지정 안 함", "Unassigned")}</option>
                      {assigneeOptions.map((option) => (
                        <option key={option.id} value={option.id}>{option.displayName}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <form
                  className="relative flex min-w-56 flex-1 gap-1.5"
                  onSubmit={(event) => { event.preventDefault(); submitReply(); }}
                >
                  <label className="sr-only" htmlFor="crv-reply-body">{bt("답글", "Reply")}</label>
                  <div className="relative flex-1">
                    <textarea
                      id="crv-reply-body"
                      ref={replyMention.textareaRef}
                      rows={1}
                      value={replyBody}
                      onChange={replyMention.handleChange}
                      onSelect={replyMention.handleSelect}
                      onKeyDown={(event) => {
                        replyMention.handleKeyDown(event);
                        if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
                        if (event.key === "Enter" && (!event.shiftKey || event.metaKey || event.ctrlKey)) {
                          event.preventDefault();
                          submitReply();
                        }
                      }}
                      placeholder={bt("답글 남기기 (@이름 멘션 · Enter 전송)", "Write a reply (@name mention · Enter to send)")}
                      className="min-h-11 w-full resize-none rounded-lg border border-line bg-panel px-2.5 py-2.5 text-xs text-fg"
                    />
                    {replyMention.open ? (
                      <ul
                        role="listbox"
                        data-testid="crv-reply-mention-listbox"
                        aria-label={bt("멘션할 참여자", "Collaborators to mention")}
                        className="mt-1 max-h-36 overflow-y-auto rounded-lg border border-line bg-panel p-1 shadow-md"
                      >
                        {replyMention.suggestions.map((candidate, index) => (
                          <li key={candidate.id} role="option" aria-selected={index === replyMention.activeIndex}>
                            <button
                              type="button"
                              onMouseEnter={() => replyMention.setActiveIndex(index)}
                              onMouseDown={(event) => {
                                event.preventDefault();
                                replyMention.select(candidate);
                              }}
                              className={cn(
                                "flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs",
                                index === replyMention.activeIndex ? "bg-accent text-on-accent font-bold" : "text-fg hover:bg-raised",
                              )}
                            >
                              <span>@{candidate.displayName}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <button type="submit" disabled={!replyBody.trim()} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-3 text-xs font-bold text-on-accent disabled:opacity-50">
                    {bt("답글", "Reply")}
                  </button>
                </form>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <p className="text-xs text-fg-3" data-testid="crv-hint">
        {session.mode === "slider"
          ? bt("가운데 핸들을 드래그하세요 · ←/→ 키로 미세 조정", "Drag the center handle · ←/→ for fine control")
          : session.mode === "overlay"
            ? bt("두 이미지를 겹쳐 놓고 투명도를 조절해 선·구도의 어긋남을 확인하세요", "Stack the images and adjust opacity to spot line and layout drift")
            : session.mode === "blink"
              ? bt("두 이미지가 번갈아 표시돼요 · 깜빡일 때 달라 보이는 곳이 차이예요", "Images alternate · what changes between flips is the difference")
              : bt("휠로 확대 · 드래그로 이동 · 잠금을 켜면 모든 페인이 함께 움직여요", "Wheel to zoom · drag to pan · with lock on, all panes move together")}
      </p>
      <div className="crv-live" aria-live="polite">{liveMessage}</div>
    </div>
  );
}
