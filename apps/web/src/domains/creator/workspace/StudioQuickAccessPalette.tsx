import { Check, ChevronDown, ChevronUp, Command, LayoutGrid, List, Plus, RotateCcw, Search, Settings2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { localizeQuickAccessCatalog } from "./studio-quick-access-presentation";
import { StudioQuickAccessCommandIcon } from "./StudioQuickAccessCommandIcon";
import { usePaletteImeGuard } from "@/shared/lib/palette-ime-guard";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";

import {
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
  STUDIO_TOUCH_TARGET,
} from "../studio-panel-ui";
import {
  STUDIO_QUICK_ACCESS_DENSITIES,
  activateStudioQuickAccessSet,
  addStudioQuickAccessCommand,
  configureStudioQuickAccessView,
  normalizeStudioQuickAccessState,
  planStudioQuickAccessExecution,
  projectStudioQuickAccessSet,
  removeStudioQuickAccessCommand,
  reorderStudioQuickAccessCommand,
  restoreActiveStudioQuickAccessSetDefaults,
  searchStudioQuickAccessCommands,
  type StudioQuickAccessCommandMeta,
  type StudioQuickAccessDensity,
  type StudioQuickAccessProjectedCommand,
  type StudioQuickAccessState,
} from "../studio-quick-access";

import { cn } from "@/shared/lib/utils";

import { nextRovingIndex, quickAccessGridColumnCount } from "./studio-quick-access-keyboard";

export interface StudioQuickAccessPaletteProps {
  readonly commandFocusRequest?: { readonly commandId: string } | null;
  readonly state: StudioQuickAccessState;
  readonly catalog: readonly StudioQuickAccessCommandMeta[];
  readonly onStateChange: (state: StudioQuickAccessState) => void;
  readonly onExecute: (commandId: string, setId: string) => void;
  readonly className?: string;
}

const MAX_VISIBLE_CANDIDATES = 48;

type PendingChange = { setId: string; remove?: string };

function revealButton(button: HTMLButtonElement | null | undefined) {
  button?.focus({ preventScroll: true });
  button?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}

const commandSurfaceClass =
  "rounded-lg border border-line bg-card text-left text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:border-line/70 disabled:bg-card/55 disabled:text-fg-3";

function densityCommandClass(density: StudioQuickAccessDensity): string {
  if (density === "compact") return "min-h-11 gap-1.5 px-2 py-1.5 text-xs";
  if (density === "large") return "min-h-14 gap-2.5 px-3 py-2.5 text-sm";
  return "min-h-11 gap-2 px-2.5 py-2 text-xs";
}

/**
 * CLIP STUDIO-familiar Quick Access palette.
 *
 * Durable state and command authority remain controlled by the owner. This leaf owns only
 * transient customization/search/focus state and delegates every mutation and execution decision
 * to the pure `studio-quick-access` model.
 */
export function StudioQuickAccessPalette({
  state,
  commandFocusRequest,
  catalog: sourceCatalog,
  onStateChange,
  onExecute,
  className,
}: StudioQuickAccessPaletteProps) {
  const bt = useBilingual("studio.quickAccess");
  const descriptionsId = useId();
  const catalog = useMemo(() => localizeQuickAccessCatalog(sourceCatalog, bt), [sourceCatalog, bt]);
  const densityLabels = { compact: bt("좁게", "Compact"), comfortable: bt("보통", "Regular"), large: bt("넓게", "Roomy") };
  const current = normalizeStudioQuickAccessState(state);
  const projection = projectStudioQuickAccessSet(current, catalog);
  const activeSet = current.sets.find(({ id }) => id === current.activeSetId) ?? current.sets[0]!;
  const setLabel = (set: typeof activeSet) => set.id === "quick-access-default" && set.name === "빠른 액세스 1"
    ? bt(set.name, "Quick Access 1") : set.name;
  const activeName = setLabel(activeSet);
  const [customizing, setCustomizing] = useState(false);
  const imeGuard = usePaletteImeGuard(customizing);
  const [query, setQuery] = useState("");
  const [rovingCommandId, setRovingCommandId] = useState<string | null>(commandFocusRequest?.commandId ?? null);
  const [announcement, setAnnouncement] = useState("");
  const [pending, setPending] = useState<PendingChange | null>(null);
  const pendingRestoreDefaults = pending?.setId === activeSet.id && !pending.remove;
  const pendingRemoveCommandId = pending?.setId === activeSet.id ? pending.remove : undefined;
  const optionsButtonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const commandListRef = useRef<HTMLUListElement>(null);
  const commandButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const setTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const commands = projection?.commands ?? [];
  const focusableCommandIds = commands.filter(({ available }) => available).map(({ id }) => id);
  const effectiveRovingCommandId =
    rovingCommandId && focusableCommandIds.includes(rovingCommandId) ? rovingCommandId : focusableCommandIds[0] ?? null;
  const appliedFocusRequest = useRef<typeof commandFocusRequest>(undefined);
  const requestedCommandAvailable = focusableCommandIds.includes(commandFocusRequest?.commandId ?? "");
  useEffect(() => {
    if (!commandFocusRequest || !requestedCommandAvailable || appliedFocusRequest.current === commandFocusRequest) return;
    const timer = globalThis.setTimeout(() => {
      const button = commandButtonRefs.current[commandFocusRequest.commandId];
      if (button?.isConnected && !button.disabled) {
        appliedFocusRequest.current = commandFocusRequest;
        revealButton(button);
      }
    }, 0);
    return () => globalThis.clearTimeout(timer);
  }, [commandFocusRequest, requestedCommandAvailable]);

  const activeCommandIds = new Set(activeSet.commandIds);
  const candidates = searchStudioQuickAccessCommands(catalog, query)
    .filter(({ id }) => !activeCommandIds.has(id))
    .slice(0, MAX_VISIBLE_CANDIDATES);

  function commitState(next: StudioQuickAccessState, message?: string): void {
    if (next === current) return;
    setPending(null);
    onStateChange(next);
    if (message) setAnnouncement(message);
  }

  function activateSet(setId: string): void {
    const set = current.sets.find(({ id }) => id === setId);
    if (!set) return;
    commitState(activateStudioQuickAccessSet(current, setId), bt(`${setLabel(set)} 세트를 열었어요.`, `Opened ${setLabel(set)}.`));
  }

  function changeSet(event: ChangeEvent<HTMLSelectElement>): void {
    activateSet(event.currentTarget.value);
  }

  function moveSetFocus(key: string): void {
    const currentIndex = current.sets.findIndex(({ id }) => id === current.activeSetId);
    const nextIndex = nextRovingIndex(key, currentIndex, current.sets.length);
    if (nextIndex === null) return;
    const nextSet = current.sets[nextIndex];
    if (!nextSet) return;
    activateSet(nextSet.id);
    revealButton(setTabRefs.current[nextSet.id]);
  }

  function executeCommand(commandId: string): void {
    const plan = planStudioQuickAccessExecution(current, catalog, commandId, activeSet.id);
    if (!plan.ok) {
      setAnnouncement(bt("지금은 쓸 수 없는 명령이에요.", "This command is unavailable right now."));
      return;
    }
    if (!imeGuard.claimExecution({ closesSurface: false })) return;
    onExecute(plan.commandId, plan.setId);
  }

  function spatialCommandId(key: string, commandId: string): string | null {
    const currentIndex = commands.findIndex(({ id }) => id === commandId);
    if (currentIndex < 0) return null;
    if (key === "Home") return focusableCommandIds[0] ?? null;
    if (key === "End") return focusableCommandIds.at(-1) ?? null;
    if (displayAsTiles && (key === "ArrowUp" || key === "ArrowDown")) {
      const columns = quickAccessGridColumnCount(commandListRef.current, true);
      const step = key === "ArrowDown" ? columns : -columns;
      for (
        let index = currentIndex + step;
        index >= 0 && index < commands.length;
        index += step
      ) {
        const candidate = commands[index];
        if (candidate?.available) return candidate.id;
      }
      return null;
    }
    const focusableIndex = focusableCommandIds.indexOf(commandId);
    const nextIndex = nextRovingIndex(
      key,
      Math.max(0, focusableIndex),
      focusableCommandIds.length,
    );
    return nextIndex === null ? null : focusableCommandIds[nextIndex] ?? null;
  }

  function moveCommandFocus(key: string, commandId: string): void {
    const nextId = spatialCommandId(key, commandId);
    if (!nextId) return;
    setRovingCommandId(nextId);
    revealButton(commandButtonRefs.current[nextId]);
  }

  function queueCommandFocus(commandId: string | null): void {
    if (commandId) setRovingCommandId(commandId);
    const restoreFocus = () => {
      const command = commandId ? commandButtonRefs.current[commandId] : null;
      if (command?.isConnected && !command.disabled) {
        command.focus({ preventScroll: true });
        command.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        return;
      }
      if (searchInputRef.current?.isConnected) {
        searchInputRef.current.focus({ preventScroll: true });
        return;
      }
      optionsButtonRef.current?.focus({ preventScroll: true });
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      globalThis.requestAnimationFrame(restoreFocus);
    } else {
      globalThis.setTimeout(restoreFocus, 0);
    }
  }

  function reorderCommand(commandId: string, offset: -1 | 1): void {
    const currentIndex = activeSet.commandIds.indexOf(commandId);
    if (currentIndex < 0) return;
    commitState(
      reorderStudioQuickAccessCommand(
        current,
        activeSet.id,
        commandId,
        currentIndex + offset,
      ),
      offset < 0 ? bt("명령을 앞으로 옮겼어요.", "Moved earlier.") : bt("명령을 뒤로 옮겼어요.", "Moved later."),
    );
  }

  function removeCommand(commandId: string, label: string): void {
    if (pendingRemoveCommandId !== commandId) {
      setPending({ setId: activeSet.id, remove: commandId });
      setAnnouncement(bt(`${label} 명령을 세트에서 뺄까요? 확정하려면 한 번 더 눌러 주세요.`, `Press again to remove ${label} from this set.`));
      return;
    }
    const commandIndex = commands.findIndex(({ id }) => id === commandId);
    const nextFocusable = commandIndex < 0
      ? null
      : commands.slice(commandIndex + 1).find(({ available }) => available)
        ?? [...commands.slice(0, commandIndex)].reverse().find(({ available }) => available)
        ?? null;
    commitState(
      removeStudioQuickAccessCommand(current, activeSet.id, commandId),
      bt(`${label} 명령을 세트에서 뺐어요.`, `Removed ${label} from this set.`),
    );
    queueCommandFocus(nextFocusable?.id ?? null);
  }

  function addCommand(command: StudioQuickAccessCommandMeta): void {
    commitState(
      addStudioQuickAccessCommand(
        current,
        activeSet.id,
        command.id,
      ),
      bt(`${command.label} 명령을 추가했어요.`, `Added ${command.label}.`),
    );
    queueCommandFocus(command.id);
  }

  function handleCommandKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    command: StudioQuickAccessProjectedCommand,
  ): void {
    if (
      customizing
      && event.altKey
      && (event.key === "ArrowUp" || event.key === "ArrowLeft")
    ) {
      event.preventDefault();
      reorderCommand(command.id, -1);
      return;
    }
    if (
      customizing
      && event.altKey
      && (event.key === "ArrowDown" || event.key === "ArrowRight")
    ) {
      event.preventDefault();
      reorderCommand(command.id, 1);
      return;
    }
    if (
      customizing
      && (event.key === "Delete" || event.key === "Backspace")
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && !imeGuard.shouldIgnoreKeyDown(event)) removeCommand(command.id, command.label);
      return;
    }
    if (
      event.key !== "ArrowLeft"
      && event.key !== "ArrowRight"
      && event.key !== "ArrowUp"
      && event.key !== "ArrowDown"
      && event.key !== "Home"
      && event.key !== "End"
    ) return;
    event.preventDefault();
    moveCommandFocus(event.key, command.id);
  }

  function leaveCustomization(): void {
    if (!customizing) return;
    setPending(null);
    setCustomizing(false);
    setQuery("");
    setAnnouncement(bt("빠른 액세스 편집을 마쳤어요.", "Finished editing Quick Access."));
    optionsButtonRef.current?.focus({ preventScroll: true });
  }

  const displayAsTiles = current.displayMode === "tiles";

  return (
    <section
      aria-label={bt("빠른 액세스", "Quick Access")}
      data-studio-quick-access-palette="true"
      data-display-mode={current.displayMode}
      data-density={current.density}
      data-customizing={customizing ? "true" : "false"}
      className={cn(
        "@container/quick flex w-full min-w-0 max-w-full flex-col overflow-hidden rounded-xl border border-line bg-panel text-fg [word-break:keep-all]",
        className,
      )}
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || !customizing || imeGuard.shouldIgnoreKeyDown(event)) return;
        event.preventDefault();
        event.stopPropagation();
        leaveCustomization();
      }}
    >
      <header
        data-testid="studio-quick-access-header"
        className="flex min-w-0 items-center justify-between gap-2 border-b border-line px-2.5 py-2"
      >
        <div className="min-w-0">
          <h2 className="truncate text-xs font-bold text-fg">
            {bt("빠른 액세스", "Quick Access")}
          </h2>
          <p className="truncate text-xs tabular-nums text-fg-3">
            {current.sets.length === 1 && activeSet.id === "quick-access-default" && activeSet.name === "빠른 액세스 1"
              ? bt(`도구 ${activeSet.commandIds.length}개`, `${activeSet.commandIds.length} tools`)
              : bt(`${activeName} · ${activeSet.commandIds.length}개`, `${activeName} · ${activeSet.commandIds.length}`)}
          </p>
        </div>
        <button
          ref={optionsButtonRef}
          type="button"
          aria-pressed={customizing}
          aria-label={customizing ? bt("빠른 액세스 편집 완료", "Finish editing Quick Access") : bt("빠른 액세스 편집", "Edit Quick Access")}
          title={customizing ? bt("편집 완료", "Done") : bt("명령 편집", "Edit commands")}
          className={cn(
            "inline-flex size-11 shrink-0 items-center justify-center rounded-lg border",
            "max-lg:size-11 pointer-coarse:size-11",
            STUDIO_TOUCH_TARGET,
            STUDIO_EASE,
            STUDIO_FOCUS_RING,
            customizing
              ? "border-accent/60 bg-accent-soft text-accent"
              : "border-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg",
          )}
          onClick={() => {
            if (customizing) {
              leaveCustomization();
              return;
            }
            setCustomizing(true);
            setQuery("");
            setAnnouncement(bt("빠른 액세스 편집을 시작했어요.", "Editing Quick Access."));
          }}
        >
          {customizing
            ? <Check size={16} aria-hidden />
            : <ActionIcon icon={Settings2} glyph="adjustments" size={22} />}
        </button>
      </header>

      {current.sets.length > 1 && <div className="min-w-0 border-b border-line p-2">
        <div
          role="tablist"
          aria-label={bt("빠른 액세스 세트", "Quick Access sets")}
          className="hidden min-w-0 gap-1 overflow-x-auto overscroll-x-contain min-[420px]:flex"
        >
          {current.sets.map((set) => {
            const active = set.id === current.activeSetId;
            return (
              <button
                key={set.id}
                ref={(node) => { setTabRefs.current[set.id] = node; }}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={cn(
                  "min-h-11 min-w-0 shrink-0 rounded-md border px-2.5 text-xs font-semibold",
                  "max-lg:min-h-11 pointer-coarse:min-h-11",
                  STUDIO_EASE,
                  STUDIO_FOCUS_RING,
                  active
                    ? "border-accent/55 bg-accent-soft text-fg"
                    : "border-transparent text-fg-2 hover:border-line hover:bg-raised hover:text-fg",
                )}
                onClick={() => activateSet(set.id)}
                onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  moveSetFocus(event.key);
                }}
              >
                <span className="block max-w-32 truncate">{setLabel(set)}</span>
              </button>
            );
          })}
        </div>
        <label className="block min-w-0 min-[420px]:hidden">
          <span className="sr-only">{bt("활성 빠른 액세스 세트", "Active Quick Access set")}</span>
          <select
            aria-label={bt("활성 빠른 액세스 세트", "Active Quick Access set")}
            value={current.activeSetId}
            onChange={changeSet}
            className={cn(
              "min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2.5 text-xs text-fg",
              STUDIO_FOCUS_RING,
            )}
          >
            {current.sets.map((set) => (
              <option key={set.id} value={set.id}>
                {setLabel(set)}
              </option>
            ))}
          </select>
        </label>
      </div>}

      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-line px-2 py-1.5">
        <div
          role="group"
          aria-label={bt("빠른 액세스 표시 방식", "Quick Access layout")}
          className="inline-flex shrink-0 rounded-lg border border-line bg-card p-0.5"
        >
          <button
            type="button"
            aria-pressed={displayAsTiles}
            aria-label={bt("타일 보기", "Tile view")}
            className={cn(
              "inline-flex size-11 items-center justify-center rounded-md",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
              "max-lg:size-11 pointer-coarse:size-11",
              displayAsTiles
                ? "bg-accent-soft text-accent"
                : "text-fg-3 hover:bg-raised hover:text-fg",
            )}
            onClick={() =>
              commitState(
                configureStudioQuickAccessView(current, {
                  displayMode: "tiles",
                }),
              )}
          >
            <ActionIcon icon={LayoutGrid} glyph="all-menu" size={20} />
          </button>
          <button
            type="button"
            aria-pressed={!displayAsTiles}
            aria-label={bt("목록 보기", "List view")}
            className={cn(
              "inline-flex size-11 items-center justify-center rounded-md",
              STUDIO_EASE,
              STUDIO_FOCUS_RING,
              "max-lg:size-11 pointer-coarse:size-11",
              !displayAsTiles
                ? "bg-accent-soft text-accent"
                : "text-fg-3 hover:bg-raised hover:text-fg",
            )}
            onClick={() =>
              commitState(
                configureStudioQuickAccessView(current, {
                  displayMode: "list",
                }),
              )}
          >
            <ActionIcon icon={List} glyph="list" size={20} />
          </button>
        </div>
        <label className="flex min-w-0 items-center gap-1.5 text-xs text-fg-3">
          <span className="shrink-0">{bt("간격", "Spacing")}</span>
          <select
            aria-label={bt("빠른 액세스 명령 간격", "Quick Access spacing")}
            value={current.density}
            onChange={(event) =>
              commitState(
                configureStudioQuickAccessView(current, {
                  density: event.currentTarget.value as StudioQuickAccessDensity,
                }),
              )}
            className={cn(
              "min-h-11 min-w-0 max-w-24 rounded-md border border-line bg-card px-1.5 text-xs text-fg",
              STUDIO_FOCUS_RING,
              "max-lg:min-h-11 pointer-coarse:min-h-11",
            )}
          >
            {STUDIO_QUICK_ACCESS_DENSITIES.map((density) => (
              <option key={density} value={density}>
                {densityLabels[density]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {customizing ? (
        <div className="min-w-0 border-b border-line bg-card/55 p-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <label className="relative min-w-0 flex-1">
              <Search
                size={14}
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-3"
              />
              <input
                ref={searchInputRef}
                type="search"
                role="searchbox"
                aria-label={bt("추가할 빠른 액세스 명령 검색", "Search for commands to add")}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder={bt("명령 이름·단축키 검색", "Name or shortcut")}
                className={cn(
                  "min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel py-2 pl-8 pr-2 text-xs text-fg placeholder:text-fg-2",
                  STUDIO_FOCUS_RING,
                )}
              />
            </label>
            <button
              type="button"
              aria-label={pendingRestoreDefaults ? bt(`${activeName} 기본 명령 복원 확정, 직접 맞춘 구성이 사라져요`, `Confirm reset of ${activeName}. Your custom commands will be lost.`) : bt(`${activeName} 기본 명령 복원`, `Reset ${activeName}`)}
              title={pendingRestoreDefaults ? bt("한 번 더 누르면 기본 명령으로 되돌려요", "Press again to restore defaults") : bt("현재 세트 기본 복원", "Reset this set")}
              className={cn(
                pendingRestoreDefaults
                  ? "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-warning/60 bg-warning/10 px-2.5 text-xs font-semibold text-warning"
                  : "inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg",
                STUDIO_EASE,
                STUDIO_FOCUS_RING,
              )}
              onClick={() => {
                if (!pendingRestoreDefaults) {
                  setPending({ setId: activeSet.id });
                  setAnnouncement(bt("직접 맞춘 명령 구성이 기본값으로 바뀌어요. 확정하려면 한 번 더 눌러 주세요.", "This will replace your custom commands. Press again to confirm."));
                  return;
                }
                setPending(null);
                commitState(
                  restoreActiveStudioQuickAccessSetDefaults(current),
                  bt(`${activeName} 세트를 기본 명령으로 되돌렸어요.`, `Restored defaults for ${activeName}.`),
                );
              }}
            >
              <ActionIcon icon={RotateCcw} glyph="history" size={18} />
              <span>{pendingRestoreDefaults ? bt("복원 확정", "Reset now") : bt("기본값으로", "Reset")}</span>
            </button>
          </div>
          <p className="mt-1.5 text-xs leading-4 text-fg-3">
            {bt("Alt와 방향키로 옮기고 Delete를 두 번 눌러 빼세요.", "Alt + arrows to reorder. Press Delete twice to remove.")}
          </p>
        </div>
      ) : null}

      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {commands.length > 0 ? (
          <ul
            ref={commandListRef}
            aria-label={bt(`${activeName} 명령`, `${activeName} commands`)}
            className={cn(
              "min-w-0",
              displayAsTiles
                ? cn("grid gap-1.5", customizing
                  ? "grid-cols-1 @[330px]/quick:grid-cols-2 @[500px]/quick:grid-cols-3"
                  : "grid-cols-2 @[410px]/quick:grid-cols-3")
                : "flex flex-col gap-1",
            )}
          >
            {commands.map((command, index) => {
              const descriptionId = command.available && command.description ? `${descriptionsId}-${index}` : undefined;
              const activeRoving =
                command.available
                && command.id === effectiveRovingCommandId;
              return (
                <li
                  key={command.id}
                  data-command-id={command.id}
                  data-command-available={command.available ? "true" : "false"}
                  className={cn(
                    "min-w-0",
                    customizing && "rounded-lg border border-line bg-card p-1",
                  )}
                >
                  <button
                    ref={(node) => {
                      commandButtonRefs.current[command.id] = node;
                    }}
                    type="button"
                    disabled={!command.available}
                    tabIndex={activeRoving ? 0 : -1}
                    aria-label={command.available ? bt(`${command.label} 실행`, `Run ${command.label}`) : bt(`${command.label} 사용 불가`, `${command.label} unavailable`)}
                    aria-keyshortcuts={
                      customizing
                        ? "Alt+ArrowUp Alt+ArrowDown Delete"
                        : undefined
                    }
                    aria-describedby={descriptionId}
                    data-tooltip={command.label}
                    data-tooltip-description={command.available ? command.description : bt("지금은 쓸 수 없어요.", "Unavailable right now.")}
                    data-tooltip-shortcut={command.available ? command.shortcut : undefined}
                    className={cn(
                      "flex w-full min-w-0 items-center",
                      commandSurfaceClass,
                      densityCommandClass(current.density),
                      STUDIO_EASE,
                      STUDIO_FOCUS_RING,
                      "max-lg:min-h-11 pointer-coarse:min-h-11",
                      displayAsTiles
                        ? "flex-col justify-center text-center"
                        : "flex-row",
                      customizing && "border-transparent bg-transparent",
                      activeRoving && command.id === commandFocusRequest?.commandId && !customizing && "border-accent bg-accent-soft ring-1 ring-inset ring-accent",
                    )}
                    onFocus={() => setRovingCommandId(command.id)}
                    onKeyDown={(event) =>
                      handleCommandKeyDown(event, command)}
                    onClick={() => executeCommand(command.id)}
                  >
                    <StudioQuickAccessCommandIcon commandId={command.id} size={displayAsTiles ? 30 : 24} />
                    <span
                      className={cn(
                        "min-w-0 flex-1 break-words font-semibold leading-snug",
                        displayAsTiles && "w-full",
                      )}
                    >
                      {command.label}
                    </span>
                    {command.available && command.shortcut ? (
                      <kbd className="max-w-20 shrink-0 truncate rounded bg-raised px-1 py-0.5 font-sans text-xs font-normal text-fg-3">
                        {command.shortcut}
                      </kbd>
                    ) : null}
                    {!command.available ? (
                      <span className="shrink-0 text-xs font-semibold text-warn">
                        {bt("사용 불가", "Unavailable")}
                      </span>
                    ) : null}
                  </button>
                  {descriptionId && <span id={descriptionId} hidden>{command.description}</span>}
                  {customizing ? (
                    <div
                      role="group"
                      aria-label={bt(`${command.label} 배치 편집`, `Edit ${command.label} placement`)}
                      className="mt-1 grid grid-cols-3 gap-1"
                    >
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label={bt(`${command.label} 앞으로 이동`, `Move ${command.label} earlier`)}
                        className={cn(
                          "inline-flex min-h-11 w-full items-center justify-center rounded-md text-fg-3 hover:bg-raised hover:text-fg disabled:opacity-35",
                          STUDIO_EASE,
                          STUDIO_FOCUS_RING,
                          "max-lg:min-h-11 pointer-coarse:min-h-11",
                        )}
                        onClick={() => reorderCommand(command.id, -1)}
                      >
                        <ChevronUp size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        disabled={index === commands.length - 1}
                        aria-label={bt(`${command.label} 뒤로 이동`, `Move ${command.label} later`)}
                        className={cn(
                          "inline-flex min-h-11 w-full items-center justify-center rounded-md text-fg-3 hover:bg-raised hover:text-fg disabled:opacity-35",
                          STUDIO_EASE,
                          STUDIO_FOCUS_RING,
                          "max-lg:min-h-11 pointer-coarse:min-h-11",
                        )}
                        onClick={() => reorderCommand(command.id, 1)}
                      >
                        <ChevronDown size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={pendingRemoveCommandId === command.id ? bt(`${command.label} 세트에서 제거 확정`, `Confirm removal of ${command.label}`) : bt(`${command.label} 세트에서 제거`, `Remove ${command.label} from set`)}
                        title={pendingRemoveCommandId === command.id ? bt("한 번 더 누르면 세트에서 빼요", "Press again to remove") : undefined}
                        className={cn(
                          pendingRemoveCommandId === command.id
                            ? "inline-flex min-h-11 w-full items-center justify-center rounded-md bg-bad/10 px-1 text-xs font-semibold text-bad"
                            : "inline-flex min-h-11 w-full items-center justify-center rounded-md text-fg-3 hover:bg-bad/10 hover:text-bad",
                          STUDIO_EASE,
                          STUDIO_FOCUS_RING,
                          "max-lg:min-h-11 pointer-coarse:min-h-11",
                        )}
                        onClick={() => removeCommand(command.id, command.label)}
                      >
                        {pendingRemoveCommandId === command.id ? bt("제거 확정", "Remove") : <X size={14} aria-hidden />}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div
            role="status"
            className="flex min-h-28 flex-col items-center justify-center rounded-lg border border-dashed border-line px-4 text-center"
          >
            <Command size={20} aria-hidden className="text-fg-3" />
            <p className="mt-2 text-xs font-semibold text-fg">{frozenStatus5Text("studio.frozenStatus5.quick.setEmpty", "이 세트가 비어 있어요")}</p>
            <p className="mt-1 text-xs leading-4 text-fg-3">
              {bt("편집을 열고 자주 쓰는 명령을 추가해 보세요.", "Choose Edit to add a command.")}
            </p>
          </div>
        )}

        {customizing ? (
          <div className="mt-3 min-w-0 border-t border-line pt-2">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <h3 className="truncate text-xs font-bold text-fg-2">
                {bt("추가할 명령", "Add commands")}
              </h3>
              <span className="shrink-0 text-xs tabular-nums text-fg-3">
                {bt(`${candidates.length}개`, String(candidates.length))}
              </span>
            </div>
            {candidates.length > 0 ? (
              <ul
                aria-label={bt("추가 가능한 빠른 액세스 명령", "Available commands to add")}
                className="mt-1.5 flex min-w-0 flex-col gap-1"
              >
                {candidates.map((candidate) => (
                  <li key={candidate.id} className="min-w-0">
                    <button
                      type="button"
                      disabled={candidate.available === false}
                      aria-label={bt(`${candidate.label} 세트에 추가`, `Add ${candidate.label} to set`)}
                      className={cn(
                        "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border border-transparent px-2 text-left text-xs text-fg-2 hover:border-line hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-50",
                        STUDIO_EASE,
                        STUDIO_FOCUS_RING,
                        "max-lg:min-h-11 pointer-coarse:min-h-11",
                      )}
                      onClick={() =>
                        addCommand(candidate)}
                    >
                      <StudioQuickAccessCommandIcon commandId={candidate.id} size={22} />
                      <span className="min-w-0 flex-1 truncate font-semibold">
                        {candidate.label}
                      </span>
                      <Plus size={14} aria-hidden className="shrink-0" />
                      {candidate.shortcut ? (
                        <kbd className="max-w-20 shrink-0 truncate rounded bg-card px-1 py-0.5 font-sans text-xs text-fg-3">
                          {candidate.shortcut}
                        </kbd>
                      ) : null}
                      {candidate.available === false ? (
                        <span className="shrink-0 text-xs text-warn">
                          {bt("사용 불가", "Unavailable")}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 rounded-lg border border-dashed border-line px-3 py-3 text-center text-xs text-fg-3">
                {query.trim()
                  ? frozenStatus5Text("studio.frozenStatus5.quick.noMatchingCommands", "일치하는 추가 명령이 없어요.")
                  : frozenStatus5Text("studio.frozenStatus5.quick.allCommandsIncluded", "모든 등록 명령이 현재 세트에 있어요.")}
              </p>
            )}
          </div>
        ) : null}
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </section>
  );
}
