/**
 * Help rows by `labelKey` suffix (the part after `studio.shortcuts.row.`), in
 * declaration order. `StudioShortcutsHelp.tsx` does not export `GROUPS`, so this
 * snapshot plus a drift guard stands in for a live import.
 */
export const STUDIO_HELP_ROW_INVENTORY: readonly string[] = Object.freeze([
  // drawing (11)
  "drawing.pen",
  "drawing.eraser",
  "drawing.blendWet",
  "drawing.dodgeBurn",
  "drawing.brushSize",
  "drawing.brushSizeStep",
  "drawing.opacity",
  "drawing.recentBrushSlots",
  "drawing.saveBrushSlot",
  "drawing.straighten",
  "drawing.swapColors",
  // edit (14)
  "edit.text",
  "edit.confirmBubble",
  "edit.undo",
  "edit.redo",
  "edit.cutCopy",
  "edit.paste",
  "edit.selectAll",
  "edit.deselect",
  "edit.invert",
  "edit.quickMask",
  "edit.duplicate",
  "edit.fill",
  "edit.delete",
  "edit.cancel",
  // layers (4)
  "layers.forward",
  "layers.backward",
  "layers.move1px",
  "layers.move10px",
  // view (8) — 화면 이동은 Space+드래그와 Shift+Wheel 두 도움말 행을 가진다. 화면 맞춤과 100%는 설정의 동작 이름을 쓴다.
  "view.zoomIn",
  "view.zoomOut",
  "view.zoomAtPointer",
  "view.pan",
  "view.pan",
  "view.toggleCanvas",
  "view.flipCanvas",
  "view.help",
]);
