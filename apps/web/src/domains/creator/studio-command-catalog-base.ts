/**
 * Studio Command Catalog — the single declaration that the five hand-maintained
 * command lists collapse into.
 *
 * This file is **declaration data only**. It carries no `execute`, no React, no
 * store access; wiring the entries into `CommandRegistry` and retiring the old
 * lists happens in later waves (see `docs/rewrite/command-consolidation-plan.md`).
 * Keeping it inert is what lets the coverage tests run against the live lists
 * without dragging StudioPage into the test graph.
 *
 * Provenance rule: every entry records **which of the five lists it came from**
 * (`origins`). Nothing is silently merged — where two lists disagree on an id, a
 * shortcut or a behaviour, the disagreement is recorded in `COMMAND_CONFLICTS`
 * rather than resolved by picking a winner here.
 *
 * Wave C (2026-08-08) regrouped the main menu to V5 §15.3 (116 items, none added or dropped);
 * qualified menu `nativeId`s moved with their groups (`edit/select-all` → `select/select-all`,
 * `draw/pen` → `brush/pen`, …) and `view/app-settings` became `window/app-settings-window`
 * (conflict `menu-item-id-collision`). §15.3 coverage lives in `studio-main-menu-group-spec.ts`.
 *
 * 후속 메뉴 진입점 확장으로 카탈로그가 166개까지 늘어난 뒤, 툴벨트 전용이던
 * 검수·미리보기 3종은 View 중복이 제거되어 Animation/Comic 메뉴의 단일 행과
 * "프로젝트 센터" 시트가 소유한다(메뉴당 한 문 원칙).
 *
 * Measured 2026-08-09 against:
 * - `studio-main-menu-items-*.ts`     17 rendered groups / 169 items
 * - `studio-edit-controls.ts`         STUDIO_EDIT_MENU_COMMANDS, 20 entries
 * - `studio-quick-access-integration.ts` STUDIO_QUICK_ACCESS_COMMAND_IDS, 18
 * - `studio-quick-actions.ts`         QUICK_ACTION_IDS, 16
 * - `studio-app-settings.ts`          STUDIO_SHORTCUT_ACTIONS, 43
 * - `StudioShortcutsHelp.tsx`         GROUPS, 37 rows
 */

import type { CommandId } from "@toonstudio/studio-command-registry";

import type {
  StudioCommandCatalogEntry,
  StudioCommandSource,
  StudioCommandSourceInfo,
} from "./command-catalog/catalog-builders";
import { STUDIO_COMMAND_ENTRIES_DOCUMENT_VIEW } from "./command-catalog/catalog-entries-document-view";
import {
  STUDIO_COMMAND_ENTRIES_FILTER,
  STUDIO_COMMAND_ENTRIES_HELP_AND_WORKFLOW,
} from "./command-catalog/catalog-entries-filter-and-workflow";
import {
  STUDIO_COMMAND_ENTRIES_AI,
  STUDIO_COMMAND_ENTRIES_DRAWING_OPTIONS,
  STUDIO_COMMAND_ENTRIES_TOOLS_INSERT,
} from "./command-catalog/catalog-entries-tools-insert";

export type {
  StudioCommandCatalogEntry,
  StudioCommandConflict,
  StudioCommandConflictKind,
  StudioCommandOrigin,
  StudioCommandOriginStatus,
  StudioCommandSource,
  StudioCommandSourceInfo,
} from "./command-catalog/catalog-builders";
export { COMMAND_CONFLICTS } from "./command-catalog/catalog-conflicts";

/* ------------------------------------------------------------- inventories */

export const STUDIO_COMMAND_SOURCES: Readonly<
  Record<StudioCommandSource, StudioCommandSourceInfo>
