/** 실제 메뉴를 시험에서 만든다. 화면 언어와 편집기 상태를 바꿔 가며 이름과 이유를 볼 때 쓴다. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  buildStudioMainMenuGroups,
  type StudioMainMenuBuilderState,
  type StudioMainMenuEditAvailability,
  type StudioMainMenuEditorActions,
  type StudioMainMenuUiActions,
} from "../studio-main-menu-groups";

const editable: StudioMainMenuEditAvailability = {
  undoDisabled: false, redoDisabled: false, cutDisabled: false, copyDisabled: false, pasteDisabled: false,
  selectAllDisabled: false, deselectDisabled: false, invertSelectionDisabled: false, clearSelectionDisabled: false,
  duplicateDisabled: false, reorderDisabled: false, cropLayerDisabled: false,
};
const locked = Object.fromEntries(Object.keys(editable).map((key) => [key, true])) as unknown as StudioMainMenuEditAvailability;

export const STUDIO_MENU_BASE_STATE: StudioMainMenuBuilderState = {
  sharedNonOwnerSave: false, saving: false, collaborationDocumentLocked: false, hasWorkId: false,
  scopedDraftSaveAvailable: false, scopedPendingSaveConfirmation: false,
  projectArchiveBusy: false, interchangeImportBusy: false, psdImportBusy: false,
  edit: editable, filterDisabled: false, filterUnavailableReason: null, viewTransformSuppressed: false,
  canvasFlipH: false, canvasRotation: 0, fullscreen: false, canvasRulersVisible: true, colorVisionMode: "none",
  referencePanelOpen: false, pageSequenceOpen: false, hasSavedView: false, perspectiveRulerActive: false,
  hasLocallyHiddenLayers: false, quickAccessPaletteOpen: false, quickAccessPaletteLoading: false,
  leftPanelOpen: true, rightPanelOpen: true, canvasWideMode: false, presentationPanelsHidden: false,
  lastFilterDraft: null, clippingMaskActive: false, clippingMaskDisabled: false, imageLayerSelected: true,
  activeToolCommandId: "tool.pen", pixelSelectionTool: null, quickMaskActive: false, objectLassoActive: false, animationTimelineOpen: false,
  onionSkinEnabled: false, documentCommentsOpen: false, canvasGridVisible: false, webtoonGuidesVisible: false,
  vectorEraseToIntersection: false, masterEditMode: false, pixelArtEnabled: false,
};

/** 켜고 끌 수 있는 값을 하나씩 뒤집은 상태와, 여럿이 함께 막힌 상태. */
export const STUDIO_MENU_STATES: readonly StudioMainMenuBuilderState[] = [
  STUDIO_MENU_BASE_STATE,
  ...Object.entries(STUDIO_MENU_BASE_STATE)
    .filter(([, value]) => typeof value === "boolean")
    .map(([key, value]) => ({ ...STUDIO_MENU_BASE_STATE, [key]: !value })),
  { ...STUDIO_MENU_BASE_STATE, edit: locked },
  { ...STUDIO_MENU_BASE_STATE, edit: locked, imageLayerSelected: false, clippingMaskDisabled: true, filterDisabled: true },
  { ...STUDIO_MENU_BASE_STATE, pixelSelectionTool: "lasso" },
];

/** 눌렀을 때 하는 일은 보지 않는다. 있는지 없는지에 따라 이유가 달라지는 행만 `missing`으로 뺀다. */
const actions = <T extends object>(missing: readonly string[] = []): T =>
  new Proxy({}, { get: (_target, key) => (missing.includes(String(key)) ? undefined : vi.fn()) }) as T;

const readPack = (path: string) =>
  JSON.parse(readFileSync(resolve(process.cwd(), "apps/web/public/i18n/studio", path), "utf8")) as Record<string, string>;
export const STUDIO_MENU_PACKS = {
  ko: { ...readPack("ko.json"), ...readPack("mainMenu/ko.json") },
  en: { ...readPack("en.json"), ...readPack("mainMenu/en.json") },
};

export function studioMenuIn(
  lang: "ko" | "en",
  state: StudioMainMenuBuilderState,
  missing: readonly string[] = [],
  pack: Readonly<Record<string, string>> = STUDIO_MENU_PACKS[lang],
) {
  useI18n.setState({ lang });
  return buildStudioMainMenuGroups({
    state,
    editor: actions<StudioMainMenuEditorActions>(missing),
    ui: actions<StudioMainMenuUiActions>(missing),
    t: (key, fallback) => pack[key] ?? fallback ?? key,
  });
}
