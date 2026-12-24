import { useEffect, useRef, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_GLYPH_OFFSET_LIMIT } from "./studio-glyph-offset";
import { formatStudioTextPart, moveStudioTextPart, readStudioTextPart, wholeLetters, type StudioTextPart, type StudioTextPartLook } from "./studio-text-part-format";
import { isFlatTextPath, normalizeTextPath } from "./studio-text-path";
import { StudioInspectorFold, StudioInspectorFoldRow, StudioInspectorFoldSlider } from "./StudioInspectorFold";

import type { BubbleEl, TextEl } from "../studio-element-model";

type PartPatch = Pick<TextEl, "rangeFormats" | "glyphOffsets">;

function drawsLettersApart(el: TextEl | BubbleEl): boolean {
  if (el.vertical) return false;
  if (el.type === "bubble") return true;
  return !el.flowInsideCircle && !el.flowInsideTriangle && !el.flowShapeId && (!el.textPath || isFlatTextPath(normalizeTextPath(el.textPath)));
}

/**
 * 글자를 고르기만 하는 칸. `readOnly`면 Chrome이 화살표 키로 고르지 못하게 하므로, 고칠 수 있는 칸으로 두고 입력을 막는다.
 */
function LetterPicker({ text, label, onPick }: { readonly text: string; readonly label: string; readonly onPick: (part: StudioTextPart) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const area = box.current;
    const keep = (event: Event) => event.preventDefault();
    area?.addEventListener("beforeinput", keep);
    return () => area?.removeEventListener("beforeinput", keep);
  }, []);
  return (
    <textarea
      ref={box} rows={3} value={text} onChange={() => undefined} inputMode="none" aria-readonly="true" aria-label={label}
      data-inspector-priority="advanced" data-inspector-control-id="typography.part.pick"
      onSelect={({ currentTarget }) => onPick({ start: currentTarget.selectionStart, end: currentTarget.selectionEnd })}
      className="mt-1 w-full resize-y rounded-lg border border-line bg-card px-2 py-1.5 text-sm text-fg"
    />
  );
}