> = Object.freeze({
  menu: {
    label: "메인 메뉴",
    file: "apps/web/src/domains/creator/studio-main-menu-items-document.ts",
    extraFiles: [
      "apps/web/src/domains/creator/studio-help-menu-items.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-animation.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-artwork.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-authoring.ts",
      "apps/web/src/domains/creator/studio-main-menu-items-brush.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-collaboration.ts",
      "apps/web/src/domains/creator/studio-main-menu-items-filter.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-production.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-project.ts",
      "apps/web/src/domains/creator/studio-main-menu-items-selection.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-story.ts",
      "apps/web/src/domains/creator/workspace/main-menu-items-workspace.ts",
    ],
    declarationRef:
      "studio-main-menu-item-routing.ts (STUDIO_MENU_ITEM_BUILDERS) + studio-main-menu-items-*.ts",
    // 08-25 메뉴 재배치 +5 · 08-27 View 중복 −5 · 09-03 보조·AI·현지화 +3 · 09-17 규격 +5 · 10-15 비교 검수 +1 · 3D 캐릭터 통합 −1 · 간단히/모든도구 +2 · 올가미로 요소 고르기 +1 · 열었을 때와 비교 +1.
    measuredCount: 206,
  },
  "edit-menu": {
    label: "편집 메뉴 명령 테이블",
    file: "apps/web/src/domains/creator/studio-edit-controls.ts",
    declarationRef: "studio-edit-controls.ts:6-111 (STUDIO_EDIT_MENU_COMMANDS)",
    measuredCount: 20,
  },
  "quick-access": {
    label: "⇧Q 빠른 액세스 팔레트",
    file: "apps/web/src/domains/creator/studio-quick-access-integration.ts",
    declarationRef:
      "studio-quick-access-integration.ts:10-28 (STUDIO_QUICK_ACCESS_COMMAND_IDS)",
    measuredCount: 19,
  },
  radial: {
    label: "라디얼 퀵 액션",
    file: "apps/web/src/domains/creator/studio-quick-actions.ts",
    declarationRef: "studio-quick-actions.ts:19-35 (QUICK_ACTION_IDS)",
    measuredCount: 16,
  },
  keymap: {
    label: "커스터마이즈 키맵",
    file: "apps/web/src/domains/creator/studio-app-settings.ts",
    declarationRef: "studio-app-settings.ts:82-117 (STUDIO_SHORTCUT_ACTIONS)",
    measuredCount: 43,
  },
  "drawing-options": {
    label: "그리기 옵션 줄(행2)",
    file: "apps/web/src/domains/creator/studio-cuttoon-editor/studio-drawing-option-commands.ts",
    declarationRef: "studio-drawing-option-commands.ts (STUDIO_DRAWING_OPTION_CATALOG_ROWS)",
    measuredCount: 11,
  },
  help: {
    label: "단축키 도움말",
    file: "apps/web/src/domains/creator/StudioShortcutsHelp.tsx",
    declarationRef: "StudioShortcutsHelp.tsx:34-146 (GROUPS)",
    measuredCount: 37,
  },
});

/**
 * Menu items, qualified `<group>/<item>`, in declaration order.
 * Not importable at test time (the builder needs the whole StudioPage state), so
 * this snapshot plus a source-file drift guard stands in for a live import.
 */
