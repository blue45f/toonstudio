/**
 * 원고 뷰어 핀 피드백 — 크레코의 "뷰어 기반 피드백"을 뛰어넘는 시각적 핀 UX.
 *
 * - 원고 이미지 위에 직접 핀을 꽂고(클릭 한 번) 코멘트 스레드 연결
 * - 핀 디자인: 숫자 뱃지 + 상태별 색상(미해결/해결/긴급), 호버 확대, 꽂을 때 낙하 애니메이션
 * - 핀 목록 사이드바: 클릭 시 해당 위치로 부드럽게 이동(줌+패닝)
 * - StudioCommentsPanel 브리지: `ManuscriptPinFeedbackBridge`가 문서↔핀 변환 담당
 *
 * 하위 컴포넌트는 ManuscriptPinPopover / ManuscriptPinSidebar /
 * ManuscriptPinPlacementGuideArt 로 분리되어 있다.
 *
 * 기존 파일은 수정하지 않는다 (브리지 패턴).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { copyText } from "@/shared/lib/copy-text";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  evaluatePinFeedbackPacket,
  type PinFeedbackEvaluation,
} from "./draft-pin-feedback-model";
import {
  clampPinCoordinate,
  computeFlyToTransform,
  countOpenManuscriptPins,
  countUnreadManuscriptPins,
  filterManuscriptPins,
  formatManuscriptPinSummaryMarkdown,
  isPinOverlapping,
  numberManuscriptPins,
  sortPinsForSidebar,
  stepManuscriptPinSelection,
  type ManuscriptPin,
  type ManuscriptPinAssigneeOption,
  type ManuscriptPinFeedbackPin,
  type ManuscriptPinFeedbackReply,
  type ManuscriptPinFilter,
  type ManuscriptPinStatus,
  type ManuscriptPinViewTransform,
} from "./manuscript-pin-feedback-model";
import {
  manuscriptPinStatusLabel,
} from "./manuscript-pin-feedback-text";
import { ManuscriptPinDraftPopover, ManuscriptPinThreadPopover } from "./ManuscriptPinPopover";
import { ManuscriptPinPlacementGuideArt } from "./ManuscriptPinPlacementGuideArt";
import { ManuscriptPinSidebar } from "./ManuscriptPinSidebar";
import type { EpisodeStageId } from "./production-project-surfaces";
import "./manuscript-pin-feedback.css";

/** 빈 상태 일러스트 — 기존 AI 생성 에셋(`/images/empty-*.webp`) 재활용. 장식용. */
const PIN_EMPTY_STATE_ART_SRC = "/brand/ink-tide/states/blank.webp";

export interface ManuscriptPinFeedbackProps {
  /** 원고 이미지 URL (없으면 빈 상태 안내) */
  readonly imageSrc?: string | null;
  readonly imageAlt?: string;
  /** 브리지 식별용. 체크리스트 내보내기 머리말에도 활용한다. */
  readonly pageId: string;
  readonly pins: readonly ManuscriptPinFeedbackPin[];
  readonly currentActorId: string | null;
  readonly currentActorName: string;
  readonly onAddPin: (input: { x: number; y: number; body: string; urgent: boolean }) => void;
  readonly onAddReply: (pinId: string, body: string) => void;
  readonly onToggleResolve: (pinId: string) => void;
  readonly onDeletePin?: (pinId: string) => void;
  /** 담당자로 고를 수 있는 사람. 비어 있으면 담당 지정 칸을 보여 주지 않는다. */
  readonly assigneeOptions?: readonly ManuscriptPinAssigneeOption[];
  readonly onAssign?: (pinId: string, assigneeId: string | null) => void;
  /**
   * 이 피드백이 속한 회차 단계. 핀 피드백 패킷 평가(evaluatePinFeedbackPacket)의
   * 채널 정책을 정한다: 콘티(storyboard)·작화(art)는 pin-first라 핀 없는 제출이
   * 막히고, 그 외 단계는 핀 권장(pin-or-text)이다. 호스트가 넘기지 않으면 원고·
   * 콘티 피드백의 기본 동선인 pin-first("art")로 평가한다.
   */
  readonly stageId?: EpisodeStageId;
}

