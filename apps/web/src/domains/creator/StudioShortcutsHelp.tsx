// 창작 스튜디오 키보드 단축키 도움말 — "?" 키 또는 단축키 버튼으로 토글.
// StudioPage 내부 상태에 의존하지 않는 자체완결 모달(open/onClose만 받음).
// optional `shortcuts` prop이 있으면 커스터마이즈된 코드를 formatStudioShortcutChord로 표시.
import { BookOpen, Hand, MousePointer2, RotateCcw, Search, Settings2, X } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  defaultStudioAppSettings,
  formatStudioShortcutChord,
  loadStudioAppSettings,
  saveStudioAppSettings,
  studioAppSettingsStorage,
  type StudioAppSettingsStorage,
  type StudioShortcutActionId,
} from "./studio-app-settings";
import {
  studioSearchTextMatches,
  tokenizeStudioSearchQuery,
} from "./workspace/search-text";
import {
  STUDIO_SHORTCUT_CONTEXT_RULES,
  autoResolveStudioShortcutConflicts,
  resolveStudioShortcutRowConflictStatus,
} from "./shortcuts/studio-shortcut-conflict-guide";
import {
  StudioShortcutConflictBanner,
  StudioShortcutContextComparisonSection,
} from "./shortcuts/StudioShortcutContextAndConflictSection";
import { SHORTCUT_HELP_COPY } from "./shortcuts/studio-shortcuts-help-copy";
import { useShortcutActionName } from "./shortcuts/use-studio-shortcut";

import { useI18n, useT } from "@/shared/lib/i18n";

const STUDIO_SHORTCUT_PRESET_STORAGE_KEY = "toonstudio-studio-shortcut-preset:v1";

export type StudioShortcutPresetId =
  | "toonstudio-default"
  | "clip-studio"
  | "photoshop"
  | "procreate-web";

export interface StudioShortcutPresetSpec {
  readonly id: StudioShortcutPresetId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly overrides: Readonly<Partial<Record<StudioShortcutActionId, string>>>;
}

const STUDIO_SHORTCUT_PRESET_SPECS: readonly StudioShortcutPresetSpec[] = [
  {
    id: "toonstudio-default",
    labelKo: "ToonStudio 기본",
    labelEn: "ToonStudio Default",
    overrides: {},
  },
  {
    id: "clip-studio",
    labelKo: "클립스튜디오 호환",
    labelEn: "Clip Studio Compatible",
    overrides: {
      "tool-pen": "P",
      "tool-pixel": "B",
      "flip-canvas": "H",
      "toggle-transparent-color": "C",
      "tool-crop": "Shift+C",
    },
  },
  {
    id: "photoshop",
    labelKo: "포토샵 호환",
    labelEn: "Photoshop Compatible",
    overrides: {
      "tool-pen": "B",
      "tool-eraser": "E",
      redo: "Mod+Shift+Z",
      "flip-canvas": "Shift+H",
      "quick-hud": "Shift+Space",
    },
  },
  {
    id: "procreate-web",
    labelKo: "프로크리에이트·웹 호환",
    labelEn: "Procreate & Web Compatible",
    overrides: {
      "tool-pen": "B",
      "tool-eraser": "E",
      "quick-hud": "Space",
      "flip-canvas": "H",
      "fit-view": "Mod+0",
    },
  },
] as const;

function readStoredStudioShortcutPreset(
  storage: StudioAppSettingsStorage | null | undefined = studioAppSettingsStorage(),
): StudioShortcutPresetId {
  if (!storage) return "toonstudio-default";
  try {
    const raw = storage.getItem(STUDIO_SHORTCUT_PRESET_STORAGE_KEY);
    const match = STUDIO_SHORTCUT_PRESET_SPECS.find((spec) => spec.id === raw);
    return match ? match.id : "toonstudio-default";
  } catch {
    return "toonstudio-default";
  }
}

