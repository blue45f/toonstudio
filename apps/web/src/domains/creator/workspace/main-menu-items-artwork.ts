/**
 * §15.3 artwork groups — Select, Layer, Transform.
 *
 * Brush moved to `studio-main-menu-items-brush.ts` when its §15.3 rows landed:
 * four groups sharing one line budget would have made the drawing group's growth
 * everyone else's problem.
 *
 * Three of these are the groups the UX audit called out as structurally missing
 * (`docs/rewrite/ux-audit-v5.md` §2.7): selection and layer commands used to be
 * buried inside Edit, and drawing lived in a product-only `그리기` group. Every
 * relocated item keeps its original handler and carries `legacyPath` so locale
 * keys and disabled-reason copy do not move with it.
 *
 * Wave D adds the two rows the audit measured as 1–2–3 failures because the menu
 * had no path to them at all: Layer ▸ Mask/Clipping and Transform ▸ Scale/Rotate.
 * Both dispatch the handlers the inspector and the tool rail already use — the
 * menu opens a second door, it does not fork the behaviour.
 */

import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Crop,
  ImagePlus,
  Lasso,
  Layers,
  LayoutGrid,
  Scaling,
  SlidersHorizontal,
  Square,
  SquareDashed,
  SquareStack,
  X,
} from "lucide-react";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import { requestStudioLayerBorderEffectPanelOpen } from "../layer/studio-layer-border-effect-events";
import { STUDIO_EDIT_MENU_COMMANDS } from "../studio-edit-controls";
import { studioMainMenuReason } from "./main-menu-unavailable";

import type { StudioMainMenuItemContext } from "../studio-main-menu-contract";
import type { StudioMainMenuItem } from "./main-menu-model";

const hintText = (ko: string, en: string): string => translateBilingualPair("studio.mainMenu.itemHint", ko, en);

/** Select — lifted out of Edit. §15.3 Select. */
export function buildStudioSelectMenuItems({
  state,
  editor,
  ui,
}: StudioMainMenuItemContext): StudioMainMenuItem[] {
  return [
    {
      id: "object-lasso",
      commandId: "select.object-lasso",
      searchActivation: "execute",
      label: "올가미로 요소 고르기",
      labelEn: "Lasso select elements",
      icon: Lasso,
      checked: state.objectLassoActive,
      selectionRole: "checkbox",
      separatorAfter: true,
      hint: {
        id: "menu:object-lasso",
        title: hintText("올가미로 요소 고르기", "Lasso select elements"),
        description: hintText(
          "선, 글자, 그림 같은 요소를 끌어서 둘러싸면 절반 넘게 들어온 것을 골라요. 이미지의 픽셀을 고르는 ‘올가미’와는 달라요.",
          "Drag around strokes, text and images to select what is more than half inside. This is different from Lasso, which selects pixels of an image.",
        ),
        tip: hintText("Shift를 누르고 끌면 고른 것에 더해요.", "Hold Shift while dragging to add to the selection."),
      },
      onSelect: () => {
        ui.toggleObjectLasso();
      },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS["select-all"],
      commandId: "select.all",
      legacyPath: "edit/select-all",
      icon: LayoutGrid,
      disabled: state.edit.selectAllDisabled,
      onSelect: () => {
        editor.selectAll();
      },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS.deselect,
      commandId: "select.deselect",
      legacyPath: "edit/deselect",
      icon: X,
      disabled: state.edit.deselectDisabled,
      onSelect: () => {
        editor.deselect();
      },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS["invert-selection"],
      commandId: "select.invert",
      legacyPath: "edit/invert-selection",
      icon: Lasso,
      disabled: state.edit.invertSelectionDisabled,
      onSelect: () => {
        editor.invertSelection();
      },
    },
  ];
}

/**
 * Layer — order commands and the layer-scoped crop lifted out of Edit, raster
 * insert lifted out of Insert, local visibility reset lifted out of View.
 */
