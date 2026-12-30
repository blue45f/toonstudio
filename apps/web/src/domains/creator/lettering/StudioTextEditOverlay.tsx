import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Maximize2,
  MoveVertical,
  X,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import {
  BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
  bubbleHorizontalPadding,
  bubbleTextBoxHeight,
  bubbleTextBoxWidth,
  bubbleVerticalPadding,
  createCanvasBubbleTextMeasurer,
  fitBubbleFontSize,
  measureBubbleTextBlock,
  resolveBubbleFontSize,
} from "./studio-bubble-text-fit";
import { bubbleBoxBeforeRatio } from "./studio-bubble-glyph-ratio";

import type {
  StudioNodeLike,
  StudioReadonlyRef,
} from "../canvas/studio-stage-handle-types";
import type { El } from "../studio-element-model";

import { buttonClass } from "@/shared/components/ui/button-utils";

import "./studio-lettering-edit.css";

const OVERLAY_BUBBLE_TEXT_MEASURER = createCanvasBubbleTextMeasurer();

type EditableEl = Extract<El, { type: "text" | "bubble" | "sticker" }>;

function LetteringFormatIndicators({
  align,
  vertical,
  autoShrinkText,
}: {
  readonly align: string;
  readonly vertical: boolean;
  readonly autoShrinkText: boolean;
}) {
  const bt = useBilingual("studio.letteringEdit");
  const Alignment = align === "right" ? AlignRight : align === "left" ? AlignLeft : AlignCenter;
  const alignment = align === "right" ? bt("오른쪽 정렬", "Right")
    : align === "left" ? bt("왼쪽 정렬", "Left") : bt("가운데 정렬", "Centered");
  const direction = vertical ? bt("세로쓰기", "Vertical") : bt("가로쓰기", "Horizontal");
  const fit = autoShrinkText ? bt("자동 맞춤", "Auto-fit") : bt("기본 크기", "Original size");
  return (
    <span className="lettering-indicators" role="img" aria-label={[alignment, direction, fit].join(", ")}>
      <Alignment size={16} aria-hidden />
      {vertical && <MoveVertical size={16} aria-hidden />}
      {autoShrinkText && <Maximize2 size={16} aria-hidden />}
      <span>{autoShrinkText ? fit : direction}</span>
    </span>
  );
}

function editableElement(el: El | undefined): EditableEl | null {
  return el && (el.type === "text" || el.type === "bubble" || el.type === "sticker") ? el : null;
}

interface StudioOverlayMatrixTransformLike {
  getMatrix(): readonly number[];
}

interface StudioOverlayContainerNodeLike extends StudioNodeLike {
  findOne?(selector: string): unknown;
  find?(selector: string): readonly unknown[];
}

interface StudioOverlayTextNodeLike extends StudioNodeLike {
  getAbsoluteTransform(): StudioOverlayMatrixTransformLike;
  text(): string;
  text(value: string): unknown;
  fontFamily(): string;
  fontStyle(): string;
  fontSize(): number;
  fontSize(value: number): unknown;
  lineHeight(): number;
  letterSpacing(): number;
  align(): string;
  verticalAlign?(): string;
  readonly textArr?: readonly unknown[];
  fill(): unknown;
}

interface StudioTextEditOverlayProps {
  elementId: string;
  elementById: Map<string, El>;
  nodeRefsRef: StudioReadonlyRef<Readonly<Record<string, StudioNodeLike | null>>>;
  effScale: number;
  /**
   * Where the Stage's local origin sits inside the document box, in CSS pixels.
   *
   * Normally zero. When the adaptive viewport clip is armed the Stage covers only a scrolled
   * window of the document, so `getAbsoluteTransform()` returns Stage-local coordinates that are
   * short by exactly this offset — while this overlay is a child of the document-sized zoom host.
   * Adding it back keeps the caret on the glyphs at every magnification.
   */
  stageOriginOffsetX: number;
  stageOriginOffsetY: number;
  onCommit: (value: string) => void;
  onCancel: () => void;
}

interface OverlayVisual {
  readonly textTop: number;
  matrix: readonly [number, number, number, number, number, number];
  width: number;
  height: number;
  fontFamily: string;
  fontStyle: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  align: string;
  fill: string;
}

