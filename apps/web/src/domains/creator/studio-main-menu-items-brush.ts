/**
 * Drawing and brush commands.
 *
 * The underlying editor surfaces remain compatible, but the user-facing model is intentionally
 * reduced to three concepts: choose a brush, edit the current brush, or create a new brush.
 * Saved/imported/natural-media capabilities are projections of that same system rather than
 * separate products.
 */

import {
  BookMarked,
  Droplets,
  Eraser,
  Grid2x2,
  LibraryBig,
  Mountain,
  PaintBucket,
  Palette,
  Pencil,
  Shapes,
  SlidersHorizontal,
  Brush,
  Upload,
  Wind,
} from "lucide-react";

import { STUDIO_BRUSH_LABELS, studioBrushEditorHref } from "./brush/studio-brush-product-model";
import { studioMainMenuReason } from "./workspace/main-menu-unavailable";

import type { StudioMainMenuItemContext } from "./studio-main-menu-contract";
import type { StudioMainMenuItem } from "./workspace/main-menu-model";

/** @deprecated Use the canonical full-editor helper; retained for existing host imports. */
export const studioBrushLabHref = studioBrushEditorHref;

/** Build brush menu commands for the active Studio document and UI capabilities. */
export function buildStudioBrushMenuItems({
  editor,
  state,
  ui,
}: StudioMainMenuItemContext): StudioMainMenuItem[] {
  return [
    {
      id: "pen",
      commandId: "tool.pen",
      legacyPath: "draw/pen",
      label: "펜",
      icon: Pencil,
      shortcut: "B",
      onSelect: () => {
        ui.selectDrawMode("pen");
      },
    },
    {
      id: "eraser",
      commandId: "tool.eraser",
      legacyPath: "draw/eraser",
      label: "지우개",
      icon: Eraser,
      shortcut: "E",
      onSelect: () => {
        ui.selectDrawMode("eraser");
      },
    },
    {
      id: "fill",
      commandId: "tool.fill",
      legacyPath: "draw/fill",
      label: "채우기",
      icon: PaintBucket,
      shortcut: "G",
      onSelect: () => {
        editor.toggleAdvancedFill();
      },
    },
    {
      id: "smart-shape",
      commandId: "tool.smart-shape",
      legacyPath: "draw/smart-shape",
      label: "스마트 도형",
      icon: Shapes,
      separatorAfter: true,
      onSelect: () => {
        ui.enableSmartShape();
      },
    },
    {
      id: "correct-current-stroke",
      commandId: "brush.correct-current-stroke",
      searchActivation: "execute",
      shortcut: "⌥⇧Q",
      label: "방금 그린 선 다듬기…",
      labelEn: "Correct current stroke…",
      icon: Shapes,
      disabled: !ui.correctCurrentStroke,
      unavailableReason: ui.correctCurrentStroke
        ? undefined
        : studioMainMenuReason("다듬을 수 있는 선을 먼저 그려 주세요.", "Draw a line you can refine first."),
      onSelect: () => { ui.correctCurrentStroke?.(); },
    },
    {
      id: "preset-browser",
      commandId: "brush.preset-browser",
      searchActivation: "execute",
      label: `${STUDIO_BRUSH_LABELS.choose}…`,
      icon: LibraryBig,
      onSelect: () => {
        ui.openBrushPresetBrowser();
      },
    },
    {
      id: "brush-studio",
      commandId: "brush.studio",
      searchActivation: "execute",
      label: `${STUDIO_BRUSH_LABELS.editCurrent}…`,
      icon: SlidersHorizontal,
      onSelect: () => {
        ui.openBrushStudio();
      },
    },
    {
      id: "brush-lab",
      commandId: "brush.lab",
      searchActivation: "execute",
      label: `${STUDIO_BRUSH_LABELS.create}…`,
      labelEn: "Create a new brush…",
      icon: Brush,
      onSelect: () => {
        ui.openBrushLab();
      },
    },
    {
      id: "natural-media",
      commandId: "brush.natural-media",
      searchActivation: "execute",
      label: `${STUDIO_BRUSH_LABELS.editCurrent} · 자연 매체…`,
      icon: Droplets,
      onSelect: () => {
        ui.openNaturalMediaBrushes();
      },
    },
    {
      id: "my-brushes",
      commandId: "brush.saved-library",
      searchActivation: "execute",
      label: `${STUDIO_BRUSH_LABELS.manage}…`,
      icon: BookMarked,
      onSelect: () => {
        ui.openBrushLibrary();
      },
    },
    {
      id: "import-pack",
      commandId: "brush.import-pack",
      searchActivation: "execute",
      label: "브러시 가져오기 (SUT · SUTG · ABR · MYB · KPP)…",
      icon: Upload,
      separatorAfter: true,
      onSelect: () => {
        ui.requestBrushPackImport();
      },
    },
    {
      id: "bg",
      commandId: "brush.background-tone",
      searchActivation: "execute",
      legacyPath: "draw/bg",
      label: "배경·톤 열기",
      icon: Mountain,
      onSelect: () => {
        ui.openStudioMenu("bgFill");
      },
    },
    {
      id: "style",
      commandId: "brush.palette-brand",
      searchActivation: "execute",
      legacyPath: "draw/style",
      label: "작품 팔레트",
      icon: Palette,
      separatorAfter: true,
      onSelect: () => {
        ui.openStudioMenu("palette");
      },
    },
    {
      id: "pixel-art",
      commandId: "brush.pixel-art",
      searchActivation: "execute",
      label: state.pixelArtEnabled ? "픽셀 아트 끄기" : "픽셀 아트",
      labelEn: state.pixelArtEnabled ? "Turn off pixel art" : "Pixel art",
      icon: Grid2x2,
      checked: state.pixelArtEnabled,
      selectionRole: "checkbox",
      onSelect: () => {
        ui.togglePixelArtMode();
      },
    },
    {
      id: "silk-flow",
      commandId: "brush.silk-flow",
      searchActivation: "execute",
      label: "대칭 그리기",
      labelEn: "Silk symmetry",
      icon: Wind,
      onSelect: () => {
        ui.enableSilkSymmetry();
      },
    },
  ];
}