function writeStoredStudioShortcutPreset(
  presetId: StudioShortcutPresetId,
  storage: StudioAppSettingsStorage | null | undefined = studioAppSettingsStorage(),
): Record<StudioShortcutActionId, string> {
  const spec =
    STUDIO_SHORTCUT_PRESET_SPECS.find((item) => item.id === presetId) ??
    STUDIO_SHORTCUT_PRESET_SPECS[0]!;
  const nextShortcuts: Record<StudioShortcutActionId, string> = {
    ...defaultStudioAppSettings().shortcuts,
    ...spec.overrides,
  };
  if (storage) {
    try {
      storage.setItem(STUDIO_SHORTCUT_PRESET_STORAGE_KEY, spec.id);
    } catch {
      // 저장소 용량·권한 제한 환경에서도 메모리 전환은 계속 허용한다.
    }
    const current = loadStudioAppSettings(storage);
    saveStudioAppSettings(storage, {
      ...current,
      shortcuts: nextShortcuts,
    });
  }
  try {
    if (typeof CustomEvent === "function") {
      globalThis.dispatchEvent?.(
        new CustomEvent("toonspectrum:studio-shortcut-preset-change", {
          detail: { presetId: spec.id, shortcuts: nextShortcuts },
        }),
      );
    }
  } catch {
    // SSR·최소 테스트 환경에서는 이벤트 전파를 생략한다.
  }
  return nextShortcuts;
}


interface ShortcutRow {
  keys: string;
  keysKey?: string;
  /** 비우면 `actionId`의 이름을 쓴다. */
  labelKey?: string;
  /** Korean/common-product synonyms used only by the local help search. */
  searchAliases?: readonly string[];
  /** Single customizable action (replaces keys when remapped). */
  actionId?: StudioShortcutActionId;
  /** Multi-chord rows (e.g. brush smaller/larger). */
  actionIds?: readonly StudioShortcutActionId[];
}

interface ShortcutGroup {
  titleKey: string;
  rows: ShortcutRow[];
}