interface OverlaySnapshot {
  text: string;
  fontSize: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 편집 대상 요소의 실제 표시 Text 노드를 찾는다. text/sticker는 nodeRefsRef 가 Text 노드 자체를
 * 가리키지만(렌더 코드의 ref={setRef}가 KText에 직접 달림), bubble은 Group을 가리키므로 그 안의
 * Text 하나를 한 번만 찾아 캐시한다(bubble Group 자식은 Path(들)·Text·선택 시 KCircle 뿐이라
 * findOne("Text")로 항상 유일하게 잡힌다).
 */
function isOverlayTextNode(node: unknown): node is StudioOverlayTextNodeLike {
  if (!node || typeof node !== "object") return false;
  const candidate = node as Partial<StudioOverlayTextNodeLike>;
  return (
    typeof candidate.getAbsoluteTransform === "function"
    && typeof candidate.text === "function"
    && typeof candidate.fontSize === "function"
    // 곡선을 따라 그리는 노드에는 행간이 없다.
    && typeof candidate.lineHeight === "function"
  );
}

function resolveOverlayTextNode(
  el: EditableEl,
  raw: StudioNodeLike | null | undefined,
): StudioOverlayTextNodeLike | null {
  if (!raw) return null;
  if (el.type === "bubble") {
    const group = raw as StudioOverlayContainerNodeLike;
    const found = typeof group.findOne === "function" ? group.findOne("Text") : null;
    return isOverlayTextNode(found) ? found : null;
  }
  if (isOverlayTextNode(raw)) return raw;
  // 배경 상자나 비율이 있는 글자는 상자와 함께 묶여 있다. 여러 조각으로 나눠 그린 글자는 한 줄 입력으로 고칠 수 없다.
  const inside = (raw as StudioOverlayContainerNodeLike).find?.("Text") ?? [];
  return inside.length === 1 && isOverlayTextNode(inside[0]) ? inside[0] : null;
}

function readOverlayVisual(textNode: StudioOverlayTextNodeLike): OverlayVisual {
  const m = textNode.getAbsoluteTransform().getMatrix();
  // 커서도 실제 원고와 같은 줄 수만큼 가운데에 놓는다. 빈 풍선은 첫 줄이 들어갈 자리다.
  const lines = Math.max(1, textNode.textArr?.length ?? 1);
  const free = Math.max(0, textNode.height() - lines * textNode.lineHeight() * textNode.fontSize());
  const placement = textNode.verticalAlign?.();
  return {
    textTop: placement === "middle" ? free / 2 : placement === "bottom" ? free : 0,
    matrix: [m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!],
    width: textNode.width(),
    height: textNode.height(),
    fontFamily: textNode.fontFamily(),
    fontStyle: textNode.fontStyle(),
    fontSize: textNode.fontSize(),
    lineHeight: textNode.lineHeight(),
    letterSpacing: textNode.letterSpacing(),
    align: textNode.align(),
    fill: typeof textNode.fill() === "string" ? (textNode.fill() as string) : "#111111",
  };
}

/**
 * 텍스트/말풍선/스티커 편집을 위한 캔버스 고정 오버레이 — 기존 중앙 모달(폰트 무관 textarea, 캔버스
 * 미동기화)을 대체한다. 실제 시각 피드백은 아래 Konva 노드를 타이핑마다 그대로 mutate해서 만든다
 * (textNode.text(value) 등, react-konva의 selected prop 대비 diff와는 별개 경로 — el.text 자체는
 * 커밋 전까지 안 바뀌므로 다음 무관 렌더가 이 mutation을 되돌리지 않는다. 이 파일이 언마운트되며
 * 원상복구하거나, 커밋 시 patchEl이 동일한 최종값으로 다시 설정해 덮어쓴다). textarea 자신은 텍스트를
 * 투명하게 그려 caret만 보이게 하고(color:transparent, caretColor는 실제 글자색) 입력 서페이스로만
 * 쓴다 — 폰트 지표를 픽셀 단위로 맞출 필요 없이 항상 Konva 렌더가 유일한 진짜 화면이 된다.
 */
export default function StudioTextEditOverlay({
  elementId,
  elementById,
  nodeRefsRef,
  effScale,
  stageOriginOffsetX,
  stageOriginOffsetY,
  onCommit,
  onCancel,
}: StudioTextEditOverlayProps) {
  const bt = useBilingual("studio.letteringEdit");
  const barRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const el = editableElement(elementById.get(elementId));
  const textNodeRef = useRef<StudioOverlayTextNodeLike | null>(null);
  const originalRef = useRef<OverlaySnapshot | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const initialSelectionElementIdRef = useRef<string | null>(null);
  const committedRef = useRef(false);
  const cancelledRef = useRef(false);
  const [value, setValue] = useState(el?.text ?? "");
  const [visual, setVisual] = useState<OverlayVisual | null>(null);
  const [viewportHost, setViewportHost] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!el) return;
    const raw = nodeRefsRef.current[elementId];
    const textNode = resolveOverlayTextNode(el, raw);
    textNodeRef.current = textNode;
    if (!textNode) return;
    // 최초 원본은 이 keyed 편집 세션에서 한 번만 캡처한다. 줌/무관 렌더 때 현재 live draft를
    // 다시 원본으로 덮으면 이후 Esc가 편집 전 상태로 돌아가지 못한다.
    if (!originalRef.current) {
      committedRef.current = false;
      cancelledRef.current = false;
      originalRef.current = {
        text: textNode.text(),
        fontSize: textNode.fontSize(),
        x: textNode.x(),
        y: textNode.y(),
        width: textNode.width(),
        height: textNode.height(),
      };
    }
    setVisual(readOverlayVisual(textNode));
    // effScale은 discrete 줌 변경(버튼/단축키로 커밋된 값)에 반응해 위치를 다시 계산하기 위한
    // 의존성이다 — 제스처 중 임시 CSS transform은 zoomHostRef의 자식이라 자동으로 상속돼(추가
    // 코드 불필요) 여기서 따로 다룰 필요가 없다.
  }, [el, elementId, nodeRefsRef, effScale]);

  useLayoutEffect(() => {
    if (!visual) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    setViewportHost(textarea.closest<HTMLElement>("[data-studio-canvas-viewport]"));
    if (initialSelectionElementIdRef.current === elementId) return;
    initialSelectionElementIdRef.current = elementId;
    textarea.focus({ preventScroll: true });
    textarea.select();
  }, [elementId, visual]);

  useLayoutEffect(() => () => {
    // 언마운트 시 라이브 mutation을 원상복구한다. 커밋 경로도 곧바로 patchEl이 최종 값으로
    // 다시 설정하므로 무해한 통과점이지만, 취소 경로에서는 이게 실질적인 복구다 — committedRef로
    // 커밋 여부와 무관하게 항상 시도해도 안전하지만, 커밋 시엔 되돌렸다 바로 덮어써지는 프레임 하나
    // 낭비를 피하려고 커밋되지 않았을 때만 되돌린다.
    const textNode = textNodeRef.current;
    const original = originalRef.current;
    if (!committedRef.current && textNode && original) {
      textNode.text(original.text);
      textNode.fontSize(original.fontSize);
      textNode.x(original.x);
      textNode.y(original.y);
      textNode.width(original.width);
      textNode.height(original.height);
      textNode.getLayer()?.batchDraw();
    }
  }, []);

  if (!el || !visual) {
    return null;
  }

  function applyLiveValue(nextValue: string): void {
    const textNode = textNodeRef.current;
    if (!textNode || !el || el.type === "sticker") {
      textNode?.text(nextValue);
      textNode?.getLayer()?.batchDraw();
      if (textNode) setVisual(readOverlayVisual(textNode));
      return;
    }
    textNode.text(nextValue);
    // 세로쓰기 말풍선은 이 인라인 오버레이가 아니라 폴백 모달로 열린다(하단 주석 참고). 혹시
    // 열리더라도 열 조판 노드를 가로 상자 공식으로 건드리지 않도록 기하 갱신은 건너뛴다.
    if (el.type === "bubble" && !el.vertical) {
      // 타이핑 중에도 커밋 후와 **같은 공식**으로 상자를 다시 잡는다. 예전에는 autoShrinkText가
      // 켜졌을 때만 재계산해, 기본(꺼짐) 모드에서는 첫 상자 크기 그대로 굳었다 — Konva.Text 는
      // 고정 height 를 넘는 줄을 경고 없이 버리므로 103자 대사에서 49자가 조용히 사라졌다.
      const maxFontSize = resolveBubbleFontSize(el.fontSize);
      const lineHeight = textNode.lineHeight();
      const letterSpacing = textNode.letterSpacing();
      const fontFamily = textNode.fontFamily();
      const fontStyle = textNode.fontStyle();
      const fontSize = el.autoShrinkText
        ? fitBubbleFontSize(
            {
              text: nextValue,
              ...bubbleBoxBeforeRatio(el, maxFontSize),
              maxFontSize,
              minFontSize: el.autoShrinkMinFontSize ?? BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
              fontFamily,
              fontStyle,
              lineHeight,
              letterSpacing,
            },
            OVERLAY_BUBBLE_TEXT_MEASURER
          ).fontSize
        : maxFontSize;
      const hPad = bubbleHorizontalPadding(fontSize);
      const { top } = bubbleVerticalPadding(fontSize);
      const room = bubbleBoxBeforeRatio(el, fontSize);
      const boxHeight = bubbleTextBoxHeight(room.boxHeight, fontSize);
      // "크기 고정"(autoShrinkText)은 상자를 넘지 않겠다고 사용자가 고른 모드라 그대로 두고,
      // 기본 모드에서는 실제 필요한 블록 높이만큼 페인트 상자를 넓혀 절단을 막는다(중심 보정
      // 포함 — StudioKonvaBubbleNode 의 textPaintHeight/textPaintY 와 같은 계산이다).
      const paintHeight = el.autoShrinkText
        ? boxHeight
        : Math.max(
            boxHeight,
            Math.ceil(
              measureBubbleTextBlock(
                {
                  text: nextValue,
                  boxWidth: room.boxWidth,
                  fontSize,
                  fontFamily,
                  fontStyle,
                  lineHeight,
                  letterSpacing,
                },
                OVERLAY_BUBBLE_TEXT_MEASURER
              ).blockHeight
            )
          );
      textNode.fontSize(fontSize);
      textNode.x(hPad);
      textNode.y(top - (paintHeight - boxHeight) / 2);
      textNode.width(bubbleTextBoxWidth(room.boxWidth, fontSize));
      textNode.height(paintHeight);
    }
    textNode.getLayer()?.batchDraw();
    setVisual(readOverlayVisual(textNode));
  }

  function commit(): void {
    if (committedRef.current || cancelledRef.current) return;
    committedRef.current = true;
    onCommit(value);
  }

  function cancel(): void {
    if (committedRef.current || cancelledRef.current) return;
    cancelledRef.current = true;
    onCancel();
  }

  // Stage-local -> document-CSS. `stageOriginOffset*` is 0 unless the viewport clip is armed.
  const [a, b, c, d, stageLocalE, stageLocalF] = visual.matrix;
  const e = stageLocalE + stageOriginOffsetX;
  const f = stageLocalF + stageOriginOffsetY;

  const modifier = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
  function finishOutside(next: EventTarget | null) {
    if (next instanceof Node && (barRef.current?.contains(next) || next === textareaRef.current)) return;
    commit();
  }

  function handleControlKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    } else if (event.key === "Tab" && event.shiftKey && event.currentTarget === cancelRef.current) {
      event.preventDefault();
      textareaRef.current?.focus({ preventScroll: true });
    }
  }

  const shortcutGuideBar = (
    <div
      ref={barRef}
      role="region"
      aria-label={bt("텍스트 편집 단축키 및 완료 안내", "Text editing controls and shortcuts")}
      data-studio-text-edit-shortcut-guide="true"
      data-studio-shortcut-boundary="true"
      className="lettering-edit-bar"
      onPointerDown={(event) => { if (event.button === 0) event.preventDefault(); }}
      onBlur={(event) => finishOutside(event.relatedTarget)}
    >
      <strong>{el.type === "bubble" ? bt("대사", "Dialogue") : bt("글자", "Text")}</strong>
      <LetteringFormatIndicators
        align={visual.align}
        vertical={Boolean("vertical" in el && el.vertical)}
        autoShrinkText={Boolean("autoShrinkText" in el && el.autoShrinkText)}
      />
      <span className="lettering-keys">
        {bt("단일 키", "Keys")} <kbd>B·V·Space</kbd> {bt("입력", "type")} · <kbd>Enter</kbd> {bt("줄바꿈", "new line")}
      </span>
      <button ref={cancelRef} type="button" data-testid="studio-text-edit-cancel"
        aria-label={bt("취소 (Esc)", "Cancel (Esc)")} aria-keyshortcuts="Escape"
        onKeyDown={handleControlKey}
        onClick={cancel} className={buttonClass({ size: "sm", variant: "quiet" })}>
        <X size={16} aria-hidden /> {bt("취소", "Cancel")} <kbd>Esc</kbd>
      </button>
      <button type="button" data-testid="studio-text-edit-commit"
        aria-keyshortcuts="Control+Enter Meta+Enter"
        onKeyDown={handleControlKey}
        onClick={commit} className={buttonClass({ size: "sm", variant: "solid" })}>
        <Check size={16} aria-hidden /> {bt("완료", "Done")} <kbd>{modifier}Enter</kbd>
      </button>
    </div>
  );

  return (
    <>
      <textarea
        ref={textareaRef}
        // eslint-disable-next-line jsx-a11y/no-autofocus -- 더블클릭/더블탭으로만 열리는 인라인 편집 서페이스이며, 열릴 때 바로 타이핑 가능해야 하는 것이 올바른 동작이다
        autoFocus
        aria-label={el.type === "bubble" ? bt("말풍선 대사 편집", "Edit dialogue") : bt("캔버스 글자 편집", "Edit canvas text")}
        data-studio-text-overlay="true"
        aria-keyshortcuts="Control+Enter Meta+Enter Escape"
        spellCheck
        value={value}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          applyLiveValue(next);
        }}
        onKeyDown={(event) => {
          // Safari/WebKit은 한글 IME 확정 keydown에서 isComposing=false와 legacy 229를 함께
          // 보낼 수 있다. 이 순간 편집면을 커밋·언마운트하면 마지막 음절이 유실된다.
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === "Tab" && !event.shiftKey) {
            event.preventDefault();
            cancelRef.current?.focus({ preventScroll: true });
          } else if (event.key === "Escape") {
            event.preventDefault();
            cancel();
          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            commit();
          }
        }}
        onBlur={(event) => finishOutside(event.relatedTarget)}
        className="absolute left-0 top-0 resize-none overflow-hidden border-0 bg-transparent p-0 outline-none"
        style={{
          width: visual.width,
          height: visual.height,
          paddingTop: visual.textTop,
          transform: `matrix(${a}, ${b}, ${c}, ${d}, ${e}, ${f})`,
          transformOrigin: "0 0",
          color: "transparent",
          backgroundColor: "transparent",
          caretColor: visual.fill,
          fontFamily: visual.fontFamily,
          fontWeight: visual.fontStyle.includes("bold") ? 700 : 400,
          fontStyle: visual.fontStyle.includes("italic") ? "italic" : "normal",
          fontSize: visual.fontSize,
          lineHeight: visual.lineHeight,
          letterSpacing: visual.letterSpacing,
          textAlign: visual.align as "left" | "center" | "right",
          whiteSpace: "pre-wrap",
          zIndex: 30,
        }}
      />
      {viewportHost ? createPortal(shortcutGuideBar, viewportHost) : shortcutGuideBar}
    </>
  );
}