/**
 * 아직 스레드로 저장되지 않은 드래프트 핀을 패킷의 "어디를" 요소로 읽을 때 쓰는
 * 자리 표시자. 핀 좌표 자체는 드래프트가 들고 있고, 제출되면 실제 스레드 ID가 된다.
 */
const DRAFT_PIN_PACKET_ID = "draft-pin";

interface DraftPin {
  readonly x: number;
  readonly y: number;
  /** 드래프트 생성 시각 — 핀마다 새로 기록한다 */
  readonly createdAt: string;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
/** 화살표 키 한 번에 이동하는 팬 거리 (px) */
const KEYBOARD_PAN_STEP = 40;

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "INPUT" ||
    target.tagName === "SELECT" ||
    target.closest('[role="textbox"]') !== null
  );
}

export function ManuscriptPinFeedback({
  imageSrc,
  imageAlt,
  pageId,
  pins,
  currentActorId,
  currentActorName,
  onAddPin,
  onAddReply,
  onToggleResolve,
  onDeletePin,
  assigneeOptions = [],
  onAssign,
  stageId = "art",
}: ManuscriptPinFeedbackProps) {
  const bt = useBilingual("ManuscriptPinFeedback");
  const viewerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const shortcutsButtonRef = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [placing, setPlacing] = useState(false);
  const [pinsHidden, setPinsHidden] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");
  const [draft, setDraft] = useState<DraftPin | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<ManuscriptPinFilter>("all");
  const [transform, setTransform] = useState<ManuscriptPinViewTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [composerBody, setComposerBody] = useState("");
  const [composerUrgent, setComposerUrgent] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [overlapWarning, setOverlapWarning] = useState(false);
  const panState = useRef<{ startX: number; startY: number; panX: number; panY: number } | null>(null);

  const numberedPins = useMemo(() => numberManuscriptPins(pins), [pins]);
  const visiblePins = useMemo(
    () => filterManuscriptPins(numberedPins, filter, currentActorId),
    [numberedPins, filter, currentActorId],
  );
  const sidebarPins = useMemo(() => sortPinsForSidebar(visiblePins), [visiblePins]);
  const openCount = useMemo(() => countOpenManuscriptPins(numberedPins), [numberedPins]);
  const unreadCount = useMemo(
    () => countUnreadManuscriptPins(numberedPins, currentActorId),
    [numberedPins, currentActorId],
  );
  const selectedPin = useMemo(
    () => numberedPins.find((pin) => pin.id === selectedId) ?? null,
    [numberedPins, selectedId],
  );

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  /**
   * 작성 중 코멘트를 핀 피드백 패킷(무엇을+어디를+어떻게)으로 평가한다.
   */
  const packetEvaluation: PinFeedbackEvaluation = useMemo(
    () =>
      evaluatePinFeedbackPacket(
        {
          body: composerBody,
          pinThreadId: draft ? DRAFT_PIN_PACKET_ID : null,
          referenceAssetIds: [],
        },
        stageId,
      ),
    [composerBody, draft, stageId],
  );

  /** 핀 찍기 전 단계에서 띄울 "어디를" 안내 (pin-first 채널에서만 제출을 막는 요소). */
  const pinGuidanceBeforePlacement = useMemo(() => {
    if (packetEvaluation.channel !== "pin-first") return null;
    const pinIndex = packetEvaluation.missing.indexOf("pin");
    return pinIndex >= 0 ? packetEvaluation.guidance[pinIndex] ?? null : null;
  }, [packetEvaluation]);

  // 선택된 핀이 필터에서 사라지면 선택 해제
  useEffect(() => {
    if (selectedId && !visiblePins.some((pin) => pin.id === selectedId)) {
      setSelectedId(null);
    }
  }, [selectedId, visiblePins]);

  // Escape으로 배치 모드·팝오버 닫기 (@멘션 후보 닫기나 한글 조합 중 Escape는 건드리지 않는다)
  useEffect(() => {
    if (!placing && !draft && !selectedPin && !shortcutsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        // 팝오버가 언마운트되면 포커스가 body로 떨어지므로, 닫기 전에 있던 자리를 기억해 돌려준다.
        const active = document.activeElement;
        const focusInsidePopover =
          active instanceof HTMLElement && active.closest(".manuscript-pin-popover") !== null;
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          if (active instanceof HTMLElement && active.closest('[data-testid="manuscript-pin-shortcuts-popover"]')) {
            requestAnimationFrame(() => shortcutsButtonRef.current?.focus());
          }
          return;
        }
        const closingPinId = selectedPin?.id ?? null;
        setPlacing(false);
        setDraft(null);
        setSelectedId(null);
        setComposerBody("");
        if (focusInsidePopover) {
          requestAnimationFrame(() => {
            const pinButton = closingPinId
              ? Array.from(canvasRef.current?.querySelectorAll<HTMLButtonElement>("[data-pin-id]") ?? [])
                  .find((button) => button.dataset.pinId === closingPinId)
              : null;
            (pinButton ?? canvasRef.current)?.focus();
          });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placing, draft, selectedPin, shortcutsOpen]);

  const zoomAt = useCallback((nextZoom: number) => {
    setTransform((prev) => ({
      ...prev,
      zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom)),
    }));
  }, []);

  /** 사이드바 클릭 → 핀 위치로 부드럽게 이동 (줌+패닝) */
  const flyToPin = useCallback((pin: ManuscriptPin) => {
    setPinsHidden(false);
    const viewer = viewerRef.current;
    const canvas = canvasRef.current;
    if (!viewer || !canvas) {
      setSelectedId(pin.id);
      return;
    }
    const viewerRect = viewer.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const pinScreenX = canvasRect.left + pin.x * canvasRect.width - viewerRect.left;
    const pinScreenY = canvasRect.top + pin.y * canvasRect.height - viewerRect.top;
    setTransform((prev) =>
      computeFlyToTransform({
        viewerWidth: viewerRect.width,
        viewerHeight: viewerRect.height,
        pinScreenX,
        pinScreenY,
        current: prev,
      }),
    );
    setSelectedId(pin.id);
  }, []);

  const handleStepPin = useCallback(
    (direction: 1 | -1) => {
      const next = stepManuscriptPinSelection(sidebarPins, selectedId, direction);
      if (!next) return;
      setReplyBody("");
      flyToPin(next);
      setLiveStatus(
        formatI18nTemplate(bt("핀 {v0}번으로 이동했어요.", "Moved to pin #{v0}."), { v0: next.number }),
      );
    },
    [sidebarPins, selectedId, flyToPin, bt],
  );

  const handleCopySummary = useCallback(() => {
    const markdown = formatManuscriptPinSummaryMarkdown(numberedPins, { pageLabel: pageId });
    void copyText(markdown).then((ok) => {
      setCopiedSummary(ok);
      setLiveStatus(ok
        ? bt("핀 피드백 체크리스트를 복사했어요.", "Copied pin feedback checklist.")
        : bt("체크리스트를 복사하지 못했어요. 핀 목록을 직접 선택해 복사해 주세요.", "Could not copy the checklist. Select the pin list and copy it manually."));
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (!ok) return;
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedSummary(false);
        copyTimerRef.current = null;
      }, 2000);
    });
  }, [numberedPins, pageId, bt]);

  /** 뷰어 단축키 (C: 핀 꽂기, H: 핀 숨김/보기, [/K: 이전 핀, ]/J: 다음 핀, ?: 도움말) */
  const handleContainerKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (
        event.defaultPrevented ||
        event.nativeEvent.isComposing ||
        event.keyCode === 229 ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isEditableEventTarget(event.target)
      ) {
        return;
      }
      if ((event.key === "c" || event.key === "C") && imageSrc) {
        event.preventDefault();
        setPinsHidden(false);
        setPlacing((prev) => !prev);
        setDraft(null);
        setSelectedId(null);
      } else if ((event.key === "h" || event.key === "H") && imageSrc) {
        event.preventDefault();
        setPinsHidden((prev) => !prev);
      } else if (event.key === "[" || event.key === "k" || event.key === "K") {
        if (sidebarPins.length === 0) return;
        event.preventDefault();
        handleStepPin(-1);
      } else if (event.key === "]" || event.key === "j" || event.key === "J") {
        if (sidebarPins.length === 0) return;
        event.preventDefault();
        handleStepPin(1);
      } else if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
      }
    },
    [imageSrc, sidebarPins.length, handleStepPin],
  );

  /** 배치 모드에서 캔버스 클릭 → 드래프트 핀 생성 (팝오버 안의 클릭은 무시) */
  const handleCanvasClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!placing || !canvasRef.current) return;
      // 팝오버(작성/스레드) 안의 클릭이 캔버스로 버블링되면 드래프트가 리셋되므로 무시한다
      if ((event.target as HTMLElement).closest(".manuscript-pin-popover")) return;
      const rect = canvasRef.current.getBoundingClientRect();
      const x = clampPinCoordinate((event.clientX - rect.left) / rect.width);
      const y = clampPinCoordinate((event.clientY - rect.top) / rect.height);
      setOverlapWarning(isPinOverlapping({ x, y }, numberedPins));
      setPinsHidden(false);
      setDraft({ x, y, createdAt: new Date().toISOString() });
      setComposerBody("");
      setComposerUrgent(false);
      setSelectedId(null);
    },
    [placing, numberedPins],
  );

  /** 키보드로 캔버스 패닝 (화살표 키) — 입력창/팝오버 포커스 중에는 개입하지 않는다 */
  const handleCanvasKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      isEditableEventTarget(event.target) ||
      (event.target instanceof HTMLElement && event.target.closest(".manuscript-pin-popover") !== null)
    ) {
      return;
    }
    const panDelta: Record<string, readonly [number, number]> = {
      ArrowLeft: [KEYBOARD_PAN_STEP, 0],
      ArrowRight: [-KEYBOARD_PAN_STEP, 0],
      ArrowUp: [0, KEYBOARD_PAN_STEP],
      ArrowDown: [0, -KEYBOARD_PAN_STEP],
    };
    // 배치 모드에서 Enter: 클릭할 수 없는 키보드 사용자를 위해 보이는 화면 가운데에 핀을 꽂는다.
    if (event.key === "Enter" && placing && !draft && event.target === event.currentTarget) {
      event.preventDefault();
      const canvas = canvasRef.current;
      const viewer = viewerRef.current;
      let x = 0.5;
      let y = 0.5;
      if (canvas && viewer) {
        const canvasRect = canvas.getBoundingClientRect();
        const viewerRect = viewer.getBoundingClientRect();
        if (canvasRect.width > 0 && canvasRect.height > 0) {
          x = clampPinCoordinate((viewerRect.left + viewerRect.width / 2 - canvasRect.left) / canvasRect.width);
          y = clampPinCoordinate((viewerRect.top + viewerRect.height / 2 - canvasRect.top) / canvasRect.height);
        }
      }
      setOverlapWarning(isPinOverlapping({ x, y }, numberedPins));
      setPinsHidden(false);
      setDraft({ x, y, createdAt: new Date().toISOString() });
      setComposerBody("");
      setComposerUrgent(false);
      setSelectedId(null);
      setLiveStatus(bt("화면 가운데에 새 핀을 꽂았어요. 코멘트를 입력해 주세요.", "Dropped a new pin at the center of the view. Enter a comment."));
      return;
    }
    const delta = panDelta[event.key];
    if (!delta) return;
    event.preventDefault();
    setTransform((prev) => ({
      ...prev,
      panX: prev.panX + delta[0],
      panY: prev.panY + delta[1],
    }));
  }, [placing, draft, numberedPins, bt]);

  const handlePanStart = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (placing || draft) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest(".manuscript-pin-popover, .manuscript-pin")) return;
      panState.current = {
        startX: event.clientX,
        startY: event.clientY,
        panX: transform.panX,
        panY: transform.panY,
      };
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* jsdom 등 포인터 캡처 미지원 환경 안전 폴백 */
      }
    },
    [placing, draft, transform.panX, transform.panY],
  );

  const handlePanMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const state = panState.current;
    if (!state) return;
    setTransform((prev) => ({
      ...prev,
      panX: state.panX + (event.clientX - state.startX),
      panY: state.panY + (event.clientY - state.startY),
    }));
  }, []);

  const handlePanEnd = useCallback(() => {
    panState.current = null;
  }, []);

  const cancelDraft = useCallback(() => {
    setDraft(null);
    setComposerBody("");
    setComposerUrgent(false);
    setOverlapWarning(false);
    // 작성 팝오버가 사라지며 포커스가 body로 떨어지지 않게 캔버스로 돌려준다.
    requestAnimationFrame(() => canvasRef.current?.focus());
  }, []);

  const submitDraft = useCallback(() => {
    if (!draft) return;
    if (!packetEvaluation.submittable) return;
    const body = composerBody.trim();
    onAddPin({ x: draft.x, y: draft.y, body, urgent: composerUrgent });
    cancelDraft();
    setPlacing(false);
  }, [draft, packetEvaluation.submittable, composerBody, composerUrgent, onAddPin, cancelDraft]);

  const closeThread = useCallback(() => {
    const closingPinId = selectedId;
    setSelectedId(null);
    setReplyBody("");
    requestAnimationFrame(() => {
      const pinButton = closingPinId
        ? Array.from(canvasRef.current?.querySelectorAll<HTMLButtonElement>("[data-pin-id]") ?? [])
            .find((button) => button.dataset.pinId === closingPinId)
        : null;
      (pinButton ?? canvasRef.current)?.focus();
    });
  }, [selectedId]);

  const handleDeletePin = useCallback((pinId: string) => {
    onDeletePin?.(pinId);
    setSelectedId(null);
    setReplyBody("");
    // 스레드 팝오버와 핀 버튼이 함께 사라지므로 캔버스로 포커스를 돌려준다.
    requestAnimationFrame(() => canvasRef.current?.focus());
  }, [onDeletePin]);

  const submitReply = useCallback(() => {
    if (!selectedPin) return;
    const body = replyBody.trim();
    if (!body) return;
    onAddReply(selectedPin.id, body);
    setReplyBody("");
  }, [selectedPin, replyBody, onAddReply]);

  const canvasStyle: React.CSSProperties = {
    transform: `translate(${transform.panX}px, ${transform.panY}px) scale(${transform.zoom})`,
    transformOrigin: "0 0",
  };

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- 내부 컨트롤의 버블링 단축키(C/H/[/]/?) 위임 수신이며 입력창 포커스는 isEditableEventTarget으로 제외함
    <div
      className="manuscript-pin-feedback"
      data-testid="manuscript-pin-feedback"
      onKeyDown={handleContainerKeyDown}
    >
      <span className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </span>
      <div
        ref={viewerRef}
        className="manuscript-pin-viewer"
        data-placing={placing || undefined}
      >
        {imageSrc ? (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- role="application"인 팬/줌 캔버스: 클릭 배치·포인터 팬·화살표 키 패닝이 명시된 기능이며 aria-label에 안내됨
          <div
            ref={canvasRef}
            className="manuscript-pin-canvas"
            style={canvasStyle}
            onClick={handleCanvasClick}
            onPointerDown={handlePanStart}
            onPointerMove={handlePanMove}
            onPointerUp={handlePanEnd}
            onPointerCancel={handlePanEnd}
            onKeyDown={handleCanvasKeyDown}
            role="application"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 위와 동일: 키보드 포커스를 받아 화살표 키로 패닝할 수 있어야 함
            tabIndex={0}
            aria-label={bt(
              "원고 뷰어. 핀 꽂기 모드(C)에서 클릭하거나 Enter를 누르면 핀이 꽂혀요. 화살표 키로 화면 이동, [ 와 ] 키로 핀 순회, H 키로 핀 숨김 전환이 가능해요.",
              "Manuscript viewer. Click or press Enter in pin placement mode (C) to drop a pin. Arrow keys pan, [ and ] cycle pins, H hides pins.",
            )}
          >
            <img
              src={imageSrc}
              alt={imageAlt ?? bt("원고 이미지", "Manuscript image")}
              className="manuscript-pin-image"
              draggable={false}
            />
            {!pinsHidden &&
              visiblePins.map((pin) => (
                <button
                  key={pin.id}
                  type="button"
                  className="manuscript-pin"
                  data-pin-id={pin.id}
                  data-status={pin.status}
                  data-selected={pin.id === selectedId || undefined}
                  style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
                  aria-label={formatI18nTemplate(bt("핀 {v0}, {v1}, {v2}", "Pin {v0}, {v1}, {v2}"), { v0: pin.number, v1: String(manuscriptPinStatusLabel(bt, pin.status)), v2: pin.authorName })}
                  onClick={(event) => {
                    event.stopPropagation();
                    setSelectedId(pin.id);
                    setReplyBody("");
                  }}
                >
                  <span className="manuscript-pin-shape" aria-hidden="true">
                    <span className="manuscript-pin-number">{pin.number}</span>
                  </span>
                </button>
              ))}
            {draft && (
              <button
                type="button"
                className="manuscript-pin"
                data-status={composerUrgent ? "urgent" : "open"}
                data-just-placed="true"
                style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}
                aria-label={bt("새 핀 위치", "New pin position")}
                onClick={(event) => event.stopPropagation()}
              >
                <span className="manuscript-pin-shape" aria-hidden="true">
                  <span className="manuscript-pin-number">+</span>
                </span>
              </button>
            )}
            {draft && (
              <ManuscriptPinDraftPopover
                anchorX={draft.x}
                anchorY={draft.y}
                pinNumber={numberedPins.length + 1}
                authorName={currentActorName}
                createdAt={draft.createdAt}
                overlapWarning={overlapWarning}
                body={composerBody}
                urgent={composerUrgent}
                onBodyChange={setComposerBody}
                onUrgentChange={setComposerUrgent}
                onSubmit={submitDraft}
                onCancel={cancelDraft}
                mentionOptions={assigneeOptions}
                packetEvaluation={packetEvaluation}
              />
            )}
            {selectedPin && !draft && !pinsHidden && (
              <ManuscriptPinThreadPopover
                pin={selectedPin}
                anchorX={selectedPin.x}
                anchorY={selectedPin.y}
                currentActorId={currentActorId}
                replyBody={replyBody}
                onReplyBodyChange={setReplyBody}
                onSubmitReply={submitReply}
                onToggleResolve={onToggleResolve}
                onDeletePin={onDeletePin ? handleDeletePin : undefined}
                assigneeOptions={assigneeOptions}
                onAssign={onAssign}
                onClose={closeThread}
              />
            )}
          </div>
        ) : (
          <div className="manuscript-pin-empty">
            <img
              src={PIN_EMPTY_STATE_ART_SRC}
              width={560}
              height={560}
              alt=""
              aria-hidden="true"
              loading="lazy"
              decoding="async"
              className="manuscript-pin-empty-art"
            />
            <p className="manuscript-pin-empty-title">
              {bt("원고 이미지가 아직 없어요", "No manuscript image yet")}
            </p>
            <p className="manuscript-pin-empty-desc">
              {bt(
                "원고 이미지를 불러오면 핀을 꽂아 피드백을 시작할 수 있어요.",
                "Load a manuscript image to start dropping pins and leaving feedback.",
              )}
            </p>
          </div>
        )}

        {placing && !draft && (
          <div className="manuscript-pin-place-hint" aria-live="polite">
            <div className="manuscript-pin-place-hint-card">
              <span>{bt("원고에서 피드백할 위치를 클릭하세요", "Click where you want feedback on the manuscript")}</span>
              {pinGuidanceBeforePlacement && (
                <span className="manuscript-pin-place-hint-guidance">
                  {bt(pinGuidanceBeforePlacement.ko, pinGuidanceBeforePlacement.en)}
                </span>
              )}
              {numberedPins.length === 0 && <ManuscriptPinPlacementGuideArt />}
            </div>
          </div>
        )}

        <div className="manuscript-pin-toolbar">
          <button
            type="button"
            className="manuscript-pin-tool-btn"
            data-active={placing || undefined}
            disabled={!imageSrc}
            onClick={() => {
              setPinsHidden(false);
              setPlacing((prev) => !prev);
              setDraft(null);
              setSelectedId(null);
            }}
            aria-pressed={placing}
            aria-keyshortcuts="C"
            title={bt("핀 꽂기 모드 (단축키 C)", "Place pin mode (Shortcut C)")}
          >
            📌 {placing ? bt("취소", "Cancel") : bt("핀 꽂기", "Place pin")}
          </button>
          <button
            type="button"
            className="manuscript-pin-tool-btn"
            data-testid="manuscript-pin-toggle-visibility"
            data-active={pinsHidden || undefined}
            disabled={!imageSrc || numberedPins.length === 0}
            onClick={() => setPinsHidden((prev) => !prev)}
            aria-pressed={pinsHidden}
            aria-keyshortcuts="H"
            title={bt("핀 일시 숨기고 원본 확인 (단축키 H)", "Temporarily hide pins to inspect artwork (Shortcut H)")}
          >
            {pinsHidden ? bt("핀 보기", "Show pins") : bt("핀 숨기기", "Hide pins")}
          </button>
          <button
            type="button"
            className="manuscript-pin-tool-btn"
            ref={shortcutsButtonRef}
            data-testid="manuscript-pin-shortcuts-btn"
            data-active={shortcutsOpen || undefined}
            onClick={() => setShortcutsOpen((prev) => !prev)}
            aria-expanded={shortcutsOpen}
            aria-label={bt("단축키 안내", "Keyboard shortcuts")}
            title={bt("단축키 안내 (?)", "Keyboard shortcuts (?)")}
          >
            ?
          </button>
        </div>

        {shortcutsOpen && (
          <div
            role="dialog"
            aria-label={bt("원고 검수 단축키 안내", "Manuscript review keyboard shortcuts")}
            data-testid="manuscript-pin-shortcuts-popover"
            className="absolute left-3 top-16 z-30 max-w-xs rounded-xl border border-line bg-panel/95 p-3 text-xs text-fg shadow-lg"
          >
            <div className="flex items-center justify-between gap-2 font-bold">
              <span>{bt("검수 단축키", "Review shortcuts")}</span>
              <button
                type="button"
                onClick={() => {
                  setShortcutsOpen(false);
                  requestAnimationFrame(() => shortcutsButtonRef.current?.focus());
                }}
                aria-label={bt("단축키 안내 닫기", "Close shortcuts")}
                className="px-1.5 py-0.5 text-fg-3 hover:text-fg"
              >
                ×
              </button>
            </div>
            <ul className="mt-2 space-y-1 text-fg-2">
              <li><kbd className="font-mono font-bold text-fg">C</kbd> · {bt("핀 꽂기 모드 전환", "Toggle pin placement")}</li>
              <li><kbd className="font-mono font-bold text-fg">Enter</kbd> · {bt("배치 모드에서 화면 가운데 핀 꽂기", "Drop a pin at view center in placement mode")}</li>
              <li><kbd className="font-mono font-bold text-fg">[ / ]</kbd> ({bt("또는", "or")} <kbd className="font-mono font-bold text-fg">K / J</kbd>) · {bt("이전/다음 핀으로 이동", "Previous / next pin")}</li>
              <li><kbd className="font-mono font-bold text-fg">H</kbd> · {bt("핀 숨기고 원본 작화 확인", "Hide pins to inspect clean art")}</li>
              <li><kbd className="font-mono font-bold text-fg">⌘/Ctrl+Enter</kbd> · {bt("코멘트·답글 바로 등록", "Submit comment or reply")}</li>
              <li><kbd className="font-mono font-bold text-fg">Esc</kbd> · {bt("멘션 후보 또는 팝오버 닫기", "Close mentions or popover")}</li>
            </ul>
          </div>
        )}

        <div className="manuscript-pin-zoom" role="group" aria-label={bt("줌", "Zoom")}>
          <button type="button" onClick={() => zoomAt(transform.zoom - 0.4)} aria-label={bt("축소", "Zoom out")} disabled={transform.zoom <= MIN_ZOOM}>−</button>
          <button type="button" onClick={() => setTransform({ zoom: 1, panX: 0, panY: 0 })} aria-label={bt("원래대로", "Reset")}>⟲</button>
          <button type="button" onClick={() => zoomAt(transform.zoom + 0.4)} aria-label={bt("확대", "Zoom in")} disabled={transform.zoom >= MAX_ZOOM}>+</button>
        </div>
      </div>

      <ManuscriptPinSidebar
        pins={sidebarPins}
        openCount={openCount}
        unreadCount={unreadCount}
        currentActorId={currentActorId}
        selectedId={selectedId}
        filter={filter}
        onFilterChange={setFilter}
        onSelectPin={flyToPin}
        onStepPin={handleStepPin}
        onCopySummary={handleCopySummary}
        copiedSummary={copiedSummary}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* StudioCommentsPanel 브리지                                          */
/* ------------------------------------------------------------------ */

export {
  ManuscriptPinFeedbackBridge,
  type ManuscriptPinFeedbackBridgeProps,
} from "./ManuscriptPinFeedbackBridge";

export type {
  ManuscriptPinAssigneeOption,
  ManuscriptPinFeedbackPin,
  ManuscriptPinFeedbackReply,
  ManuscriptPinFilter as ManuscriptPinFeedbackFilter,
  ManuscriptPinStatus as ManuscriptPinFeedbackStatus,
  ManuscriptPinViewTransform as ManuscriptPinFeedbackViewTransform,
};