// 표시는 macOS ⌘ 기준 + Windows/Linux는 Ctrl로 읽으면 됨.
const GROUPS: ShortcutGroup[] = [
  {
    titleKey: "studio.shortcuts.group.drawing",
    rows: [
      {
        keys: "B",
        labelKey: "studio.shortcuts.row.drawing.pen",
        actionId: "tool-pen",
        searchAliases: ["브러시", "붓", "그리기", "brush", "draw"],
      },
      {
        keys: "E",
        labelKey: "studio.shortcuts.row.drawing.eraser",
        actionId: "tool-eraser",
        searchAliases: ["삭제", "지우기", "erase", "delete"],
      },
      {
        keys: "N · ⇧N",
        labelKey: "studio.shortcuts.row.drawing.blendWet",
        actionIds: ["tool-blend", "tool-wet-mix"],
        searchAliases: ["스머지", "문지르기", "혼색", "물감", "색 섞기", "smudge", "blend", "wet mix"],
      },
      {
        keys: "O",
        labelKey: "studio.shortcuts.row.drawing.dodgeBurn",
        actionId: "tool-dodge-burn",
        searchAliases: ["닷지", "번", "스펀지", "밝게", "어둡게", "채도", "dodge", "burn", "sponge"],
      },
      {
        keys: "[ · ]",
        labelKey: "studio.shortcuts.row.drawing.brushSize",
        actionIds: ["brush-smaller", "brush-larger"],
      },
      { keys: "⇧ [ · ⇧ ]", labelKey: "studio.shortcuts.row.drawing.brushSizeStep" },
      { keys: "⌥ [ · ⌥ ]", labelKey: "studio.shortcuts.row.drawing.opacity" },
      { keys: "1–6", labelKey: "studio.shortcuts.row.drawing.recentBrushSlots" },
      { keys: "⇧ 1–6", labelKey: "studio.shortcuts.row.drawing.saveBrushSlot" },
      {
        keys: "⇧ + 드래그",
        keysKey: "studio.shortcuts.keys.shiftDrag",
        labelKey: "studio.shortcuts.row.drawing.straighten",
      },
      { keys: "X", labelKey: "studio.shortcuts.row.drawing.swapColors", actionId: "swap-colors" },
    ],
  },
  {
    titleKey: "studio.shortcuts.group.edit",
    rows: [
      {
        keys: "T",
        labelKey: "studio.shortcuts.row.edit.text",
        actionId: "tool-lettering",
        searchAliases: ["글자", "대사", "텍스트", "text", "lettering", "dialogue"],
      },
      { keys: "⌘ Enter", labelKey: "studio.shortcuts.row.edit.confirmBubble" },
      { keys: "⌘Z", labelKey: "studio.shortcuts.row.edit.undo", actionId: "undo" },
      { keys: "⌘⇧Z · ⌘Y", labelKey: "studio.shortcuts.row.edit.redo", actionId: "redo" },
      { keys: "⌘X · ⌘C", labelKey: "studio.shortcuts.row.edit.cutCopy" },
      { keys: "⌘V · ⌘⇧V", labelKey: "studio.shortcuts.row.edit.paste" },
      { keys: "⌘A", labelKey: "studio.shortcuts.row.edit.selectAll" },
      { keys: "⌘D", labelKey: "studio.shortcuts.row.edit.deselect", actionId: "deselect-pixels" },
      { keys: "⌘⇧I", labelKey: "studio.shortcuts.row.edit.invert", actionId: "invert-pixels" },
      {
        // 단독 `Q` 는 퀵 마스크만의 화음이다. 색각 검수 흑백 명암이 같은 `Q` 를 주장하던
        // 충돌(`q-quickmask-vs-grayscale`)은 2026-08-08 에 grayscale 을 `⌥Q` 로 옮겨
        // 해소했다 — 이 행과 선택 메뉴의 배지가 이제 같은 것을 가리킨다.
        keys: "Q",
        labelKey: "studio.shortcuts.row.edit.quickMask",
        searchAliases: ["퀵 마스크", "퀵마스크", "마스크로 칠하기", "quick mask", "quickmask"],
      },
      { keys: "⌘J", labelKey: "studio.shortcuts.row.edit.duplicate", actionId: "duplicate-layer" },
      {
        keys: "G",
        labelKey: "studio.shortcuts.row.edit.fill",
        actionId: "tool-fill",
        searchAliases: ["페인트 버킷", "버킷", "색 채우기", "paint bucket", "fill"],
      },
      { keys: "Delete · ⌫", labelKey: "studio.shortcuts.row.edit.delete" },
      { keys: "Esc", labelKey: "studio.shortcuts.row.edit.cancel" },
    ],
  },
  {
    titleKey: "studio.shortcuts.group.layers",
    rows: [
      { keys: "⌘] · ⌘⇧]", labelKey: "studio.shortcuts.row.layers.forward" },
      { keys: "⌘⇧[ · ⌘[", labelKey: "studio.shortcuts.row.layers.backward" },
      { keys: "⌘E", actionId: "merge-layer-down" },
      { keys: "⌘G", actionId: "group-layers" },
      {
        keys: "방향키",
        keysKey: "studio.shortcuts.keys.arrowKeys",
        labelKey: "studio.shortcuts.row.layers.move1px",
      },
      {
        keys: "⇧ + 방향키",
        keysKey: "studio.shortcuts.keys.shiftArrowKeys",
        labelKey: "studio.shortcuts.row.layers.move10px",
      },
    ],
  },
  {
    titleKey: "studio.shortcuts.group.view",
    rows: [
      { keys: "⌘ +", labelKey: "studio.shortcuts.row.view.zoomIn" },
      { keys: "⌘ −", labelKey: "studio.shortcuts.row.view.zoomOut" },
      { keys: "⌘0", actionId: "fit-view" },
      { keys: "⌘1", actionId: "actual-size-view" },
      {
        keys: "⌘ + 휠",
        keysKey: "studio.shortcuts.keys.commandWheel",
        labelKey: "studio.shortcuts.row.view.zoomAtPointer",
      },
      {
        keys: "Space + 드래그",
        keysKey: "studio.shortcuts.keys.spaceDrag",
        labelKey: "studio.shortcuts.row.view.pan",
      },
      {
        keys: "⇧ + Wheel",
        labelKey: "studio.shortcuts.row.view.pan",
        searchAliases: [
          "가로 스크롤",
          "가로 이동",
          "좌우 이동",
          "horizontal scroll",
          "horizontal pan",
          "shift wheel",
        ],
      },
      { keys: "`", labelKey: "studio.shortcuts.row.view.toggleCanvas", actionId: "toggle-chrome" },
      { keys: "⌥H", labelKey: "studio.shortcuts.row.view.flipCanvas", actionId: "flip-canvas" },
      { keys: "?", labelKey: "studio.shortcuts.row.view.help", actionId: "shortcuts-help" },
    ],
  },
];

