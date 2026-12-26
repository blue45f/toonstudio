import { studioColorVisionHint } from "../color/color-vision-coach";
import { STUDIO_MENU_GROUP_SPEC } from "../studio-main-menu-group-spec";
import {
  readStudioMainMenuViewport,
  resolveStudioMainMenuCoords,
  type StudioMainMenuCoords,
} from "./main-menu-viewport";

import type {
  StudioMainMenuGroup,
  StudioMainMenuHintKey,
  StudioMainMenuItem,
} from "./main-menu-model";
import type { CvdMode } from "../studio-color-vision-model";
import type { StudioToolHintSpec } from "../studio-tool-hints";

export type StudioMainMenuNavigationCommand = "first" | "last" | "next" | "previous";

type StudioMainMenuHintMeta = Omit<StudioToolHintSpec, "title" | "description" | "tip"> & {
  titleKey: string;
  descriptionKey: string;
  tipKey?: string;
  titleFallback?: string;
  descriptionFallback?: string;
  tipFallback?: string;
};

export function localizeMainMenuText(
  t: (key: string, fallback?: string) => string,
  fallback: string,
  key: string,
): string {
  const translated = t(key, fallback);
  return translated === key ? fallback : translated;
}

/**
 * §15.3 groups the regroup introduced have no shipped locale keys yet, so their
 * Korean copy comes from the pure spec table and the keys resolve when the packs
 * catch up.
 */
const SPEC_GROUP_HINTS: Readonly<Record<string, StudioMainMenuHintMeta>> =
  Object.fromEntries(
    STUDIO_MENU_GROUP_SPEC.filter((group) => group.hintKo).map((group) => [
      group.id,
      {
        id: `main-menu-${group.id}`,
        titleKey: `studio.mainMenu.group.${group.id}.label`,
        titleFallback: group.labelKo,
        descriptionKey: `studio.mainMenu.hint.${group.id}.description`,
        descriptionFallback: group.hintKo?.description ?? "",
        ...(group.hintKo?.tip
          ? {
            tipKey: `studio.mainMenu.hint.${group.id}.tip`,
            tipFallback: group.hintKo.tip,
          }
          : {}),
      },
    ]),
  );

const MAIN_MENU_HINTS: Readonly<Record<string, StudioMainMenuHintMeta>> = {
  ...SPEC_GROUP_HINTS,
  file: {
    id: "main-menu-file",
    titleKey: "studio.mainMenu.hint.file.title",
    descriptionKey: "studio.mainMenu.hint.file.description",
    tipKey: "studio.mainMenu.hint.file.tip",
    preview: "file-workflow",
  },
  edit: {
    id: "main-menu-edit",
    titleKey: "studio.mainMenu.hint.edit.title",
    descriptionKey: "studio.mainMenu.hint.edit.description",
    tipKey: "studio.mainMenu.hint.edit.tip",
    preview: "edit-workflow",
  },
  view: {
    id: "main-menu-view",
    titleKey: "studio.mainMenu.hint.view.title",
    descriptionKey: "studio.mainMenu.hint.view.description",
    tipKey: "studio.mainMenu.hint.view.tip",
    preview: "view-workflow",
  },
  filter: {
    id: "main-menu-filter",
    titleKey: "studio.mainMenu.hint.filter.title",
    descriptionKey: "studio.mainMenu.hint.filter.description",
    tipKey: "studio.mainMenu.hint.filter.tip",
    preview: "filter",
  },
  // §15.3 renamed the group to Brush; the shipped `draw` locale keys stay.
  brush: {
    id: "main-menu-draw",
    titleKey: "studio.mainMenu.hint.draw.title",
    descriptionKey: "studio.mainMenu.hint.draw.description",
    tipKey: "studio.mainMenu.hint.draw.tip",
    preview: "draw-workflow",
  },
  ai: {
    id: "main-menu-ai",
    titleKey: "studio.mainMenu.hint.ai.title",
    descriptionKey: "studio.mainMenu.hint.ai.description",
    tipKey: "studio.mainMenu.hint.ai.tip",
    preview: "ai-assist",
  },
  help: {
    id: "main-menu-help",
    titleKey: "studio.mainMenu.hint.help.title",
    descriptionKey: "studio.mainMenu.hint.help.description",
    tipKey: "studio.mainMenu.hint.help.tip",
    descriptionFallback: "기능 사용법과 단계별 튜토리얼을 찾고, 익숙한 기본 조작과 단축키를 확인해요.",
    tipFallback: "‘채우기’, ‘색 섞기’, ‘확대’처럼 하고 싶은 결과로 검색해 보세요.",
    preview: "settings",
  },
};

