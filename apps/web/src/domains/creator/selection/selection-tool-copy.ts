/** 픽셀 선택 도구·방식·도움말의 영어 짝. 한국어는 선택 도구 표와 패널의 도움말 표에서 온다. */
import { SELECTION_OPERATION_MODES, SELECTION_TOOLS } from "../studio-selection-tools";

import type { SelectionOperationMode, SelectionToolKind } from "../studio-selection-tools";
import type { StudioToolHintSpec } from "../studio-tool-hints";

type Bilingual = (ko: string, en: string) => string;
type Named = { readonly name: string; readonly tip: string };
type HintCopy = { readonly title: string; readonly description: string; readonly tip?: string };

const TOOLS_EN: Readonly<Record<SelectionToolKind, Named>> = {
  rect: { name: "Rectangle", tip: "Selects the pixels inside the rectangle you drag." },
  ellipse: { name: "Ellipse", tip: "Selects inside an ellipse that fits the box you drag." },
  lasso: { name: "Lasso", tip: "Selects inside a line you draw freely. It closes by itself when you let go." },
  "poly-lasso": { name: "Polygon lasso", tip: "Click to place corners, then double-click or press Enter to close it. Esc cancels." },
  brush: { name: "Brush", tip: "Selects exactly what you paint, in round strokes. Set the thickness with the radius slider." },
};

const MODES_EN: Readonly<Record<SelectionOperationMode, Named>> = {
  replace: { name: "New", tip: "Clears the selection and starts over with the area you draw." },
  add: { name: "Add", tip: "Adds the new area to the selection." },
  subtract: { name: "Subtract", tip: "Takes the new area out of the selection." },
  intersect: { name: "Intersect", tip: "Keeps only the part where the selection and the new area overlap." },
};