export function buildStudioLayerMenuItems({
  state,
  editor,
  ui,
}: StudioMainMenuItemContext): StudioMainMenuItem[] {
  return [
    {
      id: "image",
      commandId: "insert.image",
      searchActivation: "execute",
      legacyPath: "insert/image",
      label: "이미지…",
      icon: ImagePlus,
      separatorAfter: true,
      onSelect: () => {
        ui.requestImageInsert();
      },
    },
    {
      id: "adjustment", commandId: "layer.adjustment", searchActivation: "execute", label: "보정 레이어 만들기", labelEn: "New Adjustment Layer",
      icon: SlidersHorizontal, disabled: !ui.createAdjustmentLayer || state.masterEditMode || state.collaborationDocumentLocked || state.saving,
      unavailableReason: !ui.createAdjustmentLayer || state.masterEditMode || state.collaborationDocumentLocked || state.saving
        ? studioMainMenuReason("현재 편집 상태에서는 보정 레이어를 추가할 수 없어요.", "You can't add an adjustment layer in the current editing state.")
        : undefined,
      onSelect: () => { ui.createAdjustmentLayer?.(); },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS["bring-front"],
      commandId: "layer.bring-front",
      searchActivation: "execute",
      legacyPath: "edit/bring-front",
      icon: ArrowUpToLine,
      disabled: state.edit.reorderDisabled,
      onSelect: () => {
        editor.reorder("front");
      },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS["bring-forward"],
      commandId: "layer.bring-forward",
      searchActivation: "execute",
      legacyPath: "edit/bring-forward",
      icon: ChevronUp,
      disabled: state.edit.reorderDisabled,
      onSelect: () => {
        editor.reorder("forward");
      },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS["send-back"],
      commandId: "layer.send-back",
      searchActivation: "execute",
      legacyPath: "edit/send-back",
      icon: ArrowDownToLine,
      disabled: state.edit.reorderDisabled,
      onSelect: () => {
        editor.reorder("back");
      },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS["send-backward"],
      commandId: "layer.send-backward",
      searchActivation: "execute",
      legacyPath: "edit/send-backward",
      icon: ChevronDown,
      disabled: state.edit.reorderDisabled,
      separatorAfter: true,
      onSelect: () => {
        editor.reorder("backward");
      },
    },
    {
      ...STUDIO_EDIT_MENU_COMMANDS["crop-layer"],
      commandId: "edit.crop-layer",
      searchActivation: "execute",
      legacyPath: "edit/crop-layer",
      icon: Crop,
      disabled: state.edit.cropLayerDisabled,
      onSelect: () => {
        editor.openSelectedLayerCrop();
      },
    },
    // §15.3 Layer ▸ Mask/Clipping. Until Wave D the only door was the inspector
    // 속성 탭 checkbox, which the audit measured at 3 actions (§2.2).
    {
      id: "clipping-mask",
      commandId: "layer.clipping-mask",
      searchActivation: "execute",
      label: "아래 레이어에 클리핑",
      icon: SquareStack,
      checked: state.clippingMaskActive,
      selectionRole: "checkbox",
      disabled: state.clippingMaskDisabled,
      unavailableReason: state.clippingMaskDisabled
        ? "클리핑할 레이어 하나를 먼저 선택하세요."
        : undefined,
      onSelect: () => {
        editor.toggleClippingMask();
      },
    },
    {
      id: "mask",
      commandId: "layer.mask",
      searchActivation: "execute",
      label: "레이어 마스크 편집…",
      icon: SquareDashed,
      disabled: !state.imageLayerSelected,
      unavailableReason: state.imageLayerSelected
        ? undefined
        : "마스크를 편집할 이미지 레이어를 먼저 선택하세요.",
      onSelect: () => {
        ui.openLayerMask();
      },
    },
    // CSP 경계 효과(fuchi) — 레이어 탭의 경계 효과 패널을 연다. 호스트 ui 계약을
    // 늘리는 대신 studio-companion-add-text와 같은 창 이벤트 브리지를 쓰고, 발신기는
    // 순수 카탈로그 경계(브라우저 전역 금지)를 지키러 layer 모듈에 산다(2026-08-20).
    {
      id: "border-effect",
      commandId: "layer.border-effect",
      searchActivation: "execute",
      label: "경계 효과…",
      icon: Square,
      disabled: !state.imageLayerSelected,
      unavailableReason: state.imageLayerSelected
        ? undefined
        : "경계 효과를 적용할 이미지 레이어를 먼저 선택하세요.",
      separatorAfter: true,
      // 힌트 id는 전역 유일 + 콜론 네임스페이스 — 메뉴 소스 드리프트 가드의 항목 id 리터럴
      // 스캔(`\bid: "[a-z0-9-]+"`)에 잡히지 않게 항목 id 문법 밖에 둔다.
      hint: {
        id: "menu:layer-border-effect",
        title: hintText("레이어 경계 효과", "Layer border effect"),
        description: hintText(
          "선택한 이미지 레이어의 실루엣을 따라 원본을 건드리지 않는 테두리(CSP 경계 효과)를 켜고 굵기와 색을 조절해요.",
          "Adds a border along the outline of the selected image layer without changing the original, like the CSP border effect. You can set its width and color.",
        ),
        tip: hintText(
          "레이어 탭 아래쪽 '경계 효과' 패널에서 바깥/안쪽/중앙을 고를 수 있어요.",
          "Choose outside, inside, or center in the border effect panel at the bottom of the Layers tab.",
        ),
      },
      onSelect: () => {
        // 우패널이 접혀 있으면 aside 가 CSS 로 숨겨져 이벤트가 무의미해진다 — 먼저 편다.
        ui.openLayerPanel?.();
        requestStudioLayerBorderEffectPanelOpen();
      },
    },
    {
      id: "reset-local-visibility",
      commandId: "layer.show-locally-hidden",
      searchActivation: "execute",
      legacyPath: "view/reset-local-visibility",
      label: "나만 숨긴 레이어 모두 표시",
      icon: Layers,
      disabled: !state.hasLocallyHiddenLayers,
      onSelect: () => {
        editor.showAllLocallyHiddenLayers();
      },
    },
  ];
}

/**
 * Transform — §15.3 declared the group from the start, but every transform door
 * was a tool-rail button, and the audit measured 19 of the rail's 34 buttons
 * below the fold at 1440×900 (`docs/rewrite/ux-audit-v5.md` §2.2). One menu row
 * into the host's existing free-transform entry point is what makes it 2 actions.
 */
export function buildStudioTransformMenuItems({
  ui,
}: StudioMainMenuItemContext): StudioMainMenuItem[] {
  return [
    {
      id: "pixel-transform",
      commandId: "transform.pixel-selection",
      searchActivation: "execute",
      label: "선택 변형",
      icon: Scaling,
      onSelect: () => {
        ui.activateTransformTool();
      },
    },
  ];
}
