/** 영어 화면의 메인 메뉴에 한국어가 섞이지 않는지 지킨다. 다른 언어도 언어 파일에 없는 글은 이 영어를 쓴다. */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { STUDIO_COMMAND_CATALOG } from "../studio-command-catalog";
import {
  buildStudioMainMenuGroups,
  type StudioMainMenuBuilderState,
  type StudioMainMenuEditAvailability,
  type StudioMainMenuEditorActions,
  type StudioMainMenuUiActions,
} from "../studio-main-menu-groups";

const HANGUL = /[가-힣]/u;

const editable: StudioMainMenuEditAvailability = {
  undoDisabled: false, redoDisabled: false, cutDisabled: false, copyDisabled: false, pasteDisabled: false,
  selectAllDisabled: false, deselectDisabled: false, invertSelectionDisabled: false, clearSelectionDisabled: false,
  duplicateDisabled: false, reorderDisabled: false, cropLayerDisabled: false,
};
const locked = Object.fromEntries(Object.keys(editable).map((key) => [key, true])) as unknown as StudioMainMenuEditAvailability;

const base: StudioMainMenuBuilderState = {
  sharedNonOwnerSave: false, saving: false, collaborationDocumentLocked: false, hasWorkId: false,
  scopedDraftSaveAvailable: false, scopedPendingSaveConfirmation: false,
  projectArchiveBusy: false, interchangeImportBusy: false, psdImportBusy: false,
  edit: editable, filterDisabled: false, filterUnavailableReason: null, viewTransformSuppressed: false,
  canvasFlipH: false, canvasRotation: 0, fullscreen: false, canvasRulersVisible: true, colorVisionMode: "none",
  referencePanelOpen: false, pageSequenceOpen: false, hasSavedView: false, perspectiveRulerActive: false,
  hasLocallyHiddenLayers: false, quickAccessPaletteOpen: false, quickAccessPaletteLoading: false,
  leftPanelOpen: true, rightPanelOpen: true, canvasWideMode: false, presentationPanelsHidden: false,
  lastFilterDraft: null, clippingMaskActive: false, clippingMaskDisabled: false, imageLayerSelected: true,
  activeToolCommandId: "tool.pen", pixelSelectionTool: null, quickMaskActive: false, animationTimelineOpen: false,
  onionSkinEnabled: false, documentCommentsOpen: false, canvasGridVisible: false, webtoonGuidesVisible: false,
  vectorEraseToIntersection: false, masterEditMode: false, pixelArtEnabled: false,
};

/** 켜고 끌 수 있는 값을 하나씩 뒤집은 상태와, 여럿이 함께 막힌 상태. */
const states: readonly StudioMainMenuBuilderState[] = [
  base,
  ...Object.entries(base)
    .filter(([, value]) => typeof value === "boolean")
    .map(([key, value]) => ({ ...base, [key]: !value })),
  { ...base, edit: locked },
  { ...base, edit: locked, imageLayerSelected: false, clippingMaskDisabled: true, filterDisabled: true },
  { ...base, pixelSelectionTool: "lasso" },
];

/** 눌렀을 때 하는 일은 보지 않는다. 있는지 없는지에 따라 이유가 달라지는 행만 `missing`으로 뺀다. */
const actions = <T extends object>(missing: readonly string[] = []): T =>
  new Proxy({}, { get: (_target, key) => (missing.includes(String(key)) ? undefined : vi.fn()) }) as T;

const readPack = (path: string) =>
  JSON.parse(readFileSync(resolve(process.cwd(), "apps/web/public/i18n/studio", path), "utf8")) as Record<string, string>;
const packs = {
  ko: { ...readPack("ko.json"), ...readPack("mainMenu/ko.json") },
  en: { ...readPack("en.json"), ...readPack("mainMenu/en.json") },
};

function menuIn(
  lang: "ko" | "en",
  state: StudioMainMenuBuilderState,
  missing: readonly string[] = [],
  pack: Readonly<Record<string, string>> = packs[lang],
) {
  useI18n.setState({ lang });
  return buildStudioMainMenuGroups({
    state,
    editor: actions<StudioMainMenuEditorActions>(missing),
    ui: actions<StudioMainMenuUiActions>(missing),
    t: (key, fallback) => pack[key] ?? fallback ?? key,
  });
}

describe("영어 메인 메뉴", () => {
  let previous: string;

  beforeEach(() => {
    previous = useI18n.getState().lang;
  });

  afterEach(() => {
    useI18n.setState({ lang: previous });
  });

  it("항목 이름·구역 이름·쓸 수 없는 이유·설명에 한국어가 없다", () => {
    const korean = new Set<string>();
    const look = (path: string, field: string, text: string | undefined) => {
      if (text && HANGUL.test(text)) korean.add(`${path} ${field}: ${text}`);
    };
    for (const state of states) {
      for (const group of [...menuIn("en", state), ...menuIn("en", state, ["correctCurrentStroke", "createAdjustmentLayer"])]) {
        look(group.id, "group", group.label);
        for (const item of group.items) {
          const path = `${group.id}/${item.id}`;
          look(path, "label", item.label);
          look(path, "section", item.sectionLabel);
          look(path, "reason", item.unavailableReason);
          look(path, "hint", [item.hint?.title, item.hint?.description, item.hint?.tip].join(" "));
        }
      }
    }
    expect([...korean].sort()).toEqual([]);
  });

  it("언어 파일이 아직 오지 않아도 앱에서 고른 언어의 이름을 쓴다", () => {
    const names = (lang: "ko" | "en") => new Map(menuIn(lang, base, [], {}).flatMap(({ id, items }) =>
      items.map((item) => [`${id}/${item.id}`, item.label])));
    expect(names("ko").get("select/lasso")).toBe("올가미");
    expect(names("ko").get("window/all-tools")).toBe("모든 도구 보기");
    expect(names("en").get("select/lasso")).toBe("Lasso select");
    expect(names("en").get("window/all-tools")).toBe("All tools");
  });

  it("언어 파일에 이름이 없는 항목은 기능 찾기와 같은 영어 이름을 쓴다", () => {
    const plain = (label: string | undefined) => label?.replace(/…$/u, "");
    const korean = new Map(menuIn("ko", base).flatMap(({ id, items }) => items.map((item) => [`${id}/${item.id}`, item.label])));
    const different: string[] = [];
    for (const group of menuIn("en", base)) {
      for (const item of group.items) {
        const path = `${group.id}/${item.id}`;
        const { labelKey = `studio.mainMenu.item.${(item.legacyPath ?? path).replace("/", ".")}` } = item as { labelKey?: string };
        if (packs.en[labelKey] !== undefined) continue;
        const command = STUDIO_COMMAND_CATALOG.find(({ origins }) =>
          origins.some(({ source, nativeId }) => source === "menu" && nativeId === path));
        const name = (locale: string) => plain(command?.labels.find((label) => label.locale === locale)?.label);
        // 한국어 이름부터 다른 항목(열기·닫기처럼 상태에 따라 바뀌는 이름 등)은 영어도 다를 수 있다.
        if (plain(korean.get(path)) !== name("ko")) continue;
        if (plain(item.label) !== name("en")) different.push(`${path}: ${item.label} ≠ ${name("en")}`);
      }
    }
    expect(different).toEqual([]);
  });
});