const FAMILIAR_OPERATION_ICONS = {
  select: MousePointer2,
  view: Hand,
  recover: RotateCcw,
} as const;

function displayKeysForRow(
  row: Pick<ShortcutRow, "keys" | "actionId" | "actionIds">,
  shortcuts: Partial<Record<StudioShortcutActionId, string>> | Record<string, string> | undefined
): string {
  if (!shortcuts) return row.keys;
  if (row.actionId) {
    if (!Object.prototype.hasOwnProperty.call(shortcuts, row.actionId)) return row.keys;
    const chord = shortcuts[row.actionId];
    if (typeof chord !== "string") return row.keys;
    return formatStudioShortcutChord(chord);
  }
  if (row.actionIds && row.actionIds.length > 0) {
    const parts = row.actionIds.map((id) => {
      if (!Object.prototype.hasOwnProperty.call(shortcuts, id)) return null;
      const chord = shortcuts[id];
      if (typeof chord !== "string") return null;
      return formatStudioShortcutChord(chord);
    });
    if (parts.every((p) => p !== null)) {
      return parts.join(" · ");
    }
  }
  return row.keys;
}

function isShortcutHelpEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, [role="textbox"]')) return true;
  const contentEditable = target.closest("[contenteditable]");
  return contentEditable !== null
    && contentEditable.getAttribute("contenteditable")?.toLocaleLowerCase() !== "false";
}