interface StudioTextEditFallbackModalProps {
  elementId: string;
  pendingText?: import("../studio-element-model").TextEl;
  elementById: Map<string, El>;
  onCommit: (value: string) => string | void;
  onCancel: () => void;
}

/**
 * StudioTextEditOverlay 가 안전하게 다룰 수 없는 두 경우만을 위한 예전 중앙 모달 폴백: 좌우
 * 미리보기 반전(canvasFlipH — Stage 자체에 음수 scaleX가 baked-in 되어, 오버레이 DOM에 그대로
 * 적용하면 실제 글자가 거울상으로 보인다)과 세로쓰기(el.vertical — 열 조판은 단일 Text 노드가
 * 아니라 열별 노드 묶음이라 인라인 캐럿 오버레이가 붙을 단일 글자면이 없다). 두 경우 모두
 * 흔치 않고(반전은 임시 미리보기 토글, 세로쓰기는 소수 요소), 캔버스 실시간 동기화 없이 커밋
 * 시점에만 반영되는 예전 동작으로 되돌아가는 것으로 충분한 v1 범위다.
 *
 * 한글 IME 가드는 인라인 오버레이와 **반드시 같아야 한다** — 조합 중 Escape 를 그대로 닫기로
 * 흘리면 입력 전체가 사라진다(2026-08 감사에서 이 모달에만 가드가 없었다).
 */