export const mainMenuItemHint = (key: StudioMainMenuHintKey): StudioToolHintSpec =>
  studioColorVisionHint(key.slice("color-vision:".length) as CvdMode);

export function resolveMainMenuHint(
  group: StudioMainMenuGroup,
  t: (key: string, fallback?: string) => string,
): StudioToolHintSpec {
  const hint = MAIN_MENU_HINTS[group.id];
  if (!hint) {
    return {
      id: `main-menu-${group.id}`,
      title: localizeMainMenuText(t, group.label, `studio.mainMenu.group.${group.id}.label`),
      description: localizeMainMenuText(
        t,
        "",
        `studio.mainMenu.item.${group.id}.fallbackDescription`,
      ),
    };
  }
  const isKoreanHelp = group.id === "help" && group.label === "도움말";
  const descriptionFallback = group.id === "help" && !isKoreanHelp
    ? "Find step-by-step feature guides, familiar editor controls, and keyboard shortcuts."
    : hint.descriptionFallback ?? "";
  const tipFallback = group.id === "help" && !isKoreanHelp
    ? "Search for the result you want, such as fill, blend color, or zoom."
    : hint.tipFallback ?? "";
  const localizedHint = {
    ...hint,
    title: group.id === "filter"
      ? group.label
      : localizeMainMenuText(
          t,
          hint.titleFallback
            ?? localizeMainMenuText(t, group.label, `studio.mainMenu.group.${group.id}.label`),
          hint.titleKey,
        ),
    description: localizeMainMenuText(
      t,
      descriptionFallback,
      hint.descriptionKey,
    ),
    ...(hint.tipKey
      ? {
        tip: group.id === "file"
          ? localizeMainMenuText(t, tipFallback, hint.tipKey).replaceAll("임시저장", "초안 저장")
          : localizeMainMenuText(t, tipFallback, hint.tipKey),
      }
      : {}),
  };
  // `hint` is a valid discriminated StudioToolHintSpec with only its localized
  // copy fields replaced. TypeScript widens the preview/variant correlation
  // when spreading the union, so restore that correlation at this boundary.
  return localizedHint as StudioToolHintSpec;
}

/** Pure APG roving-index resolver; disabled commands remain discoverable by arrow navigation. */
export function resolveStudioMainMenuItemIndex(
  items: readonly Pick<StudioMainMenuItem, "disabled">[],
  currentIndex: number,
  command: StudioMainMenuNavigationCommand,
): number {
  if (items.length === 0) return -1;
  if (command === "first") return 0;
  if (command === "last") return items.length - 1;
  const currentPosition = currentIndex >= 0 && currentIndex < items.length
    ? currentIndex
    : command === "previous"
      ? 0
      : -1;
  const offset = command === "next" ? 1 : -1;
  return (currentPosition + offset + items.length) % items.length;
}

/** Fit the actual visible viewport, including pinch zoom and on-screen keyboards. */
export function measureStudioMainMenuTrigger(btn: HTMLButtonElement | null): StudioMainMenuCoords {
  return resolveStudioMainMenuCoords(
    btn?.getBoundingClientRect() ?? { left: 8, top: 10, bottom: 42, width: 0 },
    readStudioMainMenuViewport(btn?.ownerDocument.defaultView),
  );
}