export const STUDIO_MENU_ITEM_INVENTORY: readonly string[] = Object.freeze([
  // file save/import/export (9) — studio-main-menu-items-document.ts
  "file/save-draft",
  "file/import-json",
  "file/import-psd",
  "file/import-ora-cbz",
  "file/project",
  "file/export",
  "file/copy-image",
  "file/export-json",
  "file/export-archive",
  // file, Wave E (5) — studio-main-menu-items-project.ts. The 프로젝트 센터
  // sheet was the only door to these, and it is `max-sm:hidden`.
  "file/quick-start",
  "file/checkpoints",
  "file/publish-preflight",
  "file/publish-package",
  "file/rights-manifest",
  // Optional publication stays last in the save-first File lifecycle.
  "file/publish",
  // edit (12) — spread from STUDIO_EDIT_MENU_COMMANDS
  "edit/undo",
  "edit/redo",
  "edit/cut",
  "edit/copy",
  "edit/paste",
  "edit/paste-in-place",
  "edit/paste-file",
  "edit/clear-selection",
  "edit/duplicate",
  "edit/history",
  "edit/pen-pressure",
  "edit/app-settings",
  // edit, Wave E (1) — studio-main-menu-items-project.ts
  "edit/auto-actions",
  // view (17)
  "view/zoom-in",
  "view/zoom-out",
  "view/flip-horizontal",
  "view/rotate-left",
  "view/rotate-right",
  "view/reset-rotation",
  "view/fit",
  "view/actual-pixels",
  "view/fullscreen",
  "view/color-vision-original",
  "view/color-vision-grayscale",
  "view/color-vision-protanopia",
  "view/color-vision-deuteranopia",
  "view/color-vision-tritanopia",
  "view/save-current-view",
  "view/restore-view",
  "view/compare-opening",
  "view/production-insights",
  // 검수·미리보기 3종 — 툴벨트에서 승격(studio-project-review-actions.ts 주석).
  // view, Wave E (2) — studio-main-menu-items-authoring.ts
  "view/navigator",
  "view/underlay",
  // canvas (2) — lifted out of view
  "canvas/canvas-rulers",
  "canvas/perspective-guide",
  // canvas authoring surfaces — current-document controls plus exact platform resize actions
  "canvas/canvas-settings",
  "canvas/webtoon-guides",
  "canvas/grid",
  "canvas/apply-webtoon-vertical",
  "canvas/apply-webtoon-naver",
  "canvas/apply-webtoon-kakao",
  "canvas/apply-webtoon-canvas",
  "canvas/sticky-note",
  // layer (9) — lifted out of edit, insert and view; Mask/Clipping is Wave D's own row
  "layer/image",
  "layer/adjustment",
  "layer/bring-front",
  "layer/bring-forward",
  "layer/send-back",
  "layer/send-backward",
  "layer/crop-layer",
  "layer/clipping-mask",
  "layer/mask",
  // CSP 경계 효과(fuchi) 진입점 — 187 → 188 (2026-08-20).
  "layer/border-effect",
  "layer/reset-local-visibility",
  // 선택 도구 8개, 퀵 마스크, 요소 올가미, 선택 편집 명령 3개
  "select/marquee-rect",
  "select/marquee-ellipse",
  "select/lasso",
  "select/poly-lasso",
  "select/magic-wand",
  "select/quick-select",
  "select/selection-brush",
  "select/color-range",
  "select/quick-mask",
  "select/object-lasso",
  "select/select-all",
  "select/deselect",
  "select/invert-selection",
  // transform (1) — §15.3 group that shipped nothing until Wave D
  "transform/pixel-transform",
  // brush (13) — former `draw` group + §15.3 Brush doors + pixel/silk from the
  // retired floating creative-modes pill.
  "brush/pen",
  "brush/eraser",
  "brush/fill",
  "brush/smart-shape",
  "brush/correct-current-stroke",
  "brush/preset-browser",
  "brush/brush-studio",
  "brush/natural-media",
  "brush/my-brushes",
  "brush/import-pack",
  "brush/bg",
  "brush/style",
  "brush/pixel-art",
  "brush/silk-flow",
  // filter (52) — 마지막 필터 + 코어 5 + 레이어 보정 2 + 필터 팩 44.
  // 순서는 렌더링 순서다: orderStudioFilterMenuItems 가 #771(c9ef0ff7, 7bda3fbec 에서 배선)의
  // 용도별 분류로 구간을 나눈다 — 마지막 필터, STUDIO_FILTER_DIALOG_GROUP_ORDER 순의 다이얼로그
  // 종류, 그리고 공유 분류 밖에 남는 레이어 보정 2행. 메뉴가 그 순서를 렌더링하므로 여기
  // 순서를 임의로 바꾸면 studio-main-menu-groups.test.ts 의 순서 가드가 즉시 깨진다.
  "filter/last-filter",
  "filter/brightness-contrast",
  "filter/color-curves",
  "filter/hue-saturation-brightness",
  "filter/color-to-alpha",
  "filter/duotone",
  "filter/gaussian-blur",
  "filter/motion-blur",
  "filter/radial-blur",
  "filter/zoom-blur",
  "filter/lens-blur",
  "filter/field-iris-blur",
  "filter/tilt-shift-blur",
  "filter/selective-gaussian-blur",
  "filter/tileable-blur",
  "filter/surface-blur",
  "filter/threshold",
  "filter/line-cleanup",
  "filter/screentone-removal",
  "filter/jpeg-artifact-reduction",
  "filter/edge-aware-denoise",
  "filter/dust-scratches",
  "filter/difference-of-gaussians",
  "filter/chromatic-aberration",
  "filter/vignette",
  "filter/lens-flare",
  "filter/god-rays",
  "filter/mosaic",
  "filter/emboss",
  "filter/solarize",
  "filter/oil-paint",
  "filter/pointillize",
  "filter/stained-glass",
  "filter/poster-edges",
  "filter/photocopy",
  "filter/glitch",
  "filter/scanline",
  "filter/noise-add",
  "filter/film-grain-pro",
  "filter/salt-pepper",
  "filter/rgb-noise",
  "filter/perlin-texture",
  "filter/normal-map",
  "filter/wave-warp",
  "filter/ripple-warp",
  "filter/fisheye",
  "filter/twirl",
  "filter/pinch-bloat",
  "filter/lens-distortion",
  "filter/polar-coordinates",
  "filter/levels",
  "filter/tone-curve",
  // vector (2) — lifted out of insert, plus the eraser's vector mode
  "vector/elements",
  "vector/erase-to-intersection",
  // text (5) — lifted out of insert, plus the two dialogue panels and the QA door
  "text/bubble",
  "text/text",
  "text/dialogue-batch",
  "text/dialogue-translate",
  "text/localization-qa",
  // comic (3) — lifted out of insert and view
  "comic/page",
  "comic/page-sequence",
  "comic/collage",
  // comic, Wave E (7) — studio-main-menu-items-production.ts
  "comic/tone",
  "comic/writer-room",
  "comic/storyboard",
  "comic/story-bible",
  "comic/continuity",
  "comic/scroll-preview",
  "comic/animatic",
  "comic/webtoon-assistant",
  "comic/ai-super-suite",
  // animation (3) — the group left the never-rendered list in Wave E
  "animation/timeline",
  "animation/frame-anim",
  "animation/onion-skin",
  // 3d (5) — insert tools + 캐릭터 셰이퍼 + sculpt workbench (was creative-modes pill)
  "3d/bg3d",
  "3d/mannequin3d",
  "3d/character",
  "3d/model",
  // collaboration (5) — Wave E doors + ephemeral whiteboard + 비교 검수 보내기
  "collaboration/team",
  "collaboration/comments",
  "collaboration/page-review",
  "collaboration/send-to-compare",
  "collaboration/ephemeral-board",
  // window (15) — lifted out of view and insert; the command bar toggle (§15.3
  // Action Bar, CSP 커맨드 바) joined when the menubar history cluster became a
  // user-configurable slotted strip (186 → 187).
  "window/density-simple", "window/density-focus",
  "window/density-full", "window/all-tools",
  "window/left-panel",
  "window/right-panel",
  "window/wide",
  "window/canvas-only",
  "window/quick-access-palette",
  "window/command-bar",
  "window/template",
  "window/reference-window",
  "window/tools-companion", "window/device-guide",
  // ai (3)
  "ai/ai-assist",
  "ai/stock",
  "ai/integrations",
  // help (9) — Wave "Help 그룹 신설"이 §15.3 Help 8행에 문을 냈다.
  // 기능 튜토리얼 도달성(first-run F4.4)으로 학습 항목을 그룹 최상단에 고정했다.
  "help/feature-tutorials",
  "help/shortcuts",
  "help/command-search",
  "help/terminology-search",
  "help/current-tool",
  "help/diagnostics",
  "help/recovery",
  "help/licenses",
  "help/bug-report",
]);