export function StudioTextEditFallbackModal({
  elementId,
  elementById,
  pendingText,
  onCommit,
  onCancel,
}: StudioTextEditFallbackModalProps) {
  const bt = useBilingual("studio.letteringEdit");
  const [insertError, setInsertError] = useState("");
  const el = pendingText ?? editableElement(elementById.get(elementId));
  const [value, setValue] = useState(pendingText ? "" : el?.text ?? "");
  const insertDialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = insertDialog.current;
    if (!node || node.open) return;
    if (typeof node.showModal === "function") node.showModal();
    else node.setAttribute("open", "");
    return () => { if (node.open && typeof node.close === "function") node.close(); };
  }, []);
  const canApply = !pendingText || Boolean(value.trim());

  const apply = () => {
    if (!canApply) return;
    const error = onCommit(value);
    if (pendingText && typeof error === "string") setInsertError(error);
  };
  if (!el) return null;

  const form = (
      <div className="w-full max-w-sm rounded-2xl border border-line bg-panel p-4">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-fg">{pendingText ? bt("새 글자", "Add text") : bt("텍스트 편집", "Edit text")}</p>
          <LetteringFormatIndicators
            align={"align" in el && typeof el.align === "string" ? el.align : "center"}
            vertical={Boolean("vertical" in el && el.vertical)}
            autoShrinkText={Boolean("autoShrinkText" in el && el.autoShrinkText)}
          />
        </div>
        <p className="mb-2 text-xs text-fg-3">
          단일 키(B·V·Space 등)는 글자로 입력 · Enter 줄바꿈 · 완료 ⌘Enter · 취소 Esc
        </p>
        <textarea
          // eslint-disable-next-line jsx-a11y/no-autofocus -- 더블클릭/더블탭으로만 열리는 모달이며, 열릴 때 입력란에 포커스를 주는 것이 올바른 모달 a11y 패턴
          autoFocus
          spellCheck
          aria-label={pendingText ? bt("새 글자 내용", "New text") : bt("글자 내용", "Text")}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            // 인라인 오버레이와 **같은** IME 가드. 이게 없으면 한글 조합 중 누른 Escape 가
            // "조합 취소"가 아니라 모달 닫기로 흘러가 입력 전체가 사라진다(측정된 결함).
            // Safari/WebKit 은 확정 keydown 에서 isComposing=false 와 legacy 229 를 함께 보낸다.
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
              if (pendingText && event.key === "Escape") event.preventDefault();
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              apply();
            }
          }}
          rows={3}
          className="w-full resize-none rounded-lg border border-line bg-card p-2 text-sm text-fg outline-none focus:border-accent"
        />
        {insertError && <p role="alert" className="mt-2 text-sm text-fg">{insertError}</p>}
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={`${buttonClass({ size: "sm", variant: "quiet" })} inline-flex items-center gap-1 min-h-11`}>
            <X className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{bt("취소", "Cancel")}</span>
          </button>
          <button
            type="button"
            disabled={!canApply}
            onClick={apply}
            className={`${buttonClass({ size: "sm", variant: "solid" })} inline-flex items-center gap-1 min-h-11`}
          >
            <Check className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{pendingText ? bt("원고에 추가", "Add to manuscript") : bt("적용", "Apply")}</span>
          </button>
        </div>
      </div>
  );
  if (pendingText) return <dialog ref={insertDialog} aria-label={bt("새 글자", "Add text")} data-studio-shortcut-boundary="true"
    className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-2xl border-0 bg-panel p-0 text-fg backdrop:bg-scrim/40"
    onCancel={event => { event.preventDefault(); onCancel(); }}>{form}</dialog>;
  return <div className="absolute inset-0 z-30 flex items-center justify-center bg-scrim/40 p-6">{form}</div>;
}