const HINTS_EN: Readonly<Record<string, HintCopy>> = {
  "pixel-selection-select-all": {
    title: "Select all pixels", description: "Selects every pixel in this image at once, replacing the current selection.",
    tip: "Undo in the selection history brings back the previous outline.",
  },
  "pixel-selection-clear": { title: "Clear selection", description: "Removes only the dashed selection outline. The image pixels don't change." },
  "pixel-selection-invert": { title: "Invert selection", description: "Swaps the inside and outside of the selection. What you adjust, delete, or fill flips too." },
  "pixel-selection-remove-last-subpath": {
    title: "Remove last area from the selection", description: "Takes out only the area you drew last. The document's undo history isn't affected.",
  },
  "pixel-selection-history-undo": {
    title: "Undo selection change", description: "Takes back the last time you made, moved, or changed a selection. It's kept apart from the document's pixel history.",
  },
  "pixel-selection-history-redo": { title: "Redo selection change", description: "Brings back the selection change you just undid." },
  "pixel-selection-expand": { title: "Expand selection", description: "Grows the selection outward by the Amount slider. The pixels don't change." },
  "pixel-selection-contract": { title: "Contract selection", description: "Shrinks the selection inward by the Amount slider. The pixels don't change." },
  "pixel-selection-marquee-rotate-custom": {
    title: "Apply rotation to the outline", description: "Turns only the selection outline by the rotation slider. The pixels inside don't move.",
  },
  "pixel-selection-marquee-rotate-cw-90": { title: "Outline 90° clockwise", description: "Turns only the selection outline 90° clockwise. The pixels stay in place." },
  "pixel-selection-marquee-rotate-ccw-90": {
    title: "Outline 90° counterclockwise", description: "Turns only the selection outline 90° counterclockwise. The pixels stay in place.",
  },
  "pixel-selection-marquee-rotate-180": { title: "Rotate outline 180°", description: "Turns only the selection outline 180°. The pixels stay in place." },
  "pixel-selection-marquee-flip-x": { title: "Flip outline left/right", description: "Flips the selection outline left to right around its center. The pixels don't change." },
  "pixel-selection-marquee-flip-y": { title: "Flip outline up/down", description: "Flips the selection outline top to bottom around its center. The pixels don't change." },
  "pixel-selection-marquee-scale-up": { title: "Enlarge outline 1.1×", description: "Makes the selection outline 1.1 times bigger from its center. The pixels stay in place." },
  "pixel-selection-marquee-scale-down": { title: "Shrink outline 0.9×", description: "Makes the selection outline 0.9 times its size from its center. The pixels stay in place." },
  "pixel-selection-content-apply": {
    title: "Apply transform to pixels", description: "Scales and rotates the selected pixels in the original image. The selection outline follows.",
    tip: "To change only the outline, use the outline controls above.",
  },
  "pixel-selection-content-rotate-cw-90": {
    title: "Pixels 90° clockwise", description: "Turns the selected pixels 90° clockwise in the original image. The selection outline turns with them.",
  },
  "pixel-selection-content-flip-x": {
    title: "Flip pixels left/right", description: "Flips the selected pixels left to right in the original image. The selection outline follows.",
  },
  "pixel-selection-content-flip-y": {
    title: "Flip pixels up/down", description: "Flips the selected pixels top to bottom in the original image. The selection outline follows.",
  },
  "pixel-selection-adjust-brightness": {
    title: "Apply brightness to the selection", description: "Changes only the brightness inside the selection, in the original image. Outside stays the same.",
  },
  "pixel-selection-adjust-hue": {
    title: "Apply hue to the selection", description: "Shifts only the hue inside the selection, in the original image. Outside stays the same.",
  },
  "pixel-selection-content-delete": {
    title: "Delete selected area", description: "Erases the pixels inside the selection and leaves it transparent. Outside stays the same.",
  },
  "pixel-selection-copy-to-new-layer": {
    title: "Copy to new layer, selected pixels only",
    description: "Copies the selected pixels to a new layer in the same place and leaves the original as it is. Soft, feathered edges are kept.",
    tip: "Move or adjust only the copy, and the original stays safe.",
  },
  "pixel-selection-cut-to-new-layer": {
    title: "Cut to new layer, selected pixels only",
    description: "Removes the selected pixels from the original and moves them to a new layer in the same place. One undo takes back both changes.",
    tip: "Good for lifting a character off the background to adjust it separately.",
  },
  "pixel-selection-content-aware-fill": {
    title: "Content-aware fill", description: "Erases the selection, then fills the gap naturally from the colors and textures around it.",
  },
  "pixel-selection-color-range-pick": {
    title: "Pick colors from the canvas",
    description: "Turn it on and click the image to add the color there as a sample. Click more spots to widen the range.",
    tip: "Like an eyedropper, every click adds a sample. Turning on another tool stops picking.",
  },
  "pixel-selection-color-range-preview": {
    title: "Preview of the color range",
    description: "Shows the result as a dashed outline whenever you change the tolerance. When it's off, the range is worked out only when you apply it.",
  },
  "pixel-selection-color-range-clear-samples": {
    title: "Clear all color samples", description: "Removes every picked color sample. The selection and the image pixels don't change.",
  },
};

const TOOL_BY_ID = new Map(SELECTION_TOOLS.map((tool) => [tool.id, tool] as const));
const MODE_BY_ID = new Map(SELECTION_OPERATION_MODES.map((mode) => [mode.id, mode] as const));

/** 화면 언어로 보여 줄 선택 도구 이름과 쓰는 법. 목록에 없는 도구는 받은 이름 그대로다. */
export function selectionToolCopy(bt: Bilingual, id: SelectionToolKind): Named {
  const tool = TOOL_BY_ID.get(id);
  return tool === undefined ? { name: id, tip: "" } : { name: bt(tool.label, TOOLS_EN[id].name), tip: bt(tool.tip, TOOLS_EN[id].tip) };
}

/** 화면 언어로 보여 줄 선택 방식 이름과 설명. 목록에 없는 방식은 받은 이름 그대로다. */
export function selectionModeCopy(bt: Bilingual, id: SelectionOperationMode): Named {
  const mode = MODE_BY_ID.get(id);
  return mode === undefined ? { name: id, tip: "" } : { name: bt(mode.label, MODES_EN[id].name), tip: bt(mode.tip, MODES_EN[id].tip) };
}

/** 도움말의 글만 화면 언어로 바꾼다. 영어 짝이 없는 도움말은 받은 그대로다. */
export function selectionHintCopy(bt: Bilingual, hint: StudioToolHintSpec): StudioToolHintSpec {
  const english = HINTS_EN[hint.id];
  if (english === undefined) return hint;
  return {
    ...hint,
    title: bt(hint.title, english.title),
    description: bt(hint.description, english.description),
    ...(hint.tip === undefined || english.tip === undefined ? {} : { tip: bt(hint.tip, english.tip) }),
  };
}