export function StudioShortcutsHelp({
  open,
  onClose,
  shortcuts,
  onApplyShortcuts,
  onOpenShortcutSettings,
}: {
  open: boolean;
  onClose: () => void;
  /** Optional app-settings shortcut map; remapped chords are shown via formatStudioShortcutChord. */
  shortcuts?: Partial<Record<StudioShortcutActionId, string>> | Record<string, string>;
  onApplyShortcuts?: (nextShortcuts: Record<StudioShortcutActionId, string>) => void;
  onOpenShortcutSettings?: () => void;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const closeFromEffect = useEffectEvent(onClose);
  const t = useT();
  const nameOf = useShortcutActionName();
  const labelOf = (row: ShortcutRow) => (row.labelKey ? t(row.labelKey) : row.actionId ? nameOf(row.actionId) : "");
  const language = useI18n((state) => state.lang);
  const isKo = language.toLocaleLowerCase().startsWith("ko");
  const copy = isKo ? SHORTCUT_HELP_COPY.ko : SHORTCUT_HELP_COPY.en;
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroupKey, setSelectedGroupKey] = useState<string>("all");
  const [activePreset, setActivePreset] = useState<StudioShortcutPresetId>(() => readStoredStudioShortcutPreset());
  const [localShortcutsOverride, setLocalShortcutsOverride] =
    useState<Record<StudioShortcutActionId, string> | null>(null);
  const activePresetSpec =
    STUDIO_SHORTCUT_PRESET_SPECS.find((spec) => spec.id === activePreset) ?? STUDIO_SHORTCUT_PRESET_SPECS[0]!;
  const effectiveShortcuts =
    shortcuts !== undefined
      ? (onApplyShortcuts ? shortcuts : (localShortcutsOverride ?? shortcuts))
      : localShortcutsOverride ?? (activePreset === "toonstudio-default"
        ? undefined
        : { ...defaultStudioAppSettings().shortcuts, ...activePresetSpec.overrides });

  const applyResolvedShortcuts = (nextShortcuts: Record<StudioShortcutActionId, string>) => {
    const storage = studioAppSettingsStorage();
    if (storage) {
      const current = loadStudioAppSettings(storage);
      saveStudioAppSettings(storage, { ...current, shortcuts: nextShortcuts });
    }
    setLocalShortcutsOverride(nextShortcuts);
    onApplyShortcuts?.(nextShortcuts);
  };

  const selectShortcutPreset = (presetId: StudioShortcutPresetId) => {
    const nextShortcuts = writeStoredStudioShortcutPreset(presetId);
    setActivePreset(presetId);
    setLocalShortcutsOverride(nextShortcuts);
    onApplyShortcuts?.(nextShortcuts);
  };

  const searching = tokenizeStudioSearchQuery(searchQuery).length > 0;
  const matchingContextRuleCount = STUDIO_SHORTCUT_CONTEXT_RULES.filter((rule) =>
    !searching
      ? true
      : studioSearchTextMatches(searchQuery, [
          rule.keysLabelKo,
          rule.canvasBehaviorKo,
          rule.canvasBehaviorEn,
          rule.textEditBehaviorKo,
          rule.textEditBehaviorEn,
          rule.visibleAlternativeKo,
          rule.visibleAlternativeEn,
          ...rule.searchAliases,
        ]),
  ).length;
  // 매칭 규칙은 통합 Command Search 와 같은 `studio-search-text` 를 쓴다.
  // 감사 §2.8 이 "네 검색창이 서로 다르게 판단한다"를 결함으로 셌다.
  const visibleGroups = GROUPS.filter((group) => searching || selectedGroupKey === "all" || group.titleKey === selectedGroupKey)
    .map((group) => ({
      ...group,
      rows: group.rows.filter((row) =>
        studioSearchTextMatches(searchQuery, [
          t(group.titleKey),
          labelOf(row),
          row.keysKey ? t(row.keysKey) : displayKeysForRow(row, effectiveShortcuts),
          ...(row.searchAliases ?? []),
        ]),
      ),
    }))
    .filter((group) => group.rows.length > 0);
  const visibleShortcutCount = visibleGroups.reduce((count, group) => count + group.rows.length, 0);

  // 진짜 modal 계약: 포커스 진입·순환·복원, 배경 inert, 스크롤 잠금을 한 생명주기로 관리한다.
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    openerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const overlay = overlayRef.current;
    const inertStates: Array<readonly [HTMLElement, boolean]> = [];
    for (const child of document.body.children) {
      if (!(child instanceof HTMLElement) || child === overlay) continue;
      inertStates.push([child, child.inert]);
      child.inert = true;
    }
    const focusFrame = requestAnimationFrame(() => closeButtonRef.current?.focus({ preventScroll: true }));

    const onKeyDown = (event: KeyboardEvent) => {
      const closeShortcutRequested = event.key === "Escape" || event.key === "?";
      if (closeShortcutRequested && (event.isComposing || event.keyCode === 229)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        closeFromEffect();
        return;
      }
      if (event.key === "?" && !isShortcutHelpEditableTarget(event.target)) {
        event.preventDefault();
        closeFromEffect();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ) ?? [])].filter((element) => !element.hidden && element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current?.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      for (const [element, wasInert] of inertStates) element.inert = wasInert;
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  const content = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[110] flex items-end justify-center bg-canvas/75 p-0 sm:items-center sm:p-6"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("studio.shortcuts.close")}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        className="relative z-10 flex max-h-[min(92dvh,46rem)] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-panel pb-[env(safe-area-inset-bottom)] shadow-xl [word-break:keep-all] sm:rounded-2xl sm:pb-0"
        role="dialog"
        aria-modal="true"
        aria-labelledby="studio-shortcuts-title"
        data-studio-shortcut-boundary="true"
        tabIndex={-1}
      >
        <div className="shrink-0 border-b border-line/60 bg-gradient-to-br from-accent-soft/30 via-panel to-panel px-4 pb-3 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p id="studio-shortcuts-title" className="text-sm font-bold text-fg">{t("studio.shortcuts.title")}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                {copy.subtitle}
              </p>
              {onOpenShortcutSettings ? (
                <button
                  type="button"
                  onClick={onOpenShortcutSettings}
                  className="mt-2 inline-flex min-h-11 touch-manipulation items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
                >
                  <Settings2 className="size-3.5" aria-hidden />
                  {copy.changeKeys}
                </button>
              ) : null}
            </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="grid size-11 min-h-11 min-w-11 place-items-center rounded-xl border border-line text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X size={14} aria-hidden />
          </button>
          </div>
          <div className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 text-fg-2 shadow-sm focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/15">
            <Search className="size-4 shrink-0 text-fg-3" aria-hidden />
            <label htmlFor="studio-shortcuts-search" className="sr-only">{copy.searchLabel}</label>
            <input
              id="studio-shortcuts-search"
              type="search"
              role="searchbox"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.currentTarget.value)}
              placeholder={copy.searchPlaceholder}
              aria-label={copy.searchLabel}
              className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="grid size-11 min-h-11 min-w-11 shrink-0 touch-manipulation place-items-center rounded-lg text-fg-3 hover:bg-raised hover:text-fg pointer-coarse:size-11"
                aria-label={copy.clearSearch}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <StudioShortcutConflictBanner
            shortcuts={effectiveShortcuts ?? defaultStudioAppSettings().shortcuts}
            isKo={isKo}
            onAutoResolve={() => {
              const base: Record<StudioShortcutActionId, string> = {
                ...defaultStudioAppSettings().shortcuts,
                ...(effectiveShortcuts as Partial<Record<StudioShortcutActionId, string>> | undefined),
              };
              applyResolvedShortcuts(autoResolveStudioShortcutConflicts(base));
            }}
            onOpenShortcutSettings={onOpenShortcutSettings}
          />
          {!searching ? (
            <>
              <section
                aria-labelledby="studio-top8-cheatsheet-title"
                data-studio-top8-cheatsheet="true"
                className="mb-3 rounded-xl border border-accent/35 bg-accent-soft/20 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="studio-top8-cheatsheet-title" className="text-xs font-bold text-fg">
                    {copy.top8Title}
                  </h3>
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-accent">
                    TOP 8
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {copy.top8Shortcuts.map((item) => (
                    <div
                      key={item.keys}
                      className="flex flex-col justify-between rounded-lg border border-line/70 bg-card px-2.5 py-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
                        <span className="text-xs font-bold text-fg">{item.label}</span>
                        <kbd className="shrink-0 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-xs font-semibold text-accent">
                          {displayKeysForRow(item, effectiveShortcuts)}
                        </kbd>
                      </div>
                      <span className="mt-0.5 text-xs text-fg-3">{item.detail}</span>
                    </div>
                  ))}
                </div>
                <div
                  data-studio-competitor-alias-tip="true"
                  className="mt-2.5 rounded-lg border border-line/70 bg-panel/90 px-2.5 py-2"
                >
                  <p className="text-xs font-bold text-fg">{copy.migrationTitle}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-fg-3">
                    {copy.migrationBody}
                  </p>
                  <div
                    role="group"
                    aria-label={
                      isKo
                        ? "경쟁사 단축키 프리셋 1클릭 전환"
                        : "1-click competitor shortcut preset switcher"
                    }
                    className="mt-2 flex flex-wrap gap-1.5"
                  >
                    {STUDIO_SHORTCUT_PRESET_SPECS.map((spec) => {
                      const active = activePreset === spec.id;
                      return (
                        <button
                          key={spec.id}
                          type="button"
                          data-testid={`studio-shortcut-preset-${spec.id}`}
                          aria-pressed={active}
                          onClick={() => selectShortcutPreset(spec.id)}
                          className={`inline-flex min-h-11 touch-manipulation items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                            active
                              ? "border-accent bg-accent-soft text-accent"
                              : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                          }`}
                        >
                          {isKo ? spec.labelKo : spec.labelEn}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              <section aria-labelledby="studio-familiar-operations-title">
                <h3 id="studio-familiar-operations-title" className="text-xs font-semibold text-fg-2">
                  {copy.familiarTitle}
                </h3>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {copy.operations.map((operation) => {
                    const Icon = FAMILIAR_OPERATION_ICONS[operation.id];
                    return (
                      <article key={operation.id} className="rounded-xl border border-line/60 bg-card/70 p-2.5">
                        <div className="flex items-center gap-2">
                          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                            <Icon className="size-3.5" aria-hidden />
                          </span>
                          <h4 className="text-xs font-semibold text-fg">{operation.title}</h4>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed text-fg-3">{operation.body}</p>
                        <kbd className="mt-2 inline-flex rounded-md border border-line bg-canvas px-1.5 py-0.5 font-mono text-xs text-fg-2">
                          {operation.keys}
                        </kbd>
                      </article>
                    );
                  })}
                </div>
              </section>
              <StudioShortcutContextComparisonSection isKo={isKo} />
            </>
          ) : (
            <StudioShortcutContextComparisonSection isKo={isKo} searchQuery={searchQuery} compact />
          )}

          <section aria-labelledby="studio-shortcut-list-title" className={searching ? "" : "mt-4"}>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 id="studio-shortcut-list-title" className="text-xs font-semibold text-fg-2">
                  {searching ? copy.result(visibleShortcutCount + matchingContextRuleCount) : copy.allShortcuts}
                </h3>
                <span className="rounded-full border border-line bg-card px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-fg-3">
                  {visibleShortcutCount}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href="/studio/manual/shortcuts#shortcut-table"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
                >
                  <BookOpen className="size-3.5 text-accent" aria-hidden />
                  {isKo ? "전체 매뉴얼 · 용어표" : "Full manual"}
                </a>
                <span className="text-xs text-fg-3">{copy.toggleHint}</span>
              </div>
            </div>
            {!searching ? (
              <div
                role="group"
                aria-label={isKo ? "단축키 분류 바로가기" : "Filter shortcuts by group"}
                className="mb-3 flex flex-wrap gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={selectedGroupKey === "all"}
                  onClick={() => setSelectedGroupKey("all")}
                  className={`inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    selectedGroupKey === "all"
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                  }`}
                >
                  {isKo ? "전체" : "All"}
                </button>
                {GROUPS.map((group) => {
                  const active = selectedGroupKey === group.titleKey;
                  return (
                    <button
                      key={group.titleKey}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedGroupKey(group.titleKey)}
                      className={`inline-flex min-h-11 items-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                      }`}
                    >
                      {t(group.titleKey)}
                    </button>
                  );
                })}
              </div>
            ) : null}
          {visibleGroups.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
          {visibleGroups.map((g) => (
            <div key={g.titleKey}>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-fg-3">
                {t(g.titleKey)}
              </p>
              <ul className="space-y-1">
                {g.rows.map((r) => {
                  const rowConflict = r.actionId
                    ? resolveStudioShortcutRowConflictStatus(effectiveShortcuts, r.actionId)
                    : null;
                  return (
                    <li key={`${r.labelKey ?? r.actionId}:${r.keysKey ?? r.keys}`} className="flex items-center justify-between gap-3 text-xs text-fg-2">
                      <span className="min-w-0">
                        <span>{labelOf(r)}</span>
                        {rowConflict ? (
                          <span className="ml-1.5 inline-block rounded bg-warn/20 px-1 py-0.5 text-xs font-semibold text-fg">
                            {rowConflict.role === "winner" ? (isKo ? "우선 실행" : "Runs") : (isKo ? "가려짐" : "Shadowed")}
                          </span>
                        ) : null}
                      </span>
                      <kbd className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-xs ${rowConflict ? "border-warn/50 bg-warn/10 text-fg" : "border-line bg-card text-fg-3"}`}>
                        {r.keysKey && !r.actionId && !r.actionIds ? t(r.keysKey) : displayKeysForRow(r, effectiveShortcuts)}
                      </kbd>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
            </div>
          ) : matchingContextRuleCount === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-card/40 px-4 py-8 text-center">
              <p className="text-sm font-semibold text-fg">{copy.emptyTitle}</p>
              <p className="mt-1 text-xs leading-relaxed text-fg-3">{copy.emptyBody}</p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="mt-3 min-h-11 touch-manipulation rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:bg-raised pointer-coarse:min-h-11"
              >
                {copy.showAll}
              </button>
            </div>
          ) : null}
          </section>
          <p className="mt-4 border-t border-line/50 pt-3 text-xs leading-relaxed text-fg-3">
            {t("studio.shortcuts.notice")}
          </p>
        </div>
      </div>
    </div>
  );
  return typeof document === "undefined" ? content : createPortal(content, document.body);
}