/** 글에서 끌어 고른 글자만 크기·색·굵기를 바꾸거나 옮긴다. 요소가 바뀌면 `key`로 새로 연다. */
export function StudioTextPartControls({ el, onChange }: { readonly el: TextEl | BubbleEl; readonly onChange: (patch: PartPatch) => void }) {
  const bt = useBilingual("studio.textPart");
  const [picked, setPicked] = useState<StudioTextPart>({ start: 0, end: 0 });
  const title = bt("고른 글자만 꾸미기", "Style selected letters");
  if (!drawsLettersApart(el)) {
    return (
      <StudioInspectorFold title={title}>
        <p className="mt-1 text-xs text-fg-3">
          {bt("세로쓰기, 곡선, 도형 안에 흘린 글은 글자마다 다르게 꾸밀 수 없어요.", "Vertical, curved and shape-filling text can't be styled letter by letter.")}
        </p>
      </StudioInspectorFold>
    );
  }

  const baseSize = el.fontSize ?? 24;
  const source = {
    text: el.text, fontSize: baseSize, fontStyle: el.fontStyle ?? "bold" as const,
    rangeFormats: el.rangeFormats, glyphOffsets: el.type === "text" ? el.glyphOffsets : undefined,
  };
  const part = wholeLetters(el.text, picked);
  const now = part && readStudioTextPart(source, part);
  const mixed = bt("섞임", "Mixed");
  const look = (change: StudioTextPartLook) => part && onChange({ rangeFormats: formatStudioTextPart(source, part, change) });
  const move = (change: { dx?: number; dy?: number }) => part && onChange({ glyphOffsets: moveStudioTextPart(source, part, change) });
  const bold = !!now?.fontStyle?.includes("bold"), italic = !!now?.fontStyle?.includes("italic");
  const style = (nextBold: boolean, nextItalic: boolean) => look({
    fontStyle: nextBold ? (nextItalic ? "bold italic" : "bold") : nextItalic ? "italic" : "normal",
  });
  const toggle = (name: string, on: boolean, controlId: string, onClick: () => void) => (
    <button
      type="button" aria-pressed={on} onClick={onClick} className={buttonClass({ size: "sm", variant: on ? "outline" : "quiet" })}
      data-inspector-priority="advanced" data-inspector-control-id={controlId}
    >
      {name}
    </button>
  );
  const moveSlider = (axis: "dx" | "dy", label: string, name: string) => (
    <StudioInspectorFoldSlider
      label={label} name={name} min={-STUDIO_GLYPH_OFFSET_LIMIT} max={STUDIO_GLYPH_OFFSET_LIMIT} step={1} value={now?.[axis] ?? 0}
      shown={now?.[axis] == null ? mixed : `${now[axis]}px`} controlId={`typography.part.${axis}`} onChange={(value) => move({ [axis]: value })}
    />
  );
  return (
    <StudioInspectorFold title={title}>
      <LetterPicker text={el.text} label={bt("꾸밀 글자 고르기", "Select the letters to style")} onPick={setPicked} />
      <p className="mt-1 text-xs text-fg-3" aria-live="polite">
        {part
          ? bt("고른 글자: “{letters}”", "Selected: “{letters}”").replace("{letters}", () => el.text.slice(part.start, part.end))
          : bt("꾸밀 글자를 끌거나 Shift와 화살표 키로 고르세요.", "Drag across the letters you want to style, or press Shift with the arrow keys.")}
      </p>
      {part && now ? (
        <div className="mt-2 space-y-2">
          <StudioInspectorFoldSlider
            label={bt("크기", "Size")} name={bt("고른 글자 크기", "Size of the selected letters")} min={50} max={300} step={5}
            value={Math.round(((now.fontSize ?? baseSize) / baseSize) * 100)} controlId="typography.part.size"
            shown={now.fontSize === null ? mixed : `${Math.round((now.fontSize / baseSize) * 100)}%`}
            onChange={(percent) => look({ fontSize: Math.round((baseSize * percent) / 10) / 10 })}
          />
          <StudioInspectorFoldRow label={bt("색", "Colour")}>
            <span className="flex items-center gap-2">
              {now.textColor === null ? <span className="text-fg-3">{mixed}</span> : null}
              <input
                type="color" aria-label={bt("고른 글자 색", "Colour of the selected letters")} value={now.textColor ?? (el.type === "text" ? el.fill : el.textFill)}
                data-inspector-priority="advanced" data-inspector-control-id="typography.part.color"
                onChange={(event) => look({ textColor: event.currentTarget.value })}
                className="h-7 w-7 cursor-pointer rounded border border-line bg-transparent"
              />
            </span>
          </StudioInspectorFoldRow>
          <div className="flex gap-1.5">
            {toggle(bt("굵게", "Bold"), bold, "typography.part.bold", () => style(!bold, italic))}
            {toggle(bt("기울임", "Italic"), italic, "typography.part.italic", () => style(bold, !italic))}
          </div>
          {el.type === "text" ? (
            <>
              {moveSlider("dx", bt("좌우로 옮기기", "Move sideways"), bt("고른 글자 좌우로 옮기기", "Move the selected letters sideways"))}
              {moveSlider("dy", bt("위아래로 옮기기", "Move up or down"), bt("고른 글자 위아래로 옮기기", "Move the selected letters up or down"))}
            </>
          ) : null}
          <button
            type="button" className={buttonClass({ size: "sm", variant: "quiet" })}
            data-inspector-priority="advanced" data-inspector-control-id="typography.part.reset"
            onClick={() => onChange({
              rangeFormats: formatStudioTextPart(source, part, null),
              ...(el.type === "text" ? { glyphOffsets: moveStudioTextPart(source, part, { dx: 0, dy: 0 }) } : {}),
            })}
          >
            {bt("고른 글자 원래대로", "Reset the selected letters")}
          </button>
        </div>
      ) : null}
    </StudioInspectorFold>
  );
}