/* ----------------------------------------------------------------- catalog */

export const STUDIO_COMMAND_CATALOG: readonly StudioCommandCatalogEntry[] =
  Object.freeze([
    ...STUDIO_COMMAND_ENTRIES_DOCUMENT_VIEW,
    ...STUDIO_COMMAND_ENTRIES_TOOLS_INSERT,
    ...STUDIO_COMMAND_ENTRIES_FILTER,
    ...STUDIO_COMMAND_ENTRIES_AI,
    ...STUDIO_COMMAND_ENTRIES_HELP_AND_WORKFLOW,
    ...STUDIO_COMMAND_ENTRIES_DRAWING_OPTIONS,
  ]);

/**
 * Source rows that intentionally have **no** catalog entry, with the reason.
 * Empty means the five lists are 100% covered; the coverage test asserts that
 * every uncovered row is listed here rather than silently dropped.
 */
export const STUDIO_COMMAND_CATALOG_UNCOVERED: readonly {
  source: StudioCommandSource;
  nativeId: string;
  reason: string;
}[] = Object.freeze([]);

/* ----------------------------------------------------------------- lookups */

/** Catalog entries that claim the given source list row. */
export function findCatalogEntriesBySource(
  source: StudioCommandSource,
  nativeId: string,
): StudioCommandCatalogEntry[] {
  return STUDIO_COMMAND_CATALOG.filter((entry) =>
    entry.origins.some(
      (origin) => origin.source === source && origin.nativeId === nativeId,
    ),
  );
}

/** All native ids the catalog claims for a source list, deduplicated. */
export function catalogNativeIds(source: StudioCommandSource): string[] {
  const ids = new Set<string>();
  for (const entry of STUDIO_COMMAND_CATALOG) {
    for (const origin of entry.origins) {
      if (origin.source === source && origin.status !== "legacy") ids.add(origin.nativeId);
    }
  }
  return [...ids];
}

/** Canonical chord → command ids. Only conflicts declared above may repeat. */
export function catalogShortcutIndex(): Map<string, CommandId[]> {
  const index = new Map<string, CommandId[]>();
  for (const entry of STUDIO_COMMAND_CATALOG) {
    if (!entry.shortcut) continue;
    const bucket = index.get(entry.shortcut);
    if (bucket) bucket.push(entry.id);
    else index.set(entry.shortcut, [entry.id]);
  }
  return index;
}
